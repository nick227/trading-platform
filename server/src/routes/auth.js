import bcrypt from 'bcryptjs'
import prisma from '../loaders/prisma.js'
import { authenticate } from '../middleware/authenticate.js'
import { AuthThrottle } from '../middleware/authThrottle.js'
import {
  DEFAULT_PAPER_ACCOUNT_KIND,
  DEFAULT_PAPER_STARTING_CASH,
  defaultPaperPortfolioIdForUser
} from '../services/defaultPaperPortfolioService.js'
import { AuthError, sendAuthError } from '../services/auth/tokens.js'
import { clearSessionCookie, COOKIE_NAME, listLiveSessions, revokeAllSessions, revokeSession, signIn } from '../services/auth/sessions.js'
import { validateInvite } from '../services/auth/invites.js'
import { verifySecondFactor } from '../services/auth/account.js'
import {
  applyPasswordReset,
  changePassword,
  completeOnboarding, dismissWelcome,
  issuePasswordReset,
  resendVerification,
  sendVerification,
  signupWithInvite,
  userView,
  verifyEmailToken
} from '../services/auth/lifecycle.js'

const CHALLENGE_TYP = '2fa_challenge'
const INVALID_LOGIN = 'Invalid email or password.'
const SUSPENDED = 'This account is suspended. Contact support for help.'

