// Orders Bootstrap Endpoint (Fastify)
// Aggregates all ticker data needed for Orders.jsx in a single request.

import alphaEngineService from '../services/alphaEngineService.js'
import { calculateFifoAccounting } from '../services/botAccountingService.js'
import { authenticate } from '../middleware/authenticate.js'
import { getManualPaperContext } from '../services/manualPaperContext.js'
import prisma from '../loaders/prisma.js'
import { ensureDefaultPaperPortfolio } from '../services/defaultPaperPortfolioService.js'

// Cache with TTL policies (in-memory). Capped at MAX_CACHE_ENTRIES to prevent
// unbounded growth across many tickers and user IDs.
const cache = new Map()
const MAX_CACHE_ENTRIES = 500
const TTL_MS = {
  bootstrap:       2 * 60 * 1000,           // 2 minutes
  tickers:         24 * 60 * 60 * 1000,     // 1 day
  company:         7 * 24 * 60 * 60 * 1000, // 7 days
  stats:           5 * 60 * 1000,           // 5 minutes
  quote:           30 * 1000,               // 30 seconds
  history:         60 * 60 * 1000,          // 1 hour
  explainability:  10 * 60 * 1000,          // 10 minutes
  ownership:       2 * 60 * 1000            // 2 minutes (user data changes frequently)
}

function getCacheKey(type, ticker, params = '') {
  return `${type}:${ticker}:${params}`
}

function getCachedData(type, ticker, params = '') {
  const key = getCacheKey(type, ticker, params)
  const cached = cache.get(key)
  if (!cached) return null
  const ttl = TTL_MS[type]
  if (!ttl) return null
  if (Date.now() - cached.timestamp < ttl) return cached.data
  return null
}

function setCachedData(type, ticker, data, params = '') {
  const key = getCacheKey(type, ticker, params)
  if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) {
    // Evict the oldest 20% of entries (Map preserves insertion order)
    const evictCount = Math.ceil(MAX_CACHE_ENTRIES * 0.2)
    const iter = cache.keys()
    for (let i = 0; i < evictCount; i++) cache.delete(iter.next().value)
  }
  cache.set(key, { data, timestamp: Date.now() })
}

async function getUserOwnershipData(ticker, userId, portfolioId) {
  // Full fill history is required for correct FIFO ownership; never truncate to recent orders.
  const executions = { data: await prisma.execution.findMany({
    where: { ticker, userId, portfolioId, filledQuantity: { gt: 0 } },
    orderBy: [{ filledAt: 'asc' }, { id: 'asc' }]
  }) }

  if (!executions.data || executions.data.length === 0) {
    return {
      currentShares: 0,
      avgCost: 0,
      realizedPnL: 0,
      lastTrade: null,
      lifetimeTradeCount: 0,
      totalBuys: 0,
      totalSells: 0,
      tradeHistory: []
    }
  }

  const tickerExecutions = executions.data
  const upperTicker = String(ticker ?? '').toUpperCase()
  const accounting = calculateFifoAccounting(tickerExecutions)
  const openPos = accounting.openPositions?.[upperTicker] ?? null

  let totalBuys = 0
  let totalSells = 0
  for (const exec of tickerExecutions) {
    if (exec.direction === 'buy') totalBuys += 1
    else if (exec.direction === 'sell') totalSells += 1
  }

  const currentShares = openPos?.quantity ?? 0
  const avgCost = openPos?.avgPrice ?? 0
  const realizedPnL = accounting.performance?.realizedPnl ?? 0
  // ISO strings are lexicographically sortable — no Date allocation needed
  const lastTrade = tickerExecutions.reduce((latest, exec) =>
    (!latest || exec.createdAt > latest.createdAt) ? exec : latest, null)

  return {
    currentShares,
    avgCost,
    realizedPnL,
    lastTrade,
    lifetimeTradeCount: tickerExecutions.length,
    totalBuys,
    totalSells,
    tradeHistory: tickerExecutions.slice(-10).map(exec => ({
      id: exec.id,
      direction: exec.direction,
      quantity: exec.quantity,
      price: exec.price,
      timestamp: exec.createdAt,
      status: exec.status
    }))
  }
}

