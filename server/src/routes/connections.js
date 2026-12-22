// /api/connections — mounted behind authenticate. Every query is scoped to request.user.id.
import prisma from '../loaders/prisma.js'
import { ConnectionError, disconnectConnection, listConnections, startConnection, syncConnection } from '../services/shell/connections.js'

export default async function connectionRoutes(fastify) {
  const fail = (reply, err) => {
    if (!(err instanceof ConnectionError)) throw err
    return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
  }

  fastify.get('/', async (request) => listConnections(prisma, request.user.id))

  fastify.post('/:provider/start', async (request, reply) => {
    try { return await startConnection(request.params.provider) } catch (err) { return fail(reply, err) }
  })

  fastify.post('/:id/sync', async (request, reply) => {
    try { return await syncConnection(prisma, request.user.id, request.params.id) } catch (err) { return fail(reply, err) }
  })

  fastify.delete('/:id', async (request, reply) => {
    try {
      return await disconnectConnection(prisma, request.user.id, request.params.id, { log: request.log, ipAddress: request.ip ?? null })
    } catch (err) { return fail(reply, err) }
  })
}
