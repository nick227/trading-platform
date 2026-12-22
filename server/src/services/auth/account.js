/**
 * /settings/account backend: TOTP two-factor, data export and account deletion.
 */
import bcrypt from 'bcryptjs'
import { decrypt, encrypt } from '../../utils/encryption.js'
import { AuthError, normalizeEmail } from './tokens.js'
import { generateRecoveryCodes, generateSecret, otpauthUrl, spendRecoveryCode, verifyTotp } from './totp.js'
import { revokeAllSessions } from './sessions.js'

// ── Two-factor ───────────────────────────────────────────────────────────────

export function twoFactorStatus(user) {
  const left = Array.isArray(user.twoFactorRecoveryHashes) ? user.twoFactorRecoveryHashes.length : 0
  return { enabled: Boolean(user.twoFactorEnabled), recoveryCodesLeft: user.twoFactorEnabled ? left : 0 }
}

/** Stores a new (not yet active) seed and returns it for the authenticator app. */
export async function startTwoFactorSetup(db, user) {
  if (user.twoFactorEnabled) throw new AuthError('Two-factor authentication is already on. Turn it off first to set up a new app.', 'TWO_FACTOR_ON', 409)
  const secret = generateSecret()
  await db.user.update({ where: { id: user.id }, data: { twoFactorSecretEnc: encrypt(secret), twoFactorRecoveryHashes: null } })
  return { secret, manualKey: secret.replace(/(.{4})/g, '$1 ').trim(), otpauthUrl: otpauthUrl({ secret, email: user.email }) }
}

const pendingSecret = (user) => {
  if (!user.twoFactorSecretEnc) return null
  try { return decrypt(user.twoFactorSecretEnc) } catch { return null }
}

/** Turns 2FA on after one valid code; returns the ten recovery codes (shown once). */
export async function enableTwoFactor(db, user, code, { nowMs = Date.now() } = {}) {
  if (user.twoFactorEnabled) throw new AuthError('Two-factor authentication is already on.', 'TWO_FACTOR_ON', 409)
  const secret = pendingSecret(user)
  if (!secret) throw new AuthError('Start setup again: no authenticator key is waiting.', 'NO_PENDING_SETUP', 400)
  if (!verifyTotp(secret, code, nowMs)) throw new AuthError('That code is not valid. Check the time on your device and try again.', 'CODE_INVALID', 400)
  const { codes, hashes } = generateRecoveryCodes()
  await db.user.update({ where: { id: user.id }, data: { twoFactorEnabled: true, twoFactorRecoveryHashes: hashes } })
  return { enabled: true, recoveryCodes: codes }
}

/**
 * Checks a 6-digit TOTP code or one recovery code. A recovery code is spent under a row lock, so the same
 * code can't pass twice, even concurrently. Returns 'totp' | 'recovery' | null.
 */
