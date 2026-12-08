import marketRoutes from './marketRoutes.js'
import researchRoutes from './researchRoutes.js'
import legacyRoutes from './legacyRoutes.js'

export default async function engineRoutes(fastify, opts) {
  await fastify.register(marketRoutes)
  await fastify.register(researchRoutes)
  await fastify.register(legacyRoutes)
}
