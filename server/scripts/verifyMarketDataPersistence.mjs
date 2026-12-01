import assert from 'node:assert/strict'
import { createQuoteSync } from '../../worker/src/market/quoteSync.js'
import { runMarketDataJob } from '../src/jobs/marketDataJob.js'
const url = process.env.MARKET_DATA_TEST_DATABASE_URL
if (!url || !/^mysql:\/\/[^/]*\/(market_test|market_data_test)(\?|$)/.test(url)) {
  throw new Error('Set MARKET_DATA_TEST_DATABASE_URL to an isolated market_test or market_data_test database; this check clears its quote/coverage/job tables')
}
const { PrismaClient } = await import(process.env.MARKET_DATA_TEST_CLIENT || '@prisma/client')
const db = new PrismaClient({ datasources: { db: { url } } })
try {
  await db.marketDataJob.deleteMany()
  await db.marketDataCoverage.deleteMany()
  await db.liveQuote.deleteMany()
  const observedAt = Date.now() - 86400000
  const quotes = new Map([['AAPL', { last: 123, observedAt, receivedAt: Date.now(), source: 'alpaca', feed: 'iex' }]])
  const cache = { tickers: () => [...quotes.keys()], get: t => quotes.get(t) }
  await Promise.all([createQuoteSync({ db, cache }).tick(), createQuoteSync({ db, cache }).tick()])
  const before = await db.liveQuote.findUnique({ where: { ticker: 'AAPL' } })
  assert.equal(+before.observedAt, observedAt)
  quotes.set('AAPL', { ...quotes.get('AAPL'), observedAt: observedAt - 1000, last: 1 })
  await createQuoteSync({ db, cache }).tick()
  assert.equal((await db.liveQuote.findUnique({ where: { ticker: 'AAPL' } })).last, 123)
  const engine = {
    getMarketDataCore: async () => ({ symbols: ['AAPL', 'MSFT'] }),
    syncMarketDataCoverage: async () => ({}),
    getMarketDataObservations: async symbols => ({ observations: symbols.map(symbol => ({ symbol, price: 100, observedAt: new Date(observedAt - 2000).toISOString(), historyBars: 50 })) }),
  }
  const results = await Promise.all([runMarketDataJob({ db, engine }), runMarketDataJob({ db, engine })])
  assert.equal(results.filter(r => r.skipped).length, 1)
  assert.equal(await db.marketDataCoverage.count(), 2)
  assert.equal(await db.liveQuote.count(), 2)
  assert.equal((await db.liveQuote.findUnique({ where: { ticker: 'AAPL' } })).last, 123)
  await db.$disconnect()
  await db.$connect()
  assert.equal((await db.liveQuote.findUnique({ where: { ticker: 'AAPL' } })).last, 123)
  console.log('PASS: real database concurrent writers, scheduler lease, restart persistence, old-event rejection, coverage and cached rows')
} finally { await db.$disconnect() }
