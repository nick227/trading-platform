import prisma from '../loaders/prisma.js'
import { COOKIE_NAME, loadLiveSession } from '../services/auth/sessions.js'
import { emailIsVerified } from '../services/auth/betaFlags.js'

/**
 * Resolves the signed-in user from the access_token JWT ({ sub, sid }) and its Session row.
 * Returns { user, session } or { error: [status, body, logEvent] }. A token without sid (issued before
 * DB sessions, or a 2FA challenge token) is not a session and never authenticates.
 */
async function resolve(request) {
  let payload
  try {
    payload = await request.jwtVerify()
  } catch {
    return { error: [401, { error: 'Authentication failed' }, 'auth_failed'] }
  }
  if (!payload?.sub || !payload.sid || payload.typ) return { error: [401, { error: 'Authentication failed' }, 'auth_no_session'] }

  const [session, user] = await Promise.all([
    loadLiveSession(prisma, { sid: payload.sid, userId: payload.sub }),
    prisma.user.findUnique({ where: { id: payload.sub }, include: { subscription: true } }),
  ])
  if (!session) return { error: [401, { error: 'Session ended. Sign in again.', code: 'SESSION_ENDED' }, 'auth_session_ended'] }
  if (!user || user.deletedAt) return { error: [401, { error: 'User not found' }, 'auth_user_not_found'] }
  if (user.status === 'suspended') {
    return { error: [403, { error: 'This account is suspended. Contact support for help.', code: 'ACCOUNT_SUSPENDED' }, 'auth_user_suspended'] }
  }
  if (user.subscription?.status !== 'ACTIVE') return { error: [401, { error: 'Subscription not active' }, 'auth_subscription_inactive'] }
  return { user, session }
}

/** Reads a session when one is present. Public pages keep working without it. */
export async function attachUser(request) {
  try {
    const { user, session } = await resolve(request)
    request.user = user ?? null
    request.authSession = session ?? null
  } catch {
    request.user = null
    request.authSession = null
  }
}

export async function authenticate(request, reply) {
  request.log.info({
    hasAuthCookie: Boolean(request.cookies?.[COOKIE_NAME]),
    cookieCount: Object.keys(request.cookies ?? {}).length
  }, 'auth_check_start')

  let result
  try {
    result = await resolve(request)
  } catch (error) {
    request.log.warn({ error: error.message }, 'auth_failed')
    return reply.code(401).send({ error: 'Authentication failed' })
  }
  if (result.error) {
    const [status, body, event] = result.error
    request.log.warn({ userId: status === 403 ? request.user?.sub : undefined }, event)
    request.user = null // never leave the bare JWT payload behind as if it were a user
    request.authSession = null
    return reply.code(status).send(body)
  }
  request.user = result.user
  request.authSession = result.session
}

/** For desk data (/api/v2): the email must be verified. Runs after authenticate. */
export async function requireVerified(request, reply) {
  if (request.user && !emailIsVerified(request.user)) {
    return reply.code(403).send({ error: { code: 'EMAIL_UNVERIFIED', message: 'Verify your email to open the desk.' } })
  }
}
