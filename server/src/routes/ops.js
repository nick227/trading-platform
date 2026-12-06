import opsService from '../services/opsService.js'
import { cacheHealthCheck, getCacheStats } from '../middleware/caching.js'
import { requireAdmin } from '../middleware/requireAdmin.js'

export default async function opsRoutes(app) {
  app.get('/overview', async (request, reply) => {
    const data = await opsService.getOverview()
    return reply.send({ data })
  })

  app.get('/audits', async (request, reply) => {
    const data = await opsService.getAudits(request.query)
    return reply.send({ data })
  })

  app.get('/metrics', { preHandler: [requireAdmin] }, async (_request, reply) => {
    const mem = process.memoryUsage()
    return reply.send({
      data: {
        uptimeSeconds: Math.floor(process.uptime()),
        memory: {
          rssBytes: mem.rss,
          heapUsedBytes: mem.heapUsed,
          heapTotalBytes: mem.heapTotal
        },
        caches: getCacheStats(),
        cacheHealth: cacheHealthCheck()
      }
    })
  })
}
