// v2 Daily Trading Calendar API (read side, Phase 1). Mounted at /api/v2 behind authenticate.
import prisma from '../../loaders/prisma.js'
import { loadDay, loadMonth, parseSession, todaySession } from '../../v2/dayView.js'

export default async function v2Routes(fastify) {
  const fail = (reply, err) => {
    if (err?.statusCode === 400) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: err.message } })
    throw err
  }
  fastify.get('/day', async (request, reply) => {
    try {
      const session = parseSession(request.query?.session)
      return { data: await loadDay(prisma, { userId: request.user.id, session }) }
    } catch (err) { return fail(reply, err) }
  })
  fastify.get('/month', async (request, reply) => {
    try {
      const month = request.query?.month || todaySession().slice(0, 7)
      return { data: await loadMonth(prisma, { userId: request.user.id, month }) }
    } catch (err) { return fail(reply, err) }
  })
}
