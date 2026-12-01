import { normalizeSecurity } from '../services/activeSecurityUniverse.js'
import { authenticate } from '../middleware/authenticate.js'
// Market Data Routes - Live quotes from worker cache
// Bridges worker's real-time price cache to Orders.jsx

import prisma from '../loaders/prisma.js'
import alphaEngineService from '../services/alphaEngineService.js'
import { getAssetMetadata } from '../services/assetMetadataService.js'

import { presentQuote } from '../services/quotePresentation.js'

export default async function marketRoutes(app) {
  app.get('/watchlist', { preHandler: [authenticate] }, async request => ({
    symbols: (await prisma.securityWatchlist.findMany({ where: { userId: request.user.id }, orderBy: { ticker: 'asc' } })).map(r => r.ticker)
  }))
  app.put('/watchlist', { preHandler: [authenticate] }, async (request, reply) => {
    if (request.body?.accountId && request.body.accountId !== request.user.id) return reply.code(409).send({ error: 'Watchlist account changed; reload before saving' })
    const raw = request.body?.symbols
    if (!Array.isArray(raw) || raw.length > 200 || raw.some(s => !normalizeSecurity(s))) return reply.code(400).send({ error: 'Expected at most 200 valid symbols' })
    const symbols = [...new Set(raw.map(normalizeSecurity))]
    await prisma.$transaction(async tx => {
      await tx.securityWatchlist.deleteMany({ where: { userId: request.user.id } })
      if (symbols.length) await tx.securityWatchlist.createMany({ data: symbols.map(ticker => ({ ticker, userId: request.user.id })) })
    })
    return { symbols }
  })
  // GET /api/market/assets/:symbol — company name, exchange, tradability (Alpaca, on demand).
  app.get('/assets/:symbol', async (request, reply) => {
    const data = await getAssetMetadata(request.params.symbol)
    if (data.status === 'unsupported') return reply.code(404).send({ success: false, data })
    return reply.send({ success: true, data })
  })

  // GET /api/market/quote/:ticker
  app.get('/quote/:ticker', async (request, reply) => {
    try {
      const { ticker } = request.params

      // Try live_quotes table first (worker cache)
      const liveQuote = await prisma.liveQuote.findUnique({
        where: { ticker: normalizeSecurity(ticker) ?? '' }
      })

      if (liveQuote) return reply.send(presentQuote(liveQuote))

      return reply.code(404).send({ error: 'Quote not found' })
    } catch (error) {
      request.log?.error?.(error)
      return reply.code(500).send({ error: 'Failed to fetch quote' })
    }
  })

  // GET /api/market/quotes?tickers=SPY,QQQ,IWM
  app.get('/quotes', async (request, reply) => {
    try {
      const { tickers } = request.query
      if (!tickers) {
        return reply.code(400).send({ error: 'Tickers query parameter required' })
      }

      const tickerList = [...new Set(String(tickers).split(',').map(normalizeSecurity).filter(Boolean))]
      if (tickerList.length === 0) {
        return reply.code(400).send({ error: 'At least one ticker required' })
      }

      if (tickerList.length > 50) {
        return reply.code(400).send({ error: 'Maximum 50 tickers per batch request' })
      }

      // Batch fetch from live_quotes table
      const liveQuotes = await prisma.liveQuote.findMany({
        where: {
          ticker: { in: tickerList }
        }
      })

      const liveQuoteMap = new Map(
        liveQuotes.map(q => [q.ticker, q])
      )

      const results = tickerList.map(ticker => liveQuoteMap.has(ticker)
        ? presentQuote(liveQuoteMap.get(ticker))
        : { symbol: ticker, price: null, freshness: 'missing', source: 'none', error: 'Quote not found' })

      return reply.send({
        quotes: results,
        count: results.length,
        timestamp: new Date().toISOString()
      })
    } catch (error) {
      request.log?.error?.(error)
      return reply.code(500).send({ error: 'Failed to fetch batch quotes' })
    }
  })

  // GET /api/market/bootstrap/:ticker
  app.get('/bootstrap/:ticker', async (request, reply) => {
    try {
      const { ticker } = request.params
      const { range = '1Y', interval = '1D' } = request.query
      
      // Get live quote from worker cache
      const liveQuote = await prisma.liveQuote.findUnique({
        where: { ticker: normalizeSecurity(ticker) ?? '' }
      })
      
      const [stats, company, history, recommendation] = await Promise.allSettled([
        alphaEngineService.getStats(ticker),
        alphaEngineService.getCompany(ticker),
        alphaEngineService.getHistory(ticker, range, interval),
        alphaEngineService.getTickerRecommendation(ticker).catch(() => null)
      ])

      const bootstrapData = {
        ticker,
        quote: liveQuote ? presentQuote(liveQuote) : null,
        stats: stats.status === 'fulfilled' ? stats.value : null,
        company: company.status === 'fulfilled' ? company.value : null,
        history: history.status === 'fulfilled' ? history.value : null,
        alpha: null,
        recommendation: recommendation.status === 'fulfilled' ? recommendation.value : null,
        timestamp: new Date().toISOString(),
        dataCoverage: {
          quote: !!liveQuote,
          stats: stats.status === 'fulfilled',
          company: company.status === 'fulfilled',
          history: history.status === 'fulfilled',
          alpha: false
        }
      }
      
      return reply.send(bootstrapData)
    } catch (error) {
      request.log?.error?.(error)
      return reply.code(500).send({ error: 'Failed to fetch bootstrap data' })
    }
  })

  // POST /api/market/subscribe (demand-driven warmup)
  app.post('/subscribe', async (request, reply) => {
    try {
      const { tickers } = request.body
      if (!Array.isArray(tickers) || tickers.length === 0) {
        return reply.code(400).send({ error: 'Tickers array required' })
      }
      
      // Browsing does not grow the active universe. Kept for old clients.
      return reply.send({ message: 'Quotes are maintained by the background universe', tickers: tickers.map(t => String(t).toUpperCase()) })
    } catch (error) {
      request.log?.error?.(error)
      return reply.code(500).send({ error: 'Failed to subscribe' })
    }
  })
}
