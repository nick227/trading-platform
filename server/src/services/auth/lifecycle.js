/**
 * Account lifecycle behind the CadenceDesk shell: invite signup, email verification and change,
 * password reset and change, onboarding completion.
 *
 * Every emailed secret is single-use and stored only as its SHA-256 hash.
 */
import bcrypt from 'bcryptjs'
import { UNIVERSE } from '../../v2/feedState.js'
import { CURATED_ZONES } from '../../v2/settings.js'
import { AuthError, checkPassword, looksLikeEmail, normalizeEmail, randomToken, sha256 } from './tokens.js'
import { redeemInvite } from './invites.js'
import { revokeAllSessions } from './sessions.js'
import { sendEmail, templates } from './email.js'
import { emailIsVerified, openRegistrationEnabled, skipEmailVerification, authReadiness } from './betaFlags.js'
import { userMayUseSharedIex } from '../../v2/sharedIex.js'

const MIN = 60_000
const HOUR = 60 * MIN
export const VERIFY_TTL_MS = 24 * HOUR
export const RESET_TTL_MS = HOUR
export const RESEND_COOLDOWN_MS = 60_000
export const BETA_DAYS = 90
export const BCRYPT_COST = 12

const validZone = (tz) => {
  if (typeof tz !== 'string' || !tz) return false
  try {
    return Intl.supportedValuesOf('timeZone').includes(tz) || CURATED_ZONES.includes(tz)
  } catch {
    return CURATED_ZONES.includes(tz)
  }
}

/** What /api/auth/me (and sign-in, signup, 2FA) return about the signed-in user. */
export function userView(user) {
  const iso = (d) => (d ? new Date(d).toISOString() : null)
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role || 'user',
    status: user.status || 'active',
    plan: user.subscription?.plan,
    subscriptionStatus: user.subscription?.status,
    emailVerifiedAt: iso(user.emailVerifiedAt) ?? (emailIsVerified(user) ? iso(user.createdAt ?? new Date()) : null),
    onboardingCompletedAt: iso(user.onboardingCompletedAt),
    welcomeDismissedAt: iso(user.welcomeDismissedAt),
    twoFactorEnabled: Boolean(user.twoFactorEnabled),
  }
}

// ── Email tokens ─────────────────────────────────────────────────────────────

/** Invalidates the user's unused tokens for this purpose, then stores a fresh hash; returns the raw token. */
export async function issueEmailToken(db, { userId, purpose, targetEmail, now = new Date() }) {
  await db.emailVerificationToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: now } })
  const token = randomToken()
  await db.emailVerificationToken.create({
    data: { userId, purpose, targetEmail, tokenHash: sha256(token), expiresAt: new Date(now.getTime() + VERIFY_TTL_MS) },
  })
  return token
}

export async function sendVerification(db, user, { now = new Date(), mail = sendEmail } = {}) {
  const token = await issueEmailToken(db, { userId: user.id, purpose: 'verify_email', targetEmail: user.email, now })
  await mail(templates.verifyEmail({ to: user.email, token }))
}

const LINK_INVALID = () => new AuthError('This verification link is invalid or has expired.', 'TOKEN_INVALID', 400)

/**
 * GET /api/auth/verify-email. verify_email marks the address verified; change_email swaps the sign-in
 * address to the confirmed one (which also counts as verified). The token is claimed with a conditional
 * update, so a link can't be used twice even by concurrent clicks.
 */
export async function verifyEmailToken(db, token, { now = new Date() } = {}) {
  if (!token || typeof token !== 'string' || token.length > 200) throw LINK_INVALID()
  const row = await db.emailVerificationToken.findUnique({ where: { tokenHash: sha256(token) } })
  if (!row || row.usedAt || new Date(row.expiresAt) <= now) throw LINK_INVALID()
  const { count } = await db.emailVerificationToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } })
  if (count !== 1) throw LINK_INVALID()
  const user = await db.user.findUnique({ where: { id: row.userId } })
  if (!user || user.deletedAt) throw LINK_INVALID()

  if (row.purpose === 'change_email') {
    const email = normalizeEmail(row.targetEmail)
    const taken = await db.user.findUnique({ where: { email } })
    if (taken && taken.id !== user.id) throw new AuthError('That email is already used by another account.', 'EMAIL_TAKEN', 409)
    const updated = await db.user.update({ where: { id: user.id }, data: { email, emailVerifiedAt: now } })
    return { user: updated, purpose: row.purpose }
  }
  if (normalizeEmail(row.targetEmail) !== normalizeEmail(user.email)) throw LINK_INVALID() // address changed since
  const updated = user.emailVerifiedAt ? user : await db.user.update({ where: { id: user.id }, data: { emailVerifiedAt: now } })
  return { user: updated, purpose: row.purpose }
}

