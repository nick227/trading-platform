/**
 * Closed-beta invite codes and the waitlist.
 *
 * Redemption locks the invite row (SELECT … FOR UPDATE) inside the signup transaction, checks it is usable
 * (not revoked, not expired, usesCount < maxUses), then increments with a conditional update. Concurrent
 * signups queue on the row lock, so a code is never redeemed past maxUses and never refused while uses remain.
 */
import { AuthError, normalizeEmail, randomCode } from './tokens.js'

export const MAX_INVITE_USES = 100
export const normalizeInviteCode = (code) => String(code ?? '').trim().toUpperCase()

export const inviteUsable = (inv, now = new Date()) =>
  Boolean(inv) && inv.revokedAt == null && (inv.expiresAt == null || new Date(inv.expiresAt) > now) && inv.usesCount < inv.maxUses

/** Only valid/invalid: never the note, creator or remaining uses. */
export async function validateInvite(db, code, now = new Date()) {
  const c = normalizeInviteCode(code)
  if (!c || c.length > 32) return { valid: false }
  const inv = await db.inviteCode.findUnique({ where: { code: c } })
  return { valid: inviteUsable(inv, now) }
}

const INVALID = () => new AuthError('Invite code is expired, revoked, or already used.', 'INVITE_INVALID', 400)

/**
 * Takes one use of the code inside the caller's transaction; returns the invite row.
 * The row is read with SELECT … FOR UPDATE (a locking read sees the latest committed usesCount, where a plain
 * read inside REPEATABLE READ would keep seeing its snapshot), so concurrent redemptions queue on the row and
 * each sees the count the previous one left. The update is still conditional as a second guard.
 */
