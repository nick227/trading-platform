import metricsService from '../services/metricsService.js'
import { authenticate } from '../middleware/authenticate.js'
import prisma from '../loaders/prisma.js'

export default async function metricsRoutes(app, opts) {
  // GET /api/metrics/templates/:templateId
  app.get('/templates/:templateId', async (request, reply) => {
    try {
      const { templateId } = request.params
      
      const metrics = await prisma.templateMetricCurrent.findUnique({
        where: { templateId }
      })

      if (!metrics) {
        return reply.code(404).send({ 
          error: 'Template not found',
          templateId 
        })
      }

      // Show factual metrics, but gate rate/return fields until sufficient data
      if (metrics.dataQuality !== 'sufficient') {
        return reply.send({
          templateId,
          dataQuality: metrics.dataQuality,
          message: getQualityMessage(metrics.dataQuality),
          metrics: {
            annualReturn: null, // Gated - need sufficient data
            winRate: null,      // Gated - need sufficient data
            sharpeRatio: null,  // Gated - need sufficient data
            maxDrawdown: null,  // Gated - need sufficient data
            activeUsers: metrics.activeUsers,
            totalTrades: metrics.totalTrades,      // Factual - show always
            totalPnl: metrics.totalPnl,            // Factual - show always
            last30dReturn: null, // Gated - need sufficient data
            lastUpdated: metrics.lastUpdated
          }
        })
      }

      return reply.send({
        templateId,
        dataQuality: metrics.dataQuality,
        metrics: {
          annualReturn: metrics.annualReturn,
          winRate: metrics.winRate,
          sharpeRatio: null, // not computed: trade-level returns cannot give a Sharpe ratio (P7)
          maxDrawdown: metrics.maxDrawdown,
          activeUsers: metrics.activeUsers,
          totalTrades: metrics.totalTrades,
          last30dReturn: metrics.last30dReturn,
          lastUpdated: metrics.lastUpdated
        }
      })
    } catch (error) {
      console.error('[metrics] Error fetching template metrics:', error)
      return reply.code(500).send({ error: error.message })
    }
  })

  // GET /api/metrics/portfolio/summary
  app.get('/portfolio/summary', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const userId = request.user.id

      let totalTrades = 0
      let totalPnl = 0
      let winningTrades = 0
      let totalAllocated = 0

      if (typeof prisma.tradeMetricFact?.aggregate === 'function') {
        const [agg, wins] = await Promise.all([
          prisma.tradeMetricFact.aggregate({
            where: { userId, eventType: 'fill' },
            _count: { _all: true },
            _sum: { pnl: true, allocatedCapital: true }
          }),
          prisma.tradeMetricFact.count({
            where: { userId, eventType: 'fill', pnl: { gt: 0 } }
          })
        ])
        totalTrades = agg._count?._all ?? 0
        totalPnl = Number(agg._sum?.pnl ?? 0)
        totalAllocated = Number(agg._sum?.allocatedCapital ?? 0)
        winningTrades = wins
      } else {
        const tradeFacts = await prisma.tradeMetricFact.findMany({
          where: { userId, eventType: 'fill' },
          select: { pnl: true, allocatedCapital: true }
        })
        totalTrades = tradeFacts.length
        for (const f of tradeFacts) {
          const pnl = Number(f.pnl || 0)
          totalPnl += pnl
          totalAllocated += Number(f.allocatedCapital || 0)
          if (pnl > 0) winningTrades++
        }
      }

      if (totalTrades === 0) {
        return reply.send({
          portfolioReturn: 0,
          totalPnl: 0,
          winRate: 0,
          sharpeRatio: 0,
          maxDrawdown: 0,
          totalTrades: 0,
          activeBots: 0,
          lastUpdated: new Date()
        })
      }

      const winRate = (winningTrades / totalTrades) * 100
      const portfolioReturn = totalAllocated > 0 ? (totalPnl / totalAllocated) * 100 : 0

      // Get active bots count
      const activeBots = await prisma.bot.count({
        where: {
          userId,
          enabled: true,
          deletedAt: null
        }
      })

      const response = {
        portfolioReturn,
        totalPnl,
        winRate,
        sharpeRatio: null,
        maxDrawdown: null,
        totalTrades,
        activeBots,
        lastUpdated: new Date()
      }
      
      console.log('[metrics] Returning portfolio summary:', response)
      return reply.send(response)
    } catch (error) {
      console.error('[metrics] Error fetching portfolio summary:', error)
      return reply.code(500).send({ error: error.message })
    }
  })

  // GET /api/metrics/portfolio/attribution
  app.get('/portfolio/attribution', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const userId = request.user.id
      const { period = '30d' } = request.query

      // Validate and bound period (e.g. "7d", "30d", "90d", "365d")
      const match = typeof period === 'string' ? /^(\d{1,3})d$/i.exec(period.trim()) : null
      if (!match) {
        return reply.code(400).send({ error: 'Invalid period parameter; expected <days>d (1d-365d)' })
      }
      const days = Math.min(365, Math.max(1, Number.parseInt(match[1], 10)))
      const endDate = new Date()
      const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000)

      const attribution = await calculateAttribution(prisma, userId, { startDate, endDate })
      
      // Format for UI
      const formatted = formatAttributionForUI(attribution)

      return reply.send(formatted)
    } catch (error) {
      console.error('[metrics] Error fetching portfolio attribution:', error)
      return reply.code(500).send({ error: error.message })
    }
  })

  // POST /api/metrics/refresh/:templateId
  app.post('/refresh/:templateId', async (request, reply) => {
    try {
      const { templateId } = request.params
      
      // Mark template as dirty for nightly processing
      await metricsService.markTemplateDirty(templateId)
      
      // Optionally trigger immediate refresh for development
      if (process.env.NODE_ENV === 'development') {
        await metricsService.refreshTemplateCurrent(templateId)
      }

      return reply.send({ 
        message: 'Template marked for refresh',
        templateId 
      })
    } catch (error) {
      console.error('[metrics] Error refreshing template:', error)
      return reply.code(500).send({ error: error.message })
    }
  })

  // POST /api/metrics/nightly (internal endpoint)
  app.post('/nightly', async (request, reply) => {
    try {
      // Only allow internal calls
      const apiKey = request.headers['x-api-key']
      if (apiKey !== process.env.METRICS_API_KEY) {
        return reply.code(401).send({ error: 'Unauthorized' })
      }

      await metricsService.nightlyMetricRecalculation()
      
      return reply.send({ message: 'Nightly recalculation completed' })
    } catch (error) {
      console.error('[metrics] Error in nightly recalculation:', error)
      return reply.code(500).send({ error: error.message })
    }
  })
}

