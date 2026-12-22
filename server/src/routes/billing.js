// /api/billing — mounted behind authenticate. No Stripe calls during the closed beta.
import prisma from '../loaders/prisma.js'
import { billingSummary, saveAttestation, BillingError, BILLING_NOT_ENABLED } from '../services/shell/billing.js'

export default async function billingRoutes(fastify) {
  const fail = (reply, err) => {
    if (!(err instanceof BillingError)) throw err
    return reply.code(err.statusCode).send({ error: { code: err.code, message: err.message } })
  }

  fastify.get('/summary', async (request) => billingSummary(prisma, request.user))

  fastify.put('/attestation', async (request, reply) => {
    try {
      return await saveAttestation(prisma, request.user, request.body?.attestation)
    } catch (err) { return fail(reply, err) }
  })

  fastify.post('/checkout', async (_request, reply) => fail(reply, BILLING_NOT_ENABLED()))
  fastify.post('/portal', async (_request, reply) => fail(reply, BILLING_NOT_ENABLED()))
}