export async function redeemInvite(tx, code, now = new Date()) {
  const c = normalizeInviteCode(code)
  if (!c || c.length > 32) throw INVALID()
  const locked = await tx.$queryRaw`SELECT id, code, maxUses, usesCount, expiresAt, revokedAt FROM InviteCode WHERE code = ${c} FOR UPDATE`
  const inv = (Array.isArray(locked) && locked[0]) || (await tx.inviteCode.findUnique({ where: { code: c } }))
  if (!inviteUsable({ ...inv, usesCount: Number(inv?.usesCount), maxUses: Number(inv?.maxUses) }, now)) throw INVALID()
  const { count } = await tx.inviteCode.updateMany({
    where: { id: inv.id, usesCount: Number(inv.usesCount), revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    data: { usesCount: { increment: 1 } },
  })
  if (count !== 1) throw INVALID()
  return inv
}

export function cleanInviteInput({ maxUses = 1, expiresAt = null, note = null } = {}, now = new Date()) {
  const uses = Number(maxUses)
  if (!Number.isInteger(uses) || uses < 1 || uses > MAX_INVITE_USES) {
    throw new AuthError(`Max uses must be a whole number from 1 to ${MAX_INVITE_USES}.`, 'BAD_MAX_USES', 400)
  }
  let expires = null
  if (expiresAt) {
    // A bare date (the admin form's <input type="date">) means the end of that day, US Eastern standard time.
    const raw = String(expiresAt)
    expires = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T23:59:59.999-05:00`) : new Date(raw)
    if (Number.isNaN(expires.getTime())) throw new AuthError('Expiry must be a date.', 'BAD_EXPIRY', 400)
    if (expires <= now) throw new AuthError('Expiry must be in the future.', 'BAD_EXPIRY', 400)
  }
  const cleanNote = note == null || String(note).trim() === '' ? null : String(note).trim().slice(0, 120)
  return { maxUses: uses, expiresAt: expires, note: cleanNote }
}

export async function createInvite(db, { createdById, maxUses, expiresAt, note, now = new Date() }) {
  const data = cleanInviteInput({ maxUses, expiresAt, note }, now)
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db.inviteCode.create({ data: { ...data, code: `CD-${randomCode(2, 4)}`, createdById: createdById ?? null } })
    } catch (err) {
      if (err?.code !== 'P2002') throw err // code collision: draw again
    }
  }
  throw new Error('Could not generate a unique invite code')
}

export const inviteView = (inv, now = new Date()) => ({
  id: inv.id,
  code: inv.code,
  note: inv.note ?? null,
  maxUses: inv.maxUses,
  usesCount: inv.usesCount,
  expiresAt: inv.expiresAt ? new Date(inv.expiresAt).toISOString() : null,
  revokedAt: inv.revokedAt ? new Date(inv.revokedAt).toISOString() : null,
  createdAt: inv.createdAt ? new Date(inv.createdAt).toISOString() : null,
  status: inv.revokedAt ? 'revoked'
    : inv.expiresAt && new Date(inv.expiresAt) <= now ? 'expired'
    : inv.usesCount >= inv.maxUses ? 'used' : 'active',
})

export async function revokeInvite(db, { id, now = new Date() }) {
  const inv = await db.inviteCode.findUnique({ where: { id } })
  if (!inv) throw new AuthError('Invite not found.', 'NOT_FOUND', 404)
  if (inv.revokedAt) return inv
  return db.inviteCode.update({ where: { id }, data: { revokedAt: now } })
}

// ── Waitlist ─────────────────────────────────────────────────────────────────

export const WAITLIST_OPTIONS = Object.freeze({
  primaryBroker: ['Schwab/thinkorswim', 'Fidelity', 'Robinhood', 'Webull', 'IBKR', 'Tradier', 'Alpaca', 'Paper only'],
  topRuleHelp: ['Holding planned stops', 'Stopping after a loss', 'Avoiding chased entries', 'Closing on time', 'Completing reviews'],
  typicalHours: ['First hour', 'First 2–3 hours', 'Full session', 'Around a day job'],
})
const LIMITS = { primaryBroker: 40, topRuleHelp: 64, typicalHours: 40 }

/** Optional answers outside the known lists are dropped rather than rejected: the form may evolve. */
function cleanOption(field, value) {
  if (value == null || value === '') return null
  const v = String(value).trim().slice(0, LIMITS[field])
  const known = WAITLIST_OPTIONS[field]
  const key = (x) => x.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, '')
  return known.find((k) => key(k) === key(v)) ?? null
}

export const WAITLIST_CONFIRMATION = 'You are on the list. We will email you once when a beta slot opens.'

/** Adds the email once. A repeat (or an existing account) gets the same answer and changes nothing. */
export async function joinWaitlist(db, body = {}) {
  const email = normalizeEmail(body.email)
  const data = {
    email,
    primaryBroker: cleanOption('primaryBroker', body.primaryBroker),
    topRuleHelp: cleanOption('topRuleHelp', body.topRuleHelp),
    typicalHours: cleanOption('typicalHours', body.typicalHours),
  }
  try {
    await db.waitlistEntry.create({ data })
  } catch (err) {
    if (err?.code !== 'P2002') throw err
  }
  return { ok: true, message: WAITLIST_CONFIRMATION }
}

/** Admin "Issue invite": a single-use code linked to the waitlist row, which becomes `invited`. */
export async function inviteFromWaitlist(db, { entryId, createdById, now = new Date() }) {
  const entry = await db.waitlistEntry.findUnique({ where: { id: entryId } })
  if (!entry) throw new AuthError('Waitlist entry not found.', 'NOT_FOUND', 404)
  if (entry.status !== 'waiting') throw new AuthError(`This entry is already ${entry.status}.`, 'ALREADY_INVITED', 409)
  const invite = await createInvite(db, { createdById, maxUses: 1, note: 'Waitlist', now })
  const { count } = await db.waitlistEntry.updateMany({
    where: { id: entry.id, status: 'waiting' },
    data: { status: 'invited', inviteCodeId: invite.id, invitedAt: now },
  })
  if (count !== 1) {
    await db.inviteCode.update({ where: { id: invite.id }, data: { revokedAt: now } })
    throw new AuthError('This entry was invited by someone else just now.', 'ALREADY_INVITED', 409)
  }
  return { entry: { ...entry, status: 'invited', inviteCodeId: invite.id, invitedAt: now }, invite }
}
