/**
 * DB-backed sign-in sessions. The access_token JWT carries { sub, sid }; a request is signed in only while
 * the Session row named by sid exists, belongs to sub, is not revoked and has not expired. Revoking the row
 * (sign out, password reset, suspension, account deletion, "sign out other devices") ends that cookie on
 * its next request instead of when the JWT expires.
 */
const MIN = 60_000
const DAY = 24 * 60 * MIN

export const SESSION_IDLE_MS = 7 * DAY // rolling: extended on use
export const SESSION_ABSOLUTE_MS = 30 * DAY // hard cap from sign-in
export const TOUCH_EVERY_MS = 15 * MIN // lastSeenAt/expiresAt writes at most this often
export const COOKIE_NAME = 'access_token'

const clip = (value, max) => (value == null ? null : String(value).slice(0, max))

export async function createSession(db, { userId, userAgent = null, ipAddress = null, now = new Date() }) {
  const absoluteExpiresAt = new Date(now.getTime() + SESSION_ABSOLUTE_MS)
  return db.session.create({
    data: {
      userId,
      userAgent: clip(userAgent, 255),
      ipAddress: clip(ipAddress, 64),
      lastSeenAt: now,
      expiresAt: new Date(Math.min(now.getTime() + SESSION_IDLE_MS, absoluteExpiresAt.getTime())),
      absoluteExpiresAt,
    },
  })
}

export const isLive = (session, now = new Date()) =>
  Boolean(session) && session.revokedAt == null && session.expiresAt > now && session.absoluteExpiresAt > now

/** The live session for (sid, userId), or null. Extends the rolling window at most every 15 minutes. */
export async function loadLiveSession(db, { sid, userId, now = new Date() }) {
  if (!sid || typeof sid !== 'string') return null
  const session = await db.session.findUnique({ where: { id: sid } })
  if (!session || session.userId !== userId || !isLive(session, now)) return null
  if (now.getTime() - new Date(session.lastSeenAt).getTime() >= TOUCH_EVERY_MS) {
    const expiresAt = new Date(Math.min(now.getTime() + SESSION_IDLE_MS, new Date(session.absoluteExpiresAt).getTime()))
    // Conditional on still being unrevoked, so a touch racing a revoke can't resurrect anything.
    await db.session.updateMany({ where: { id: sid, revokedAt: null }, data: { lastSeenAt: now, expiresAt } }).catch(() => {})
    return { ...session, lastSeenAt: now, expiresAt }
  }
  return session
}

export async function revokeSession(db, { sid, userId, now = new Date() }) {
  const { count } = await db.session.updateMany({ where: { id: sid, userId, revokedAt: null }, data: { revokedAt: now } })
  return count
}

/** Revokes every live session of the user, optionally keeping one (the caller's own). */
export async function revokeAllSessions(db, { userId, exceptSid = null, now = new Date() }) {
  const where = { userId, revokedAt: null }
  if (exceptSid) where.NOT = { id: exceptSid }
  const { count } = await db.session.updateMany({ where, data: { revokedAt: now } })
  return count
}

/** Plain browser label from a user agent: "Chrome on macOS". Never the raw string's full detail. */
export function deviceLabel(userAgent) {
  const ua = String(userAgent ?? '')
  if (!ua) return 'Browser session'
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : null
  if (browser && os) return `${browser} on ${os}`
  return browser ?? os ?? 'Browser session'
}

export async function listLiveSessions(db, { userId, currentSid = null, now = new Date() }) {
  const rows = await db.session.findMany({ where: { userId, revokedAt: null }, orderBy: { lastSeenAt: 'desc' } })
  return rows.filter((s) => isLive(s, now)).map((s) => ({
    id: s.id,
    device: deviceLabel(s.userAgent),
    userAgent: s.userAgent,
    ipAddress: s.ipAddress,
    lastSeenAt: new Date(s.lastSeenAt).toISOString(),
    createdAt: new Date(s.createdAt).toISOString(),
    current: s.id === currentSid,
  }))
}

export function cookieOptions() {
  const isProduction = process.env.NODE_ENV === 'production'
  return {
    httpOnly: true,
    // The production web and API are separate Railway services: keep the existing cross-site cookie.
    sameSite: isProduction ? 'none' : 'lax',
    secure: isProduction,
    path: '/',
    maxAge: SESSION_ABSOLUTE_MS / 1000,
  }
}

/** Creates a Session row and sets the access_token cookie carrying { sub, sid }. */
export async function signIn(fastify, db, reply, { user, request, now = new Date() }) {
  const session = await createSession(db, {
    userId: user.id,
    userAgent: request.headers?.['user-agent'] ?? null,
    ipAddress: request.ip ?? null,
    now,
  })
  const token = fastify.jwt.sign({ sub: user.id, sid: session.id }, { expiresIn: Math.floor(SESSION_ABSOLUTE_MS / 1000) })
  reply.setCookie(COOKIE_NAME, token, cookieOptions())
  return session
}

export function clearSessionCookie(reply) {
  const { httpOnly, sameSite, secure, path } = cookieOptions()
  reply.clearCookie(COOKIE_NAME, { httpOnly, sameSite, secure, path })
}
