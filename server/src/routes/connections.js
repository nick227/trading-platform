// /api/connections — mounted behind authenticate. Every query is scoped to request.user.id.
import prisma from '../loaders/prisma.js'
import { ConnectionError, disconnectConnection, listConnections, startConnection, syncConnection } from '../services/shell/connections.js'
import { BrokerConnectError, connectAlpacaKeys } from '../v2/brokers/connect.js'
import { completeSchwabOAuth, selectSchwabAccount } from '../v2/brokers/schwabOAuth.js'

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

  fastify.get('/oauth/schwab/callback', async (request, reply) => {
    const { code, state, error } = request.query ?? {}
    if (error) {
      return reply.redirect(`/settings/connections?schwab=error&reason=${encodeURIComponent(String(error).slice(0, 48))}`)
    }
    try {
      const { id, rotated, needsAccountSelection, returnTo } = await completeSchwabOAuth(prisma, { userId: request.user.id, code, state })
      request.log.info({ userId: request.user.id, connectionId: id, rotated, needsAccountSelection }, 'schwab_oauth_connected') // ids only
      if (needsAccountSelection) {
        return reply.redirect(`/settings/connections?schwab=select_account&connectionId=${encodeURIComponent(id)}`)
      }
      return reply.redirect(`${returnTo}?schwab=connected`)
    } catch (err) {
      if (err instanceof BrokerConnectError) {
        return reply.redirect(`/settings/connections?schwab=error&reason=${encodeURIComponent(String(err.code).toLowerCase())}`)
      }
      throw err
    }
  })

  fastify.post('/:id/account', {
    schema: { body: { type: 'object', required: ['accountHash'], additionalProperties: false, properties: {
      accountHash: { type: 'string', minLength: 1, maxLength: 128 },
    } } },
  }, async (request, reply) => {
    try {
      await selectSchwabAccount(prisma, { userId: request.user.id, connectionId: request.params.id, accountHash: request.body.accountHash })
      request.log.info({ userId: request.user.id, connectionId: request.params.id }, 'schwab_account_selected') // ids only
      return await listConnections(prisma, request.user.id)
    } catch (err) {
      if (err instanceof BrokerConnectError) return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
      throw err
    }
  })

  fastify.post('/:provider/start', async (request, reply) => {
    try {
      return await startConnection(request.params.provider, {
        userId: request.user.id,
        returnTo: request.body?.returnTo,
      })
    } catch (err) { return fail(reply, err) }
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
