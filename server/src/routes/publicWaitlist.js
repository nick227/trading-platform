// POST /api/public/waitlist — /request-access. Public, rate-limited, and silent about duplicates: a repeat
// email (or one that already has an account) gets exactly the same answer as a new one.
import prisma from '../loaders/prisma.js'
import { AuthThrottle } from '../middleware/authThrottle.js'
import { joinWaitlist } from '../services/auth/invites.js'
import { looksLikeEmail, normalizeEmail } from '../services/auth/tokens.js'

export default async function publicWaitlistRoutes(fastify, opts = {}) {
  const db = opts.prisma ?? prisma
  const throttle = opts.throttle ?? new AuthThrottle({ clientIpTrusted: Boolean(fastify.clientIpTrusted) })
  const sweep = setInterval(() => throttle.sweep(), 5 * 60_000)
  sweep.unref?.()
  fastify.addHook('onClose', async () => clearInterval(sweep))

  fastify.post('/', async (request, reply) => {
    const email = normalizeEmail(request.body?.email)
    if (!looksLikeEmail(email)) return reply.code(400).send({ error: { code: 'EMAIL_INVALID', message: 'Enter a valid email address.' } })
    const who = { ip: request.ip, email }
    const wait = throttle.retryAfter('waitlist', who)
    if (wait > 0) {
      reply.header('Retry-After', String(wait))
      return reply.code(429).send({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' }, retryAfterSeconds: wait })
    }
    throttle.record('waitlist', who)
    return joinWaitlist(db, { ...request.body, email })
  })
}
