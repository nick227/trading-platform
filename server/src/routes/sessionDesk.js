import prisma from '../loaders/prisma.js'
import {
  bootstrap, createSession, lockPlan, stepBar
} from '../sessionDesk/sessionService.js'
import {
  closeTrade, openTrade, readAudit, readSnapshot, setAdherence, setStandDown
} from '../sessionDesk/sessionActions.js'

function send(handler) {
  return async (request, reply) => {
    try {
      return { data: await handler(request) }
    } catch (error) {
      if (!error.status) throw error
      return reply.code(error.status).send({ error: error.message })
    }
  }
}

export default async function sessionDeskRoutes(fastify) {
  const userId = request => request.user.id

  fastify.get('/bootstrap', send(request => bootstrap(prisma, userId(request))))
  fastify.get('/sessions/:sessionId', send(request => readSnapshot(prisma, userId(request), request.params.sessionId)))
  fastify.get('/sessions/:sessionId/audit', send(request => readAudit(prisma, userId(request), request.params.sessionId)))
  fastify.post('/sessions', send(request => createSession(prisma, userId(request), request.body ?? {})))
  fastify.post('/sessions/:sessionId/lock-plan', send(request => lockPlan(prisma, userId(request), request.params.sessionId)))
  fastify.post('/sessions/:sessionId/step-bar', send(request => stepBar(prisma, userId(request), request.params.sessionId)))
  fastify.post('/sessions/:sessionId/journal-trades', send(request => openTrade(prisma, userId(request), request.params.sessionId, request.body ?? {})))
  fastify.post('/sessions/:sessionId/journal-trades/:tradeId/close', send(request => (
    closeTrade(prisma, userId(request), request.params.sessionId, request.params.tradeId, request.body ?? {})
  )))
  fastify.post('/sessions/:sessionId/stand-down', send(request => (
    setStandDown(prisma, userId(request), request.params.sessionId, request.body?.action)
  )))
  fastify.post('/sessions/:sessionId/adherence', send(request => (
    setAdherence(prisma, userId(request), request.params.sessionId, request.body?.status ?? null)
  )))
}
