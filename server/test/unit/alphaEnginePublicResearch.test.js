import { describe, it, expect, vi } from 'vitest'
import fastify from 'fastify'

vi.mock('../../src/middleware/authenticate.js', () => ({
  authenticate: async (_request, reply) => reply.code(401).send({ error: 'unauthorized' }),
}))

const { default: routes, cache } = await import('../../src/routes/alphaEnginePublic.js')
const gateway = await import('../../src/services/ai/evidence/alphaEngineEvidenceGateway.js')

function buildApp(overrides = {}) {
  const engine = {
    getResearchConsole: vi.fn(async () => ({ lifecycle: { market_session: '2026-12-05' }, price_range_forecasts: { historical_simulation: [], forward: [] } })),
    getResearchKnowledge: vi.fn(async () => ({ contract: 'alpha-engine-research-knowledge/v1', as_of_session: '2026-12-05', summary: { total_findings: 145 }, calibrated_ranges: { target_coverage: { coverage80: 0.8 } }, base_rates: { cells: 404, cells_std_spread_differs: 41 }, experiments: { holdout_governance: { lock_from: '2026-05-28' } }, limitations: [] })),
    getResearchDiscoveries: vi.fn(async () => ({ contract: 'alpha-engine-research-discoveries/v1', summary: { total_hypotheses_tested: 42, by_verdict: { supported: 11, tentative: 7, not_supported: 24 } }, discoveries: [{ id: 'd1', hypothesis: 'VIX>25 widening', verdict: 'supported', t_nw: 7.6, p_holm: 0.0001 }], governance: { holdout_used: false } })),
    getResearchGraph: vi.fn(async () => ({ contract: 'alpha-engine-scientific-knowledge-graph/v1', summary: { total_nodes: 152, total_edges: 171 }, nodes: [{ id: 'open_question:q1', node_type: 'open_question', label: 'Quarterly stock sample' }], edges: [] })),
    getResearchFundamentals: vi.fn(async (p) => ({ contract: 'alpha-engine-fundamental-intelligence/v1', summary: { companies_covered: 20, total_filings_stored: 232 }, companies: [{ ticker: p?.ticker || 'AAPL', history: [{ filed: '2026-07-31' }] }] })),
    getResearchMacro: vi.fn(async () => ({ contract: 'alpha-engine-macro-intelligence/v1', summary: { alfred_series_loaded: ['DFF', 'CPIAUCSL'] }, regime_contrasts: [{ id: 'c1', verdict: 'supported' }] })),
    getResearchEvaluation: vi.fn(async () => ({ contract: 'alpha-engine-research-evaluation/v1', summary: { directional_hypotheses_tested: 16, directional_hypotheses_supported: 0 }, check_grading_rubric: [{ metric: 'close_within_range' }] })),
    getResearchExperiments: vi.fn(async () => ({ count: 1, requests: [{ request_id: 'req_1', status: 'queued', hypothesis: 'Test hyp' }], quotas: {}, governance: {} })),
    getResearchAnalogs: vi.fn(async (p) => ({ contract: 'alpha-engine-historical-analogs/v1', mode: p.mode, symbol: p.ticker, horizon_sessions: p.horizon, outcome_distribution: { n_analogs: 12 }, analogs: [{ session: '2008-03-28' }] })),
    getResearchHorizons: vi.fn(async () => ({ contract: 'alpha-engine-multi-horizon-science/v1', horizon_summary: [{ horizon_sessions: 5 }] })),
    getResearchLibrary: vi.fn(async (p) => ({ contract: 'alpha-engine-research-library/v1', total: 146, filters: p, facets: { negative_or_inconclusive: 123 }, items: [{ id: 'pit:H01', status: 'unsupported' }] })),
    getResearchRecord: vi.fn(async (id) => {
      if (id === 'missing_id') { const e = new Error('not found'); e.statusCode = 404; throw e }
      return { contract: 'alpha-engine-research-record/v1', record: { id }, graph_context: { neighbors: [] } }
    }),
    ...overrides,
  }
  const app = fastify()
  app.register(routes, { engine, valuePortfolio: async () => ({ positions: [] }), cache: cache() })
  return { app, engine }
}

describe('alphaEnginePublic MR B1 research routes & gateway', () => {
  it('GET /overview aggregates empirical science sections with graceful partial failures', async () => {
    const { app } = buildApp({ getResearchMacro: vi.fn(async () => { throw new Error('down') }) })
    const res = await app.inject({ url: '/overview' })
    expect(res.statusCode).toBe(200)
    const body = res.json().data
    expect(body.contract).toBe('tradeloom-public-overview/v1')
    expect(body.partialFailures).toContain('macro')
    expect(body.discoveriesSummary.by_verdict.supported).toBe(11)
    expect(body.openQuestions).toHaveLength(1)
    expect(body.featuredDiscoveries).toHaveLength(1)
  })

  it('GET /library forwards query, status=negative_or_inconclusive, and pagination', async () => {
    const { app, engine } = buildApp()
    const res = await app.inject({ url: '/library?q=momentum&status=negative_or_inconclusive&limit=25' })
    expect(res.statusCode).toBe(200)
    expect(engine.getResearchLibrary).toHaveBeenCalledWith(expect.objectContaining({
      q: 'momentum', status: 'negative_or_inconclusive', limit: 25, offset: 0,
    }))
    expect(res.json().data.facets.negative_or_inconclusive).toBe(123)
  })

  it('GET /records/:id resolves dossiers and returns 404 for unknown records', async () => {
    const { app } = buildApp()
    const ok = await app.inject({ url: '/records/pit%3AH01' })
    expect(ok.statusCode).toBe(200)
    expect(ok.json().data.record.id).toBe('pit:H01')
    const nf = await app.inject({ url: '/records/missing_id' })
    expect(nf.statusCode).toBe(404)
  })

  it('GET /fundamentals, /evaluation, /graph, /pipeline, and /analogs validate & proxy cleanly', async () => {
    const { app } = buildApp()
    expect((await app.inject({ url: '/fundamentals?ticker=AAPL' })).statusCode).toBe(200)
    expect((await app.inject({ url: '/evaluation' })).statusCode).toBe(200)
    expect((await app.inject({ url: '/graph' })).statusCode).toBe(200)
    expect((await app.inject({ url: '/pipeline' })).statusCode).toBe(200)
    expect((await app.inject({ url: '/analogs?mode=macro&horizon=21' })).statusCode).toBe(200)
    expect((await app.inject({ url: '/analogs?mode=invalid' })).statusCode).toBe(400)
    expect((await app.inject({ url: '/analogs?horizon=10' })).statusCode).toBe(400)
  })

  it('gateway helpers return bounded available/unavailable objects without throwing', async () => {
    const { engine } = buildApp()
    const disc = await gateway.fetchResearchDiscoveries(engine, { limit: 10 })
    expect(disc.status).toBe('available')
    expect(disc.holdoutUsed).toBe(false)
    expect(disc.contentHash).toMatch(/^[a-f0-9]{64}$/)

    const miss = await gateway.fetchResearchRecord(engine, 'missing_id')
    expect(miss.status).toBe('missing')

    const unavail = await gateway.fetchMacroIntelligence({})
    expect(unavail.status).toBe('unavailable')
  })
})
