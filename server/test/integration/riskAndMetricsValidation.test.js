/**
 * Integration tests for risk ownership validation, non-mutating service state,
 * and metrics attribution parameter validation.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

const h = vi.hoisted(() => ({
  db: null,
  positions: [
    { ticker: 'AAPL', pct: 0.1, value: 1000 },
    { ticker: 'MSFT', pct: 0.5, value: 5000 },
    { ticker: 'NVDA', pct: 0.3, value: 3000 },
    { ticker: 'GOOG', pct: 0.1, value: 1000 }
  ]
}))

vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))

vi.mock('../../../worker/src/risk/services/PortfolioExposureService.js', () => {
  const impl = {
    async calculatePortfolioExposure() {
      return {
        score: 80,
        label: 'good',
        details: { positions: h.positions }
      }
    }
  }
  return { PortfolioExposureService: class { calculatePortfolioExposure = impl.calculatePortfolioExposure }, portfolioExposureService: impl }
})

vi.mock('../../../worker/src/risk/services/OperationalRiskService.js', () => {
  const impl = {
    async calculateOperationalRisk() {
      return { score: 85, label: 'good', breakdown: { brokerHealth: { status: 'healthy' } } }
    }
  }
  return { OperationalRiskService: class { calculateOperationalRisk = impl.calculateOperationalRisk }, operationalRiskService: impl }
})

vi.mock('../../../worker/src/risk/services/DrawdownStressService.js', () => {
  const impl = {
    async calculateDrawdownStress() {
      return { score: 90, label: 'good', details: { drawdown: 0.01, losingStreak: 0 } }
    }
  }
  return { DrawdownStressService: class { calculateDrawdownStress = impl.calculateDrawdownStress }, drawdownStressService: impl }
})

const { default: createApp } = await import('../../src/loaders/fastify.js')
const { default: registerRoutes } = await import('../../src/loaders/routes.js')

let app
let tokenA
let tokenB

beforeAll(async () => {
  h.db = createMemoryPrisma()
  app = await createApp()
  await registerRoutes(app)
  await app.ready()

  tokenA = app.jwt.sign({ sub: 'usr_a', sid: 'fixture:' + 'usr_a' })
  tokenB = app.jwt.sign({ sub: 'usr_b', sid: 'fixture:' + 'usr_b' })
})

afterAll(async () => {
  await app.close()
})

beforeEach(async () => {
  h.db.reset()
  await h.db.user.create({
    data: { id: 'usr_a', email: 'a@test.com', role: 'user', status: 'active', subscription: { status: 'ACTIVE' } }
  })
  await h.db.user.create({
    data: { id: 'usr_b', email: 'b@test.com', role: 'user', status: 'active', subscription: { status: 'ACTIVE' } }
  })
  await h.db.portfolio.create({
    data: {
      id: 'port_a',
      userId: 'usr_a',
      name: 'Alice Portfolio',
      type: 'paper',
      environment: 'paper',
      status: 'active',
      initialCapital: 10000,
      cashBalance: 10000
    }
  })
})

describe('Risk ownership, parameter validation & immutability', () => {
  it('rejects POST /api/risk/size when portfolioId belongs to another user', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/risk/size',
      headers: { authorization: `Bearer ${tokenB}` },
      payload: { portfolioId: 'port_a', ticker: 'AAPL', maxQuantity: 10 }
    })
    expect([403, 404]).toContain(res.statusCode)
  })

  it('returns 503 MARKET_PRICE_UNAVAILABLE when POST /api/risk/size has no live quote or explicit price', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/risk/size',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { portfolioId: 'port_a', ticker: 'AAPL', maxQuantity: 10 }
    })
    expect(res.statusCode).toBe(503)
    expect(res.json().error.code).toBe('MARKET_PRICE_UNAVAILABLE')
  })

  it('does not mutate service-owned positions array in GET /api/risk/dashboard', async () => {
    const beforeOrder = h.positions.map((p) => p.ticker)
    const res = await app.inject({
      method: 'GET',
      url: '/api/risk/dashboard?portfolioId=port_a',
      headers: { authorization: `Bearer ${tokenA}` }
    })
    expect(res.statusCode).toBe(200)
    expect(h.positions.map((p) => p.ticker)).toEqual(beforeOrder)
    expect(res.json().data.scores.exposure.topRisks.map((r) => r.ticker)).toEqual(['MSFT', 'NVDA', 'AAPL'])
  })

  it('returns 400 on invalid period in GET /api/metrics/portfolio/attribution', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/metrics/portfolio/attribution?period=invalid',
      headers: { authorization: `Bearer ${tokenA}` }
    })
    expect(res.statusCode).toBe(400)
  })
})
