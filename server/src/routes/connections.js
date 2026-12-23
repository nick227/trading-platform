// /api/connections — mounted behind authenticate. Every query is scoped to request.user.id.
import prisma from '../loaders/prisma.js'
import { ConnectionError, disconnectConnection, listConnections, startConnection, syncConnection } from '../services/shell/connections.js'
import { BrokerConnectError, connectAlpacaKeys } from '../v2/brokers/connect.js'

export default async function connectionRoutes(fastify) {
  const fail = (reply, err) => {
    if (!(err instanceof ConnectionError)) throw err
    return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
  }

  fastify.get('/', async (request) => listConnections(prisma, request.user.id))

  // Slice 1: Alpaca API keys for read-only fill sync (paper; live only for allowlisted users). Keys never echo back.
  fastify.post('/alpaca/keys', {
    schema: { body: { type: 'object', required: ['apiKey', 'apiSecret'], additionalProperties: false, properties: {
      apiKey: { type: 'string', minLength: 1, maxLength: 128 }, apiSecret: { type: 'string', minLength: 1, maxLength: 256 },
      environment: { type: 'string', enum: ['alpaca_paper', 'alpaca_live'] },
    } } },
  }, async (request, reply) => {
    try {
      const { id, rotated } = await connectAlpacaKeys(prisma, { userId: request.user.id, ...request.body })
      request.log.info({ userId: request.user.id, connectionId: id, rotated }, 'broker_keys_connected') // ids only
      const list = await listConnections(prisma, request.user.id)
      return reply.code(rotated ? 200 : 201).send({ ...list, connectedId: id })
    } catch (err) {
      if (err instanceof BrokerConnectError) return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
      throw err
    }
  })

  fastify.post('/:provider/start', async (request, reply) => {
    try { return await startConnection(request.params.provider) } catch (err) { return fail(reply, err) }
  })

  fastify.post('/:id/sync', async (request, reply) => {
    try { return await syncConnection(prisma, request.user.id, request.params.id, { log: request.log }) } catch (err) { return fail(reply, err) }
  })

  fastify.delete('/:id', async (request, reply) => {
    try {
      return await disconnectConnection(prisma, request.user.id, request.params.id, { log: request.log, ipAddress: request.ip ?? null })
    } catch (err) { return fail(reply, err) }
  })
}