/** POST /api/auth/verify-email/resend: one per minute per user; earlier links stop working. */
export async function resendVerification(db, user, { now = new Date(), mail = sendEmail } = {}) {
  if (user.emailVerifiedAt) return { ok: true, alreadyVerified: true }
  const last = await db.emailVerificationToken.findFirst({
    where: { userId: user.id, purpose: 'verify_email' },
    orderBy: { createdAt: 'desc' },
  })
  if (last && now.getTime() - new Date(last.createdAt).getTime() < RESEND_COOLDOWN_MS) {
    const wait = Math.ceil((RESEND_COOLDOWN_MS - (now.getTime() - new Date(last.createdAt).getTime())) / 1000)
    throw Object.assign(new AuthError(`Wait ${wait} seconds before asking for another link.`, 'RESEND_COOLDOWN', 429), { retryAfterSeconds: wait })
  }
  await sendVerification(db, user, { now, mail })
  return { ok: true }
}

// ── Signup ───────────────────────────────────────────────────────────────────

/**
 * POST /api/auth/signup. Invite is optional while open registration is on. Creates a 90-day beta
 * subscription and default desk settings. Shared IEX stays off unless the email is allowlisted.
 */
export async function signupAccount(db, body = {}, { now = new Date(), env = process.env } = {}) {
  const email = normalizeEmail(body.email)
  const fullName = String(body.fullName ?? '').trim().slice(0, 120)
  const password = String(body.password ?? '')
  const inviteCode = String(body.inviteCode ?? '').trim()
  if (!fullName) throw new AuthError('Enter your full name.', 'NAME_REQUIRED', 400)
  if (!looksLikeEmail(email)) throw new AuthError('Enter a valid email address.', 'EMAIL_INVALID', 400)
  const weak = checkPassword(password)
  if (weak) throw new AuthError(weak, 'PASSWORD_WEAK', 400)
  if (body.acceptedDisclosures !== true) {
    throw new AuthError('Please acknowledge the terms and non-advisory notice before continuing.', 'DISCLOSURES_REQUIRED', 400)
  }
  if (!inviteCode && !openRegistrationEnabled(env)) {
    throw new AuthError('Sign-up is paused. Use an invite code or try again later.', 'REGISTRATION_CLOSED', 403)
  }
  if (authReadiness(env).signupBlocked) {
    // Verification is required but no email can be sent: a new account could never be verified.
    throw new AuthError('Sign-up is temporarily unavailable. Please try again later.', 'SIGNUP_UNAVAILABLE', 503)
  }
  const displayTimezone = validZone(body.displayTimezone) ? body.displayTimezone : 'America/Chicago'
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST)
  const verifiedAt = skipEmailVerification(env) ? now : null

  try {
    return await db.$transaction(async (tx) => {
      const invite = inviteCode ? await redeemInvite(tx, inviteCode, now) : null
      if (await tx.user.findUnique({ where: { email } })) {
        throw new AuthError('An account with this email already exists. Sign in instead.', 'EMAIL_TAKEN', 409)
      }
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          fullName,
          role: 'user',
          status: 'active',
          inviteCodeId: invite?.id ?? null,
          emailVerifiedAt: verifiedAt,
          onboardingCompletedAt: null,
          sharedIexFeed: userMayUseSharedIex({ email, role: 'user', sharedIexFeed: false }, env),
          subscription: { create: { status: 'ACTIVE', plan: 'BETA', endsAt: new Date(now.getTime() + BETA_DAYS * 24 * HOUR) } },
        },
        include: { subscription: true },
      })
      await tx.riskProfile.create({ data: { userId: user.id } })
      await tx.userPreference.create({ data: { userId: user.id, displayTimezone } })
      await tx.userWatchlistItem.createMany({ data: UNIVERSE.map((symbol, sortOrder) => ({ userId: user.id, symbol, sortOrder })) })
      await tx.waitlistEntry.updateMany({ where: { email, status: { in: ['waiting', 'invited'] } }, data: { status: 'signed_up' } })
      return user
    })
  } catch (err) {
    if (err?.code === 'P2002') throw new AuthError('An account with this email already exists. Sign in instead.', 'EMAIL_TAKEN', 409)
    throw err
  }
}

export const signupWithInvite = signupAccount

// ── Onboarding ───────────────────────────────────────────────────────────────

export async function completeOnboarding(db, user, { now = new Date() } = {}) {
  if (!emailIsVerified(user)) throw new AuthError('Verify your email first.', 'EMAIL_UNVERIFIED', 403)
  if (user.onboardingCompletedAt) return user
  return db.user.update({ where: { id: user.id }, data: { onboardingCompletedAt: now }, include: { subscription: true } })
}

// ── Passwords ────────────────────────────────────────────────────────────────

/** POST /api/auth/forgot-password: always { ok: true }; mails a 1-hour single-use link to a real, open account. */
/** The first-run /welcome manual was closed: remembered for the account, not just this browser. Idempotent. */
export async function dismissWelcome(db, user, { now = new Date() } = {}) {
  if (user.welcomeDismissedAt) return user
  return db.user.update({ where: { id: user.id }, data: { welcomeDismissedAt: now }, include: { subscription: true } })
}

