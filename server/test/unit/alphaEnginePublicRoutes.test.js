import { describe, it, expect, vi } from 'vitest'
import fastify from 'fastify'

vi.mock('../../src/middleware/authenticate.js', () => ({
  authenticate: async (request, reply) => {
    if (request.headers['x-test-user']) request.user = { id: request.headers['x-test-user'] }
    else return reply.code(401).send({ error: 'unauthorized' })
  },
}))

const { default: routes, cache } = await import('../../src/routes/alphaEnginePublic.js')

const SUMMARY = {
  lifecycle: { market_session: '2026-12-01' },
  price_range_forecasts: {
    historical_simulation: [{ horizon_sessions: 5, coverage80: 0.792, coverage80_ci95: [0.70, 0.81], test_dates: 51, forecasts: 6295, status: 'calibrated' }],
    forward: [],
  },
}
const CTX = (t) => ({ contract: 'alpha-engine-market-research/v1.2', symbol: t, status: 'available', priceRange: { close: 100, horizons: { 5: {} } } })

function build({ positions = [], missing = [] } = {}) {
  const engine = {
    getResearchConsole: vi.fn(async () => SUMMARY),
    getMarketResearchContext: vi.fn(async (t, s) => {
      expect(s).toBe('2026-12-01')
      if (missing.includes(t)) { const e = new Error('nf'); e.statusCode = 404; throw e }
      return CTX(t)
    }),
    getPortfolioRisk: vi.fn(async (p) => ({ contract: 'alpha-engine-portfolio-risk/v1', positions: p,
      details: { positions: p.map((x) => ({ ticker: x.ticker, unusualMove: { flag: x.ticker === 'NVDA', return1d: 0.05, band80: [-0.02, 0.02] } })) } })),
    getResearchTask: vi.fn(async () => ({ status_file: { evaluated: { evaluated: 0, pending: 1112 } } })),
  }
  const app = fastify()
  app.register(routes, { engine, valuePortfolio: async () => ({ positions }), cache: cache() })
  return { app, engine }
}

describe('/api/alpha-engine/public', () => {
  it('stock: research-context for the engine session; 404 without data; 400 for bad tickers', async () => {
    const { app } = build({ missing: ['ZZZZ'] })
    const ok = await app.inject({ url: '/stock/aapl' })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().data.symbol).toBe('AAPL')
    expect(ok.json().data.unusualMove).toMatchObject({ flag: false, band80: [-0.02, 0.02] })
    expect((await app.inject({ url: '/stock/ZZZZ' })).statusCode).toBe(404)
    expect((await app.inject({ url: '/stock/a%20b' })).statusCode).toBe(400)
  })

  it('stock: 503 when the engine is unreachable', async () => {
    const { app, engine } = build()
    engine.getResearchConsole.mockRejectedValueOnce(Object.assign(new Error('down'), { statusCode: 502 }))
    expect((await app.inject({ url: '/stock/AAPL' })).statusCode).toBe(503)
  })

  it('accuracy: backtest and live coverage only', async () => {
    const { app } = build()
    const r = (await app.inject({ url: '/accuracy' })).json().data
    expect(r).toMatchObject({ session: '2026-12-01', target: 0.8, live: [] })
    expect(r.backtest[0]).toMatchObject({ horizonSessions: 5, coverage80: 0.792, testDates: 51, forecasts: 6295 })
    expect(r.liveScoring).toEqual({ scored: 0, waiting: 1112 })
  })

  it('my-stocks: needs a login; returns holdings, contexts for covered tickers, and portfolio risk', async () => {
    const { app, engine } = build({
      positions: [{ symbol: 'AAPL', quantity: 10, price: 351, marketValue: 3510 }, { symbol: 'ZZZZ', quantity: 2 }, { symbol: 'MSFT', quantity: 0 }],
      missing: ['ZZZZ'],
    })
    expect((await app.inject({ url: '/my-stocks' })).statusCode).toBe(401)
    const r = (await app.inject({ url: '/my-stocks', headers: { 'x-test-user': 'u1' } })).json().data
    expect(r.holdings.map((h) => h.ticker)).toEqual(['AAPL', 'ZZZZ'])
    expect(Object.keys(r.contexts)).toEqual(['AAPL'])
    expect(engine.getPortfolioRisk).toHaveBeenLastCalledWith([{ ticker: 'AAPL', shares: 10 }, { ticker: 'ZZZZ', shares: 2 }])
    expect(r.portfolioRisk.contract).toBe('alpha-engine-portfolio-risk/v1')
  })

  it('my-stocks: no holdings means no engine calls', async () => {
    const { app, engine } = build()
    const r = (await app.inject({ url: '/my-stocks', headers: { 'x-test-user': 'u1' } })).json().data
    expect(r.holdings).toEqual([])
    expect(engine.getPortfolioRisk).not.toHaveBeenCalled()
  })
})
