import opsService from '../services/opsService.js'
import { cacheHealthCheck, getCacheStats } from '../middleware/caching.js'
import { requireAdmin } from '../middleware/requireAdmin.js'
import prisma from '../loaders/prisma.js'
import { backfillTradeMetrics } from '../v2/tradeMetricRollup.js'
import { logAdminAction } from '../services/adminService.js'

const SESSION_RE = /^\d{4}-\d{2}-\d{2}$/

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

  // CadenceDesk: rebuild the per-trade TradeMetricFact rows from TradeFill (idempotent). Admin/operator only.
  // Body: { userId?, fromSession?: 'YYYY-MM-DD' }.
  app.post('/v2/trade-metrics/backfill', { preHandler: [requireAdmin] }, async (request, reply) => {
    const { userId = null, fromSession = null } = request.body ?? {}
    if (userId != null && typeof userId !== 'string') return reply.code(400).send({ error: 'userId must be a string', code: 'BAD_REQUEST' })
    if (fromSession != null && !SESSION_RE.test(String(fromSession))) return reply.code(400).send({ error: 'fromSession must be YYYY-MM-DD', code: 'BAD_REQUEST' })
    const data = await backfillTradeMetrics(prisma, { userId, fromSession, log: request.log })
    await logAdminAction({
      adminId: request.user.id, action: 'ops_v2_trade_metric_backfill', targetType: 'trade_metric_fact', targetId: userId ?? 'all',
      payload: { fromSession, ...data }, ipAddress: request.ip, prismaClient: prisma,
    })
    return reply.send({ data })
  })
}
