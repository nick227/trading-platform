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
    getResearchKnowledge: vi.fn(async () => ({
      contract: 'alpha-engine-research-knowledge/v1',
      as_of_session: '2026-12-01',
      summary: { total_findings: 1, directional_hypotheses_tested: 16, directional_hypotheses_supported: 0 },
      findings: [{ id: 'pit:H01', category: 'directional_hypothesis', title: 'H01: reversal', status: 'unsupported', evidence_kind: 'historical_simulation' }],
      calibrated_ranges: { out_of_universe_simulation: { '5 sessions': { coverage80: 0.791, n: 73914 } } },
      base_rates: { cells: 404, cells_differ_from_normal: 0, cells_std_spread_differs: 41, notable_dispersion_cells: [] },
      experiments: { holdout_governance: { policy: 'rolling_monthly_single_use' }, family_trials: [], closed_paths: [], recent_runs: [] },
      limitations: ['Historical simulation only.'],
    })),
    getRegime: vi.fn(async (t) => ({ ticker: t, regime: 'risk_off', asOf: '2026-12-01' })),
  }
  const app = fastify()
  app.register(routes, { engine, valuePortfolio: async () => ({ positions }), cache: cache() })
  return { app, engine }
}

describe('/api/alpha-engine/public', () => {
  it('stock: research-context for the engine session; 404 without data; 400 for bad tickers', async () => {
    const { app } = build({ missing: ['ZZZZ'] })
    const ok = await app.inject({ url: '/stock/aapl' })
    // P8: kept answering, marked deprecated with its successor
    expect(ok.headers.deprecation).toBe('true')
    expect(ok.headers.link).toBe('</api/alpha-engine/public/stocks/:ticker/dossier>; rel="successor-version"')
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
    const anon = await app.inject({ url: '/my-stocks' })
    expect(anon.statusCode).toBe(401)
    expect(anon.headers.deprecation).toBe('true') // marked before auth, so even refused calls say so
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

  it('evidence: serves canonical research knowledge, falls back on 404, and returns 503 when unreachable', async () => {
    const { app } = build()
    const ok = await app.inject({ url: '/evidence' })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().data).toMatchObject({
      contract: 'alpha-engine-research-knowledge/v1',
      fallback: null,
      summary: { directional_hypotheses_tested: 16, directional_hypotheses_supported: 0 },
      baseRates: { cells: 404, cells_std_spread_differs: 41 },
      regime: { ticker: 'SPY', regime: 'risk_off' },
    })

    const { app: fbApp, engine: fbEngine } = build()
    fbEngine.getResearchKnowledge.mockRejectedValueOnce(Object.assign(new Error('not found'), { statusCode: 404 }))
    const fb = await fbApp.inject({ url: '/evidence' })
    expect(fb.statusCode).toBe(200)
    expect(fb.json().data.fallback).toBe('console_summary')

    const { app: downApp, engine: downEngine } = build()
    downEngine.getResearchKnowledge.mockRejectedValueOnce(Object.assign(new Error('down'), { statusCode: 502 }))
    expect((await downApp.inject({ url: '/evidence' })).statusCode).toBe(503)
  })

  it('exposes MR F1 read-only endpoints for contradictions, syntheses, stocks, dossiers, and refresh-status', async () => {
    const { app, engine } = build()
    engine.getResearchIndustries = vi.fn(async () => ({ contract: 'alpha-engine-industry-research/v1', sectors: [], companies: [] }))
    engine.getResearchContradictions = vi.fn(async () => ({ contract: 'alpha-engine-contradictions/v1', contradictions: [{ contradiction_id: 'c1' }] }))
    engine.getResearchSyntheses = vi.fn(async () => ({ contract: 'alpha-engine-research-syntheses/v1', syntheses: [{ synthesis_id: 's1' }] }))
    engine.getResearchSynthesis = vi.fn(async (id) => ({ contract: 'alpha-engine-research-syntheses/v1', synthesis: { synthesis_id: id } }))
    engine.getResearchStocks = vi.fn(async () => ({ contract: 'alpha-engine-stock-directory/v1', stocks: [{ ticker: 'AAPL' }] }))
    engine.getResearchStockDossier = vi.fn(async (ticker) => ({ contract: 'alpha-engine-stock-dossier/v1', identity: { ticker } }))
    engine.getResearchRefreshStatus = vi.fn(async () => ({ contract: 'alpha-engine-refresh-status/v1', status: 'available' }))

    expect((await app.inject({ url: '/industries?sector=Technology' })).json().data.contract).toBe('alpha-engine-industry-research/v1')
    expect(engine.getResearchIndustries).toHaveBeenCalledWith({ sector: 'Technology', tickers: undefined, limit: 200 })
    expect((await app.inject({ url: '/contradictions' })).json().data.contradictions[0].contradiction_id).toBe('c1')
    expect((await app.inject({ url: '/syntheses' })).json().data.syntheses[0].synthesis_id).toBe('s1')
    expect((await app.inject({ url: '/syntheses/s1' })).json().data.synthesis.synthesis_id).toBe('s1')
    expect((await app.inject({ url: '/stocks' })).json().data.stocks[0].ticker).toBe('AAPL')
    expect((await app.inject({ url: '/stocks/aapl/dossier' })).json().data.identity.ticker).toBe('AAPL')
    expect((await app.inject({ url: '/stocks/bad%20ticker/dossier' })).statusCode).toBe(400)
    expect((await app.inject({ url: '/refresh-status' })).json().data.status).toBe('available')
  })
})
