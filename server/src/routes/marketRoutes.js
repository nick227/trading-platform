import { presentQuote } from '../services/quotePresentation.js'
import { normalizeSecurity } from '../services/activeSecurityUniverse.js'
import { engineClient } from '../clients/engine.js'
import { route } from './helpers/routeWrapper.js'
import prisma from '../loaders/prisma.js'

export default async function marketRoutes(fastify, opts) {
  fastify.get('/health', route(async (request, reply) => {
    const health = await engineClient.checkHealth()
    return { success: true, data: health }
  }))

  // Handlers registered under both standard paths and /api/* aliases
  const handleTickers = route(async (request, reply) => {
    const { q = '' } = request.query
    const data = await engineClient.getTickers(q)
    return { success: true, data }
  })
  fastify.get('/tickers', handleTickers)
  fastify.get('/api/tickers', handleTickers)

  const handleQuote = route(async (request, reply) => {
    const { symbol } = request.params
    const row = await prisma.liveQuote.findUnique({ where: { ticker: normalizeSecurity(symbol) ?? '' } })
    if (!row) return reply.code(404).send({ success: false, error: 'Quote not found' })
    return { success: true, data: presentQuote(row) }
  })
  fastify.get('/quote/:symbol', handleQuote)
  fastify.get('/api/quote/:symbol', handleQuote)

  const handleQuotes = route(async (request, reply) => {
    const { symbols } = request.query
    if (!symbols) {
      return reply.code(400).send({ error: 'Symbols query parameter required' })
    }

    const symbolList = String(symbols).split(',').map(s => s.trim().toUpperCase()).filter(Boolean)
    if (symbolList.length === 0) {
      return reply.code(400).send({ error: 'At least one symbol required' })
    }

    if (symbolList.length > 50) {
      return reply.code(400).send({ error: 'Maximum 50 symbols per batch request' })
    }

    const normalized = [...new Set(symbolList.map(normalizeSecurity).filter(Boolean))]
    const quotes = await prisma.liveQuote.findMany({ where: { ticker: { in: normalized } } })
    const bySymbol = new Map(quotes.map(q => [q.ticker, q]))
    const results = normalized.map(symbol => bySymbol.has(symbol) ? presentQuote(bySymbol.get(symbol))
      : { symbol, price: null, freshness: 'missing', error: 'Quote not found' })

    return { success: true, data: results, count: results.length }
  })
  fastify.get('/quotes', handleQuotes)
  fastify.get('/api/quotes', handleQuotes)

  const handleHistory = route(async (request, reply) => {
    const { symbol } = request.params
    const { range = '1Y', interval = '1D' } = request.query
    const data = await engineClient.getHistory(symbol, range, interval)
    return { success: true, data }
  })
  fastify.get('/history/:symbol', handleHistory)
  fastify.get('/api/history/:symbol', handleHistory)

  const handleStats = route(async (request, reply) => {
    const { symbol } = request.params
    const data = await engineClient.getStats(symbol)
    return { success: true, data }
  })
  fastify.get('/stats/:symbol', handleStats)
  fastify.get('/api/stats/:symbol', handleStats)

  const handleCompany = route(async (request, reply) => {
    const { symbol } = request.params
    const data = await engineClient.getCompany(symbol)
    return { success: true, data }
  })
  fastify.get('/company/:symbol', handleCompany)
  fastify.get('/api/company/:symbol', handleCompany)

  const handleRegime = route(async (request, reply) => {
    const { symbol } = request.params
    const data = await engineClient.getRegime(symbol)
    return { success: true, data }
  })
  fastify.get('/regime/:symbol', handleRegime)
  fastify.get('/api/regime/:symbol', handleRegime)

  fastify.get('/ticker/:symbol/explainability', route(async (request, reply) => {
    const { symbol } = request.params
    const data = await engineClient.getTickerExplainability(symbol)
    return { success: true, data }
  }))

  fastify.get('/ticker/:symbol/dashboard', route(async (request, reply) => {
    const { symbol } = request.params
    const { range = '1Y', interval = '1D' } = request.query
    const [data, row] = await Promise.all([engineClient.getBootstrapData(symbol, range, interval), prisma.liveQuote.findUnique({ where: { ticker: normalizeSecurity(symbol) ?? '' } })])
    return { success: true, data: { ...data, quote: row ? presentQuote(row) : null } }
  }))

}
