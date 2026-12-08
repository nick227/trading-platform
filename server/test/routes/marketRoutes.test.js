import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import Fastify from 'fastify'

vi.mock('../../src/clients/engine.js', () => ({
  engineClient: {
    checkHealth: vi.fn(),
    getTickers: vi.fn(),
    getQuote: vi.fn(),
    getHistory: vi.fn(),
    getStats: vi.fn(),
    getCompany: vi.fn(),
    getRegime: vi.fn(),
    getTickerExplainability: vi.fn(),
    getTickerPerformance: vi.fn(),
    getAdmissionChanges: vi.fn(),
    getDashboardData: vi.fn(),
    getActiveSignals: vi.fn()
  }
}))

vi.mock('../../src/loaders/prisma.js', () => ({
  default: {
    bot: { findMany: vi.fn() },
    execution: { findMany: vi.fn() },
    liveQuote: { findMany: vi.fn(), findUnique: vi.fn() },
    performanceStats: { findFirst: vi.fn() },
    portfolioSummary: { findFirst: vi.fn() }
  }
}))

import { engineClient } from '../../src/clients/engine.js'
import prisma from '../../src/loaders/prisma.js'
import marketRoutes from '../../src/routes/marketRoutes.js'

let app

describe('marketRoutes', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    app = Fastify()
    await app.register(marketRoutes)
    await app.ready()
  })

  afterEach(async () => {
    await app.close()
  })

  describe('GET /health', () => {
    it('returns health check data', async () => {
      engineClient.checkHealth.mockResolvedValue({ status: 'ok' })

      const response = await request(app.server)
        .get('/health')
        .expect(200)

      expect(response.body).toEqual({ success: true, data: { status: 'ok' } })
    })

    it('returns 500 on error', async () => {
      engineClient.checkHealth.mockRejectedValue(new Error('Service unavailable'))

      const response = await request(app.server)
        .get('/health')
        .expect(500)

      expect(response.body).toEqual({ success: false, error: 'Service unavailable' })
    })
  })

  describe('GET /api/tickers', () => {
    it('returns tickers list', async () => {
      engineClient.getTickers.mockResolvedValue([{ symbol: 'AAPL', name: 'Apple' }])

      const response = await request(app.server)
        .get('/api/tickers?q=AAPL')
        .expect(200)

      expect(response.body).toEqual({ success: true, data: [{ symbol: 'AAPL', name: 'Apple' }] })
      expect(engineClient.getTickers).toHaveBeenCalledWith('AAPL')
    })
  })

  describe('GET /api/quote/:symbol', () => {
    it('returns quote data with valid shape', async () => {
      const quote = { ticker: 'AAPL', last: 150.25, changePct: 1.5, observedAt: new Date(Date.now() - 86400000) }
      prisma.liveQuote.findUnique.mockResolvedValue(quote)

      const response = await request(app.server)
        .get('/api/quote/AAPL')
        .expect(200)

      expect(response.body.success).toBe(true)
      expect(response.body.data).toMatchObject({ symbol: 'AAPL', price: 150.25, change: 1.5, freshness: 'stale' })
      expect(engineClient.getQuote).not.toHaveBeenCalled()
      expect(typeof response.body.data.price).toBe('number')
      expect(response.body.data.price).not.toBeNaN()
    })

    it('reports missing data without a provider call', async () => {
      prisma.liveQuote.findUnique.mockResolvedValue(null)

      const response = await request(app.server)
        .get('/api/quote/VIX')
        .expect(404)

      expect(response.body).toEqual({ success: false, error: 'Quote not found' })
    })
  })

  describe('GET /api/history/:symbol', () => {
    it('returns history data', async () => {
      const history = [{ date: '2024-01-01', close: 150 }]
      engineClient.getHistory.mockResolvedValue(history)

      const response = await request(app.server)
        .get('/api/history/AAPL?range=1Y&interval=1D')
        .expect(200)

      expect(response.body).toEqual({ success: true, data: history })
      expect(engineClient.getHistory).toHaveBeenCalledWith('AAPL', '1Y', '1D')
    })
  })

  describe('GET /api/stats/:symbol', () => {
    it('returns stats data', async () => {
      const stats = { symbol: 'AAPL', marketCap: 2500000000000 }
      engineClient.getStats.mockResolvedValue(stats)

      const response = await request(app.server)
        .get('/api/stats/AAPL')
        .expect(200)

      expect(response.body).toEqual({ success: true, data: stats })
    })
  })

  describe('GET /api/company/:symbol', () => {
    it('returns company data', async () => {
      const company = { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology' }
      engineClient.getCompany.mockResolvedValue(company)

      const response = await request(app.server)
        .get('/api/company/AAPL')
        .expect(200)

      expect(response.body).toEqual({ success: true, data: company })
    })
  })

  describe('GET /api/regime/:symbol', () => {
    it('returns regime data', async () => {
      const regime = { symbol: 'AAPL', regime: 'bullish' }
      engineClient.getRegime.mockResolvedValue(regime)

      const response = await request(app.server)
        .get('/api/regime/AAPL')
        .expect(200)

      expect(response.body).toEqual({ success: true, data: regime })
    })
  })

  describe('GET /ticker/:symbol/explainability', () => {
    it('returns explainability data', async () => {
      const explainability = { symbol: 'AAPL', factors: [{ name: 'momentum', weight: 0.5 }] }
      engineClient.getTickerExplainability.mockResolvedValue(explainability)

      const response = await request(app.server)
        .get('/ticker/AAPL/explainability')
        .expect(200)

      expect(response.body).toEqual({ success: true, data: explainability })
    })
  })

})