export async function verifySecondFactor(db, userId, code, { nowMs = Date.now() } = {}) {
  const raw = String(code ?? '').trim()
  if (!raw) return null
  if (/^\d{6}$/.test(raw.replace(/\s/g, ''))) {
    const user = await db.user.findUnique({ where: { id: userId } })
    const secret = user?.twoFactorEnabled ? pendingSecret(user) : null
    return secret && verifyTotp(secret, raw, nowMs) ? 'totp' : null
  }
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM User WHERE id = ${userId} FOR UPDATE`
    const user = await tx.user.findUnique({ where: { id: userId } })
    if (!user?.twoFactorEnabled) return null
    const left = spendRecoveryCode(user.twoFactorRecoveryHashes, raw)
    if (!left) return null
    await tx.user.update({ where: { id: userId }, data: { twoFactorRecoveryHashes: left } })
    return 'recovery'
  })
}

export async function disableTwoFactor(db, user, { currentPassword, code }) {
  if (!user.twoFactorEnabled) return { enabled: false }
  if (!(await bcrypt.compare(String(currentPassword ?? ''), user.passwordHash))) {
    throw new AuthError('Current password is incorrect.', 'INVALID_PASSWORD', 403)
  }
  if (!(await verifySecondFactor(db, user.id, code))) throw new AuthError('That code is not valid.', 'CODE_INVALID', 400)
  await db.user.update({ where: { id: user.id }, data: { twoFactorEnabled: false, twoFactorSecretEnc: null, twoFactorRecoveryHashes: null } })
  return { enabled: false }
}

// ── Export ───────────────────────────────────────────────────────────────────

const EXPORT_EVERY_MS = 60 * 60_000
const lastExport = new Map() // userId -> ms (single API instance, like AuthThrottle)

export function exportRetryAfter(userId, nowMs = Date.now()) {
  const last = lastExport.get(userId)
  return last && nowMs - last < EXPORT_EVERY_MS ? Math.ceil((EXPORT_EVERY_MS - (nowMs - last)) / 1000) : 0
}
export const markExported = (userId, nowMs = Date.now()) => lastExport.set(userId, nowMs)
export const resetExportLimits = () => lastExport.clear()

const plain = (v) => JSON.parse(JSON.stringify(v ?? null, (_k, x) => (typeof x === 'bigint' ? x.toString() : x)))

// Explicit allow-lists: secrets (password hash, reset hash, 2FA seed and recovery hashes, broker keys and
// OAuth tokens, Stripe ids) are never selected, so they can't leak through a spread.
const PROFILE_FIELDS = ['id', 'email', 'fullName', 'role', 'status', 'createdAt', 'emailVerifiedAt', 'onboardingCompletedAt',
  'twoFactorEnabled', 'marketDataAttestation', 'marketDataAttestedAt']
const CONNECTION_FIELDS = ['id', 'provider', 'environment', 'status', 'authMode', 'scopes', 'createdAt', 'disconnectedAt', 'revokedAt']
const pick = (row, fields) => Object.fromEntries(fields.map((f) => [f, row?.[f] ?? null]))
const safe = (p) => p.catch(() => [])

/** Everything the user owns on the desk, minus secrets. */
export async function buildExport(db, userId, { now = new Date() } = {}) {
  const user = await db.user.findUnique({ where: { id: userId } })
  const where = { userId }
  const [preferences, riskProfile, watchlist, events, fills, dailyReports, aiDeskTurns, aiStances, contextNotes, rituals, riskDays, connections] = await Promise.all([
    db.userPreference.findUnique({ where }).catch(() => null),
    db.riskProfile.findUnique({ where }).catch(() => null),
    safe(db.userWatchlistItem.findMany({ where, orderBy: { sortOrder: 'asc' } })),
    safe(db.calendarEvent.findMany({ where, orderBy: { createdAt: 'asc' } })),
    safe(db.tradeFill.findMany({ where, orderBy: { filledAt: 'asc' } })),
    safe(db.dailyReport.findMany({ where, orderBy: { session: 'asc' } })),
    safe(db.aiDeskTurn.findMany({ where, orderBy: { createdAt: 'asc' } })),
    safe(db.aiStance.findMany({ where })),
    safe(db.contextNote.findMany({ where })),
    safe(db.sessionRitual.findMany({ where })),
    safe(db.riskDayState.findMany({ where })),
    safe(db.brokerConnection.findMany({ where })),
  ])
  const eventIds = events.map((e) => e.id)
  const [versions, alerts] = eventIds.length
    ? await Promise.all([
      safe(db.calendarEventVersion.findMany({ where: { eventId: { in: eventIds } } })),
      safe(db.alertFire.findMany({ where: { eventId: { in: eventIds } } })),
    ])
    : [[], []]
  const versionIds = versions.map((v) => v.id)
  const adjustments = versionIds.length ? await safe(db.predictionAdjustment.findMany({ where: { eventVersionId: { in: versionIds } } })) : []
  const { userId: _p, ...prefs } = preferences ?? {}
  const { userId: _r, ...risk } = riskProfile ?? {}
  return plain({
    format: 'cadencedesk-export/v1',
    generatedAt: now.toISOString(),
    profile: pick(user, PROFILE_FIELDS),
    preferences: preferences ? prefs : null,
    riskRules: riskProfile ? risk : null,
    watchlist: watchlist.map((w) => w.symbol),
    calendarEvents: events,
    calendarEventVersions: versions,
    predictionAdjustments: adjustments,
    alertFires: alerts,
    tradeFills: fills,
    dailyReports,
    riskDays,
    sessionRituals: rituals,
    contextNotes,
    aiDeskTurns,
    aiStances,
    brokerConnections: connections.map((c) => pick(c, CONNECTION_FIELDS)),
  })
}

const csvCell = (v) => {
  if (v == null) return ''
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v)
  // Leading = + - @ would run as a formula in a spreadsheet.
  const guarded = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded
}
export function toCsv(rows, columns) {
  return [columns.join(','), ...rows.map((r) => columns.map((c) => csvCell(r[c])).join(','))].join('\n')
}

export function exportCsv(archive) {
  return {
    'trade_fills.csv': toCsv(archive.tradeFills, ['id', 'eventId', 'session', 'side', 'price', 'qty', 'filledAt', 'source', 'createdAt']),
    'daily_reports.csv': toCsv(archive.dailyReports, ['session', 'basis', 'activity', 'predictor', 'createdAt']),
  }
}

// ── Delete ───────────────────────────────────────────────────────────────────

/**
 * DELETE /api/account { email, password, code? }. Immediate: every session revoked, broker credentials and
 * tokens wiped, subscription cancelled, account marked deleted + suspended (sign-in then fails as invalid
 * credentials). PII purge is queued by deletedAt (30-day backup window).
 */
export async function deleteAccount(db, user, { email, password, code }, { now = new Date(), log = null } = {}) {
  if (normalizeEmail(email) !== normalizeEmail(user.email)) throw new AuthError('Type your exact account email to confirm deletion.', 'EMAIL_MISMATCH', 400)
  if (!(await bcrypt.compare(String(password ?? ''), user.passwordHash))) throw new AuthError('Current password is incorrect.', 'INVALID_PASSWORD', 403)
  if (user.twoFactorEnabled && !(await verifySecondFactor(db, user.id, code))) {
    throw new AuthError('Enter a valid authenticator or recovery code.', 'CODE_INVALID', 400)
  }
  const result = await db.$transaction(async (tx) => {
    const sessions = await revokeAllSessions(tx, { userId: user.id, now })
    // Credentials are wiped in place (the API-key columns are NOT NULL, so blank rather than null).
    const { count: connections } = await tx.brokerConnection.updateMany({
      where: { userId: user.id },
      data: {
        encryptedApiKey: '', encryptedApiSecret: '', encryptedAccessToken: null, encryptedRefreshToken: null,
        status: 'disconnected', disconnectedAt: now, revokedAt: now,
      },
    })
    await tx.subscription.updateMany({ where: { userId: user.id, status: 'ACTIVE' }, data: { status: 'CANCELLED' } })
    await tx.user.update({
      where: { id: user.id },
      data: {
        deletedAt: now, status: 'suspended', twoFactorEnabled: false, twoFactorSecretEnc: null, twoFactorRecoveryHashes: null,
        passwordResetHash: null, passwordResetExpires: null,
      },
    })
    await tx.emailVerificationToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } })
    return { sessions, connections }
  })
  log?.info?.({ userId: user.id, ...result }, 'account_deleted') // ids and counts only
  return { ok: true, deletedAt: now.toISOString(), purgeAfterDays: 30 }
}