// Helper functions
function getQualityMessage(quality) {
  const messages = {
    insufficient_data: 'Not enough data yet',
    new_template: 'New template - building track record',
    sample_size_low: 'Limited user base',
    insufficient_trades: 'Not enough trades',
    volatile: 'High volatility - use caution',
    sufficient: null
  }
  return messages[quality] || 'Unknown data quality'
}

function calculateSimpleReturn(tradeFacts) {
  if (tradeFacts.length === 0) return 0
  
  const totalPnl = tradeFacts.reduce((sum, f) => sum + Number(f.pnl || 0), 0)
  const totalValue = tradeFacts.reduce((sum, f) => sum + Number(f.allocatedCapital || 0), 0)
  
  return totalValue > 0 ? (totalPnl / totalValue) * 100 : 0
}

async function calculateAttribution(prisma, userId, period) {
  const facts = await prisma.tradeMetricFact.findMany({
    where: {
      userId,
      date: { gte: period.startDate, lte: period.endDate },
      eventType: 'fill' // Only trades, not cash flows
    }
  })
  
  // Group by decision source
  const attribution = facts.reduce((acc, fact) => {
    const key = `${fact.sourceType}:${fact.sourceId || 'null'}`
    acc[key] = acc[key] || {
      sourceType: fact.sourceType,
      sourceId: fact.sourceId,
      pnl: 0,
      trades: 0,
      wins: 0
    }
    
    acc[key].pnl += Number(fact.pnl)
    acc[key].trades += 1
    if (fact.isWin) acc[key].wins += 1
    
    return acc
  }, {})
  
  // Resolve source names and calculate percentages
  const totalPnl = Object.values(attribution).reduce((sum, a) => sum + a.pnl, 0)
  const results = await Promise.all(Object.values(attribution).map(async a => {
    let sourceName = 'Unknown'
    
    // Resolve name at query time, not stored
    if (a.sourceType === 'TEMPLATE' && a.sourceId) {
      const template = await prisma.botTemplate.findUnique({ where: { id: a.sourceId } })
      sourceName = template?.name || 'Unknown Template'
    } else if (a.sourceType === 'MANUAL') {
      sourceName = 'Manual Trades'
    } else if (a.sourceType === 'CUSTOM_RULE' && a.sourceId) {
      sourceName = 'Custom Rules'
    }
    
    return {
      ...a,
      sourceName,
      contribution: totalPnl !== 0 ? (a.pnl / totalPnl) * 100 : 0,
      winRate: a.trades > 0 ? (a.wins / a.trades) * 100 : 0
    }
  }))
  
  return results
}

function formatAttributionForUI(attribution, totalReturn = 0) {
  const knownSources = attribution.filter(a => a.sourceType !== 'UNKNOWN')
  const unknownPnl = attribution.find(a => a.sourceType === 'UNKNOWN')?.pnl || 0
  
  // Attribution donut only shows known sources
  const attributionData = knownSources.map(a => ({
    name: a.sourceName,
    value: a.contribution,
    pnl: a.pnl,
    trades: a.trades,
    winRate: a.winRate
  }))
  
  // Sort by contribution
  attributionData.sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl))
  
  return {
    attribution: attributionData,
    totalReturn,
    hasUnknownData: unknownPnl !== 0,
    unknownPnl,
    message: unknownPnl !== 0 ? 'Unclassified trades excluded from attribution breakdown' : null
  }
}
