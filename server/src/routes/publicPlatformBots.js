import { getPlatformResult, listPlatformResults } from '../services/platformResultsService.js'

/**
 * /api/public/platform-bots — recorded paper-trading results of TradeLoom's own bots, readable
 * without an account. Distinct from /api/public/strategies, which publishes historical backtests.
 */
export default async function publicPlatformBotRoutes(app) {
  const cache = (reply, seconds = 300) => reply.header('Cache-Control', `public, max-age=${seconds}`)

  app.get('/', async (_request, reply) => {
    cache(reply)
    return { data: await listPlatformResults() }
  })

  app.get('/:templateId', async (request, reply) => {
    const result = await getPlatformResult(String(request.params.templateId))
    if (!result) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'No TradeLoom paper bot runs this strategy' } })
    cache(reply)
    return { data: result }
  })
}