export async function issuePasswordReset(db, rawEmail, { now = new Date(), mail = sendEmail } = {}) {
  const email = normalizeEmail(rawEmail)
  const user = looksLikeEmail(email) ? await db.user.findUnique({ where: { email } }) : null
  if (!user || user.deletedAt || user.status === 'suspended') return { ok: true }
  const token = randomToken()
  await db.user.update({
    where: { id: user.id },
    data: { passwordResetHash: sha256(token), passwordResetExpires: new Date(now.getTime() + RESET_TTL_MS) },
  })
  const result = await mail(templates.passwordReset({ to: user.email, token }))
  if (result && !result.sent && result.reason !== 'dev_log') {
    // Nothing was delivered: don't leave a live reset credential behind.
    await db.user.updateMany({ where: { id: user.id, passwordResetHash: sha256(token) }, data: { passwordResetHash: null, passwordResetExpires: null } })
  }
  return { ok: true }
}

/** POST /api/auth/reset-password: new password, link spent, every session of the account revoked. */
export async function applyPasswordReset(db, token, password, { now = new Date() } = {}) {
  const weak = checkPassword(password)
  if (!token || typeof token !== 'string' || token.length > 200) throw new AuthError('This reset link is invalid or has expired.', 'INVALID_RESET', 400)
  if (weak) throw new AuthError(weak, 'PASSWORD_WEAK', 400)
  const hash = sha256(token)
  const user = await db.user.findFirst({ where: { passwordResetHash: hash, passwordResetExpires: { gt: now } } })
  if (!user || user.deletedAt) throw new AuthError('This reset link is invalid or has expired.', 'INVALID_RESET', 400)
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST)
  // Claim the link and set the password in one conditional write: a second use matches nothing.
  const { count } = await db.user.updateMany({
    where: { id: user.id, passwordResetHash: hash },
    data: { passwordHash, passwordResetHash: null, passwordResetExpires: null },
  })
  if (count !== 1) throw new AuthError('This reset link is invalid or has expired.', 'INVALID_RESET', 400)
  const revoked = await revokeAllSessions(db, { userId: user.id, now })
  return { ok: true, revokedSessions: revoked }
}

/** POST /api/auth/change-password: needs the current password; signs out every other device. */
export async function changePassword(db, { user, currentPassword, password, currentSid, now = new Date() }) {
  const weak = checkPassword(password)
  if (weak) throw new AuthError(weak, 'PASSWORD_WEAK', 400)
  if (!(await bcrypt.compare(String(currentPassword ?? ''), user.passwordHash))) {
    throw new AuthError('Current password is incorrect.', 'INVALID_PASSWORD', 403)
  }
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(password, BCRYPT_COST), passwordResetHash: null, passwordResetExpires: null },
  })
  const revoked = await revokeAllSessions(db, { userId: user.id, exceptSid: currentSid, now })
  return { ok: true, revokedSessions: revoked }
}

// ── Profile ──────────────────────────────────────────────────────────────────

/**
 * PUT /api/account/profile { fullName, email?, currentPassword? }. A new email needs the current password,
 * is confirmed by a link sent to it, and the old address keeps working (and is told) until then.
 */
export async function updateProfile(db, { user, body = {}, now = new Date(), mail = sendEmail }) {
  const data = {}
  if (body.fullName !== undefined) {
    const name = String(body.fullName ?? '').trim().slice(0, 120)
    if (!name) throw new AuthError('Enter your full name.', 'NAME_REQUIRED', 400)
    if (name !== user.fullName) data.fullName = name
  }
  let pendingEmail = null
  if (body.email !== undefined && normalizeEmail(body.email) !== normalizeEmail(user.email)) {
    const email = normalizeEmail(body.email)
    if (!looksLikeEmail(email)) throw new AuthError('Enter a valid email address.', 'EMAIL_INVALID', 400)
    if (!(await bcrypt.compare(String(body.currentPassword ?? ''), user.passwordHash))) {
      throw new AuthError('Current password is incorrect.', 'INVALID_PASSWORD', 403)
    }
    const taken = await db.user.findUnique({ where: { email } })
    if (taken && taken.id !== user.id) throw new AuthError('That email is already used by another account.', 'EMAIL_TAKEN', 409)
    pendingEmail = email
  }
  const updated = Object.keys(data).length
    ? await db.user.update({ where: { id: user.id }, data, include: { subscription: true } })
    : user
  if (pendingEmail) {
    const token = await issueEmailToken(db, { userId: user.id, purpose: 'change_email', targetEmail: pendingEmail, now })
    await mail(templates.changeEmail({ to: pendingEmail, token }))
    await mail(templates.emailChangeRequested({ to: user.email, newEmail: pendingEmail }))
  }
  return { user: userView(updated), pendingEmail }
}
