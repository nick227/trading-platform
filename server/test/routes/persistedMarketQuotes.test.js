import { it, expect, vi } from 'vitest'
import Fastify from 'fastify'
vi.mock('../../src/loaders/prisma.js', () => ({ default: { liveQuote: { findUnique: vi.fn(), findMany: vi.fn() } } }))
vi.mock('../../src/services/alphaEngineService.js', () => ({ default: { getQuote: vi.fn() } }))
vi.mock('../../src/services/assetMetadataService.js', () => ({ getAssetMetadata: vi.fn() }))
import prisma from '../../src/loaders/prisma.js'
import engine from '../../src/services/alphaEngineService.js'
import routes from '../../src/routes/market.js'
it('serves repeated stale and missing requests without provider calls or subscription writes', async () => {
  const app = Fastify(); await app.register(routes)
  const row = { ticker: 'AAPL', last: 100, observedAt: new Date(Date.now() - 86400000), source: 'alpaca' }
  prisma.liveQuote.findUnique.mockResolvedValue(row)
  prisma.liveQuote.findMany.mockResolvedValue([row])
  try {
    for (let i = 0; i < 20; i++) {
      const res = await app.inject('/quote/AAPL')
      expect(res.json()).toMatchObject({ price: 100, freshness: 'stale' })
    }
    const batch = await app.inject('/quotes?tickers=AAPL,MISSING')
    expect(batch.json().quotes[1].freshness).toBe('missing')
    expect(engine.getQuote).not.toHaveBeenCalled()
    expect(prisma.liveQuote.findMany).toHaveBeenCalledTimes(1)
    expect((await app.inject({ method: 'POST', url: '/subscribe', payload: { tickers: ['AAPL'] } })).statusCode).toBe(200)
  } finally { await app.close() }
})

it('requires account authentication before watchlist reads or changes', async () => {
  const app = Fastify(); await app.register(routes)
  try {
    expect((await app.inject('/watchlist')).statusCode).toBe(401)
    expect((await app.inject({ method: 'PUT', url: '/watchlist', payload: { symbols: ['AAPL'] } })).statusCode).toBe(401)
  } finally { await app.close() }
})