export default async function authRoutes(fastify, opts = {}) {
  const db = opts.prisma ?? prisma

  // request.ip is the real client only when trustProxy is configured (see authThrottle.js).
  const throttle = opts.throttle ?? new AuthThrottle({ clientIpTrusted: Boolean(fastify.clientIpTrusted) })
  const sweep = setInterval(() => throttle.sweep(), 5 * 60_000)
  sweep.unref?.()
  fastify.addHook('onClose', async () => clearInterval(sweep))

  const tooMany = (reply, wait, error) => {
    reply.request.log.warn({ retryAfterSeconds: wait }, 'auth_throttled') // no email, no address
    reply.header('Retry-After', String(wait))
    return reply.code(429).send({ error, retryAfterSeconds: wait })
  }

  /** Signs the user in (new Session row + cookie) and answers with the shell's user view. */
  const finishLogin = async (request, reply, user) => {
    await signIn(fastify, db, reply, { user, request })
    return userView(user)
  }

  // POST /api/auth/register — the old open sign-up. CadenceDesk is invite-only (POST /signup), so this is
  // off unless ALLOW_OPEN_REGISTRATION=true; it would otherwise bypass the invite gate.
  fastify.post('/register', async (request, reply) => {
    if (process.env.ALLOW_OPEN_REGISTRATION !== 'true') {
      return reply.code(403).send({ error: 'Sign-up is invite-only. Use your invite link.', code: 'INVITE_ONLY' })
    }
    const { email, password, fullName } = request.body ?? {}
    if (!email || !password || !fullName) {
      return reply.code(400).send({ error: 'email, password, and fullName are required' })
    }

    const who = { ip: request.ip, email }
    const wait = throttle.retryAfter('register', who)
    if (wait > 0) return tooMany(reply, wait, 'Too many sign-up attempts. Please try again later.')
    throttle.record('register', who)

    const existing = await db.user.findUnique({ where: { email } })
    if (existing) return reply.code(409).send({ error: 'Email already registered' })

    const passwordHash = await bcrypt.hash(password, 12)
    const userData = {
      email,
      passwordHash,
      fullName,
      subscription: {
        create: {
          status: 'ACTIVE',
          plan: 'BASIC',
          endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30-day trial
        }
      }
    }

    const provisionDefaultPaper = async (dbClient, userId) => {
      if (typeof dbClient?.portfolio?.upsert !== 'function') return null
      const portfolioId = defaultPaperPortfolioIdForUser(userId)
      const createdPortfolio = await dbClient.portfolio.upsert({
        where: { id: portfolioId },
        update: { accountKind: DEFAULT_PAPER_ACCOUNT_KIND },
        create: {
          id: portfolioId,
          userId,
          accountKind: DEFAULT_PAPER_ACCOUNT_KIND,
          name: 'Simulated Paper Portfolio',
          cashBalance: DEFAULT_PAPER_STARTING_CASH,
          totalValue: DEFAULT_PAPER_STARTING_CASH
        }
      })
      if (typeof dbClient?.defaultPaperPortfolio?.create === 'function') {
        await dbClient.defaultPaperPortfolio.create({
          data: { userId, portfolioId: createdPortfolio.id }
        })
      }
      return createdPortfolio
    }

    const { user, portfolio } = typeof db.$transaction === 'function'
      ? await db.$transaction(async (tx) => {
          const createdUser = await tx.user.create({ data: userData })
          const createdPortfolio = await provisionDefaultPaper(tx, createdUser.id)
          return { user: createdUser, portfolio: createdPortfolio }
        })
      : await (async () => {
          const createdUser = await db.user.create({ data: userData })
          const createdPortfolio = await provisionDefaultPaper(db, createdUser.id)
          return { user: createdUser, portfolio: createdPortfolio }
        })()

    return reply.code(201).send({
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role || 'user',
      ...(portfolio ? { defaultPaperPortfolioId: portfolio.id } : {})
    })
  })

  // POST /api/auth/login — email + password; a 2FA account gets a 5-minute challenge token instead of a session.
  fastify.post('/login', async (request, reply) => {
    const { email, password } = request.body ?? {}
    if (!email || !password) {
      return reply.code(400).send({ error: 'email and password are required' })
    }

    const who = { ip: request.ip, email }
    const wait = throttle.retryAfter('login', who)
    if (wait > 0) return tooMany(reply, wait, 'Too many failed sign-in attempts. Please wait a few minutes and try again.')

    const user = await db.user.findUnique({
      where: { email },
      include: { subscription: true }
    })
    if (!user || user.deletedAt || !(await bcrypt.compare(password, user.passwordHash))) {
      throttle.record('login', who)
      return reply.code(401).send({ error: INVALID_LOGIN })
    }
    throttle.clear(who)
    // Only someone who knows the password learns the account is suspended.
    if (user.status === 'suspended') return reply.code(403).send({ error: SUSPENDED, code: 'ACCOUNT_SUSPENDED' })

    if (user.twoFactorEnabled) {
      const challengeToken = fastify.jwt.sign({ sub: user.id, typ: CHALLENGE_TYP }, { expiresIn: '5m' })
      return { requiresTwoFactor: true, challengeToken }
    }
    return finishLogin(request, reply, user)
  })

  // POST /api/auth/login/2fa { challengeToken, code } — a 6-digit TOTP code or one single-use recovery code.
  fastify.post('/login/2fa', async (request, reply) => {
    const { challengeToken, code } = request.body ?? {}
    let payload
    try {
      payload = fastify.jwt.verify(String(challengeToken ?? ''))
    } catch {
      payload = null
    }
    if (!payload || payload.typ !== CHALLENGE_TYP || !payload.sub) {
      return reply.code(401).send({ error: { code: 'CHALLENGE_EXPIRED', message: 'Your sign-in check expired. Sign in again.' } })
    }
    const user = await db.user.findUnique({ where: { id: payload.sub }, include: { subscription: true } })
    if (!user || user.deletedAt || !user.twoFactorEnabled) {
      return reply.code(401).send({ error: { code: 'CHALLENGE_EXPIRED', message: 'Your sign-in check expired. Sign in again.' } })
    }
    if (user.status === 'suspended') return reply.code(403).send({ error: { code: 'ACCOUNT_SUSPENDED', message: SUSPENDED } })

    const who = { ip: request.ip, email: user.email }
    const wait = throttle.retryAfter('login', who)
    if (wait > 0) return tooMany(reply, wait, 'Too many failed sign-in attempts. Please wait a few minutes and try again.')
    if (!(await verifySecondFactor(db, user.id, code))) {
      throttle.record('login', who)
      return reply.code(401).send({ error: { code: 'CODE_INVALID', message: 'Invalid verification code.' } })
    }
    throttle.clear(who)
    return finishLogin(request, reply, user)
  })

  // GET /api/auth/invites/validate?code= — { valid } only; never the note, creator or uses left.
  fastify.get('/invites/validate', async (request, reply) => {
    const who = { ip: request.ip, email: '' }
    const wait = throttle.retryAfter('invite', who)
    if (wait > 0) return tooMany(reply, wait, 'Too many invite checks. Please try again later.')
    throttle.record('invite', who)
    return validateInvite(db, request.query?.code)
  })

  // POST /api/auth/signup — invite-gated account creation; signs in and emails a verification link.
  fastify.post('/signup', async (request, reply) => {
    const body = request.body ?? {}
    const who = { ip: request.ip, email: body.email }
    const wait = throttle.retryAfter('register', who)
    if (wait > 0) return tooMany(reply, wait, 'Too many sign-up attempts. Please try again later.')
    throttle.record('register', who)
    try {
      const user = await signupWithInvite(db, body)
      await signIn(fastify, db, reply, { user, request })
      await sendVerification(db, user).catch((err) => request.log.warn({ err: err?.message }, 'signup_verification_not_sent'))
      return reply.code(201).send(userView(user))
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  // GET /api/auth/verify-email?token= — single use, 24 h. Works signed in or not (the link may open elsewhere).
  fastify.get('/verify-email', async (request, reply) => {
    try {
      const { user, purpose } = await verifyEmailToken(db, request.query?.token)
      return { ok: true, purpose, emailVerifiedAt: new Date(user.emailVerifiedAt).toISOString(), onboardingCompleted: Boolean(user.onboardingCompletedAt) }
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  fastify.post('/verify-email/resend', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      return await resendVerification(db, request.user)
    } catch (err) {
      if (err.retryAfterSeconds) reply.header('Retry-After', String(err.retryAfterSeconds))
      return sendAuthError(reply, err)
    }
  })

  fastify.post('/welcome/dismiss', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      return { ok: true, user: userView(await dismissWelcome(db, request.user)) }
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  fastify.post('/onboarding/complete', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const user = await completeOnboarding(db, request.user)
      return { ok: true, onboardingCompletedAt: new Date(user.onboardingCompletedAt).toISOString(), user: userView(user) }
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  // GET /api/auth/client-address — proxy-chain diagnostic for setting TRUST_PROXY.
  // Off (404) unless CLIENT_ADDRESS_PROBE_KEY is set; the caller must send that key.
  // Reports only what this request carried, never stored and never logged.
  fastify.get('/client-address', async (request, reply) => {
    const key = process.env.CLIENT_ADDRESS_PROBE_KEY
    if (!key || request.headers['x-probe-key'] !== key) return reply.code(404).send({ error: 'Not Found' })
    return {
      socket: request.socket?.remoteAddress ?? null,
      xForwardedFor: request.headers['x-forwarded-for'] ?? null,
      xRealIp: request.headers['x-real-ip'] ?? null,
      clientIpTrusted: Boolean(fastify.clientIpTrusted),
      ip: request.ip,
      ips: request.ips ?? null,
    }
  })

  // POST /api/auth/forgot-password — always { ok: true }, whether or not the email has an account.
  fastify.post('/forgot-password', async (request, reply) => {
    const email = String(request.body?.email ?? '').trim()
    if (!email) return reply.code(400).send({ error: 'email is required' })
    const who = { ip: request.ip, email }
    const wait = throttle.retryAfter('register', who)
    if (wait > 0) return tooMany(reply, wait, 'Too many reset attempts. Please try again later.')
    throttle.record('register', who)
    await issuePasswordReset(db, email).catch((err) => request.log.warn({ err: err?.message }, 'password_reset_issue_failed'))
    return { ok: true }
  })

  // POST /api/auth/reset-password — new password; every session of the account ends.
  fastify.post('/reset-password', async (request, reply) => {
    try {
      const result = await applyPasswordReset(db, request.body?.token, request.body?.password)
      clearSessionCookie(reply)
      return result
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  // POST /api/auth/change-password — needs the current password; other devices are signed out.
  fastify.post('/change-password', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      return await changePassword(db, {
        user: request.user,
        currentPassword: request.body?.currentPassword,
        password: request.body?.password,
        currentSid: request.authSession?.id,
      })
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  // ── Sessions ────────────────────────────────────────────────────────────────

  fastify.get('/sessions', { preHandler: [authenticate] }, async (request) => ({
    sessions: await listLiveSessions(db, { userId: request.user.id, currentSid: request.authSession?.id }),
  }))

  fastify.delete('/sessions/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const count = await revokeSession(db, { sid: request.params.id, userId: request.user.id })
    if (!count) return sendAuthError(reply, new AuthError('Session not found.', 'NOT_FOUND', 404))
    if (request.params.id === request.authSession?.id) clearSessionCookie(reply)
    return { ok: true }
  })

  fastify.post('/sessions/revoke-others', { preHandler: [authenticate] }, async (request) => ({
    ok: true,
    revoked: await revokeAllSessions(db, { userId: request.user.id, exceptSid: request.authSession?.id }),
  }))

  // POST /api/auth/logout — ends this session server-side (when the cookie is still valid) and clears it.
  fastify.post('/logout', async (request, reply) => {
    try {
      if (request.cookies?.[COOKIE_NAME]) {
        const payload = await request.jwtVerify()
        if (payload?.sid && payload?.sub) await revokeSession(db, { sid: payload.sid, userId: payload.sub })
      }
    } catch {
      // An expired or foreign cookie has nothing to revoke.
    }
    clearSessionCookie(reply)
    return { ok: true }
  })

  // GET /api/auth/me — current user from the cookie, including the shell's verification/onboarding gates.
  fastify.get('/me', { preHandler: [authenticate] }, async (request) => userView(request.user))
}