export default async function ordersRoutes(app) {
  app.addHook('preHandler', authenticate)
  app.get('/context', async (request, reply) => {
    const ticker = String(request.query?.ticker ?? '').trim().toUpperCase()
    if (!/^[A-Z][A-Z0-9.-]{0,19}$/.test(ticker)) return reply.code(400).send({ error: 'A valid ticker is required' })
    reply.header('Cache-Control', 'private, no-store')
    try {
      return { data: await getManualPaperContext(request.user.id, { ticker, portfolioId: request.query?.portfolioId }) }
    } catch (error) {
      if (error.statusCode) return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } })
      throw error
    }
  })

  // GET /api/orders/bootstrap
  app.get('/bootstrap', async (request, reply) => {
    try {
      const { ticker: rawTicker, range = '1Y', interval = '1D', portfolioId } = request.query ?? {}
      const ticker = String(rawTicker ?? '').trim().toUpperCase()
      if (!ticker) {
        return reply.code(400).send({ error: 'Ticker parameter is required' })
      }

      const userId = request.user.id
      const portfolio = portfolioId
        ? await prisma.portfolio.findFirst({ where: { id: portfolioId, userId } })
        : await ensureDefaultPaperPortfolio(userId)
      if (!portfolio) return reply.code(404).send({ error: 'Portfolio not found' })
      reply.header('Cache-Control', 'private, no-store')
      const paramsKey = `${range}:${interval}`
      const requestId = Date.now() + Math.random()

      const [
        quote,
        stats,
        company,
        history,
        userOwnership
      ] = await Promise.allSettled([
        (async () => {
          const cached = getCachedData('quote', ticker)
          if (cached) return cached
          const data = await alphaEngineService.getQuote(ticker)
          setCachedData('quote', ticker, data)
          return data
        })(),
        (async () => {
          const cached = getCachedData('stats', ticker)
          if (cached) return cached
          const data = await alphaEngineService.getStats(ticker)
          setCachedData('stats', ticker, data)
          return data
        })(),
        (async () => {
          const cached = getCachedData('company', ticker)
          if (cached) return cached
          const data = await alphaEngineService.getCompany(ticker)
          setCachedData('company', ticker, data)
          return data
        })(),
        (async () => {
          const cached = getCachedData('history', ticker, paramsKey)
          if (cached) return cached
          const data = await alphaEngineService.getHistory(ticker, range, interval)
          setCachedData('history', ticker, data, paramsKey)
          return data
        })(),
        (async () => {
          return getUserOwnershipData(ticker, userId, portfolio.id)
        })()
      ])

      const bootstrapData = {
        ticker,
        portfolioId: portfolio.id,
        quote: quote.status === 'fulfilled' ? quote.value : null,
        stats: stats.status === 'fulfilled' ? stats.value : null,
        company: company.status === 'fulfilled' ? company.value : null,
        history: history.status === 'fulfilled' ? history.value : null,
        userOwnership: userOwnership.status === 'fulfilled' ? userOwnership.value : null,
        requestId,
        timestamp: new Date().toISOString(),
        dataCoverage: {
          quote: quote.status === 'fulfilled',
          stats: stats.status === 'fulfilled',
          company: company.status === 'fulfilled',
          history: history.status === 'fulfilled',
          userOwnership: userOwnership.status === 'fulfilled'
        }
      }

      return reply.send(bootstrapData)
    } catch (error) {
      if (error?.code === 'BROKER_NOT_CONFIGURED' || error?.code === 'BROKER_CREDENTIALS_INVALID') {
        return reply.code(403).send({ error: error.message })
      }
      request.log?.error?.(error)
      return reply.code(500).send({
        error: 'Failed to fetch bootstrap data',
        message: error.message
      })
    }
  })

  // GET /api/orders/tickers
  app.get('/tickers', async (request, reply) => {
    try {
      const { search = '' } = request.query ?? {}
      const cached = getCachedData('tickers', 'all', search)
      if (cached) return reply.send(cached)

      const tickers = await alphaEngineService.getTickers(search)
      setCachedData('tickers', 'all', tickers, search)
      return reply.send(tickers)
    } catch (error) {
      request.log?.error?.(error)
      return reply.code(500).send({
        error: 'Failed to fetch tickers',
        message: error.message
      })
    }
  })

  // DELETE /api/orders/cache (dev utility)
  app.delete('/cache', async (request, reply) => {
    cache.clear()
    return reply.send({ message: 'Cache cleared' })
  })

  // GET /api/orders/cache/stats (dev utility)
  app.get('/cache/stats', async (request, reply) => {
    const stats = {}
    for (const key of cache.keys()) {
      const [type] = key.split(':')
      stats[type] = (stats[type] || 0) + 1
    }
    return reply.send({
      totalEntries: cache.size,
      byType: stats,
      ttlMs: TTL_MS
    })
  })
}

