import Fastify from 'fastify'
import { describe, expect, it, vi } from 'vitest'
import alphaEnginePublicRoutes, { cache } from '../../src/routes/alphaEnginePublic.js'

function buildApp(engine) {
  const app = Fastify()
  app.register(alphaEnginePublicRoutes, { prefix: '/api/alpha-engine/public', engine, cache: cache(0) })
  return app
}

describe('GET /api/alpha-engine/public/laboratory & /analogs', () => {
  it('aggregates laboratory endpoints and degrades gracefully on partial failures', async () => {
    const app = buildApp({
      getResearchDiscoveries: vi.fn().mockResolvedValue({ contract: 'alpha-engine-research-discoveries/v1', discoveries: [] }),
      getResearchHorizons: vi.fn().mockRejectedValue(new Error('timeout')),
      getResearchFundamentals: vi.fn().mockResolvedValue({ contract: 'alpha-engine-fundamental-intelligence/v1', companies: [] }),
      getResearchMacro: vi.fn().mockResolvedValue({ contract: 'alpha-engine-macro-intelligence/v1', regime_contrasts: [] }),
      getResearchGraph: vi.fn().mockResolvedValue({ contract: 'alpha-engine-scientific-knowledge-graph/v1', nodes: [], edges: [] }),
      getCommissionedExperiments: vi.fn().mockResolvedValue({ requests: [] }),
      getResearchAnalogs: vi.fn().mockResolvedValue({ contract: 'alpha-engine-historical-analogs/v1', analogs: [] }),
    })

    const res = await app.inject({ method: 'GET', url: '/api/alpha-engine/public/laboratory' })
    expect(res.statusCode).toBe(200)
    const body = res.json().data
    expect(body.contract).toBe('tradeloom-public-laboratory/v1')
    expect(body.discoveries).toBeTruthy()
    expect(body.horizons).toBeNull()
    expect(body.partialFailures).toEqual(['horizons'])
  })

  it('returns 503 when every laboratory endpoint fails', async () => {
    const fail = vi.fn().mockRejectedValue(new Error('down'))
    const app = buildApp({
      getResearchDiscoveries: fail,
      getResearchHorizons: fail,
      getResearchFundamentals: fail,
      getResearchMacro: fail,
      getResearchGraph: fail,
      getCommissionedExperiments: fail,
      getResearchAnalogs: fail,
    })

    const res = await app.inject({ method: 'GET', url: '/api/alpha-engine/public/laboratory' })
    expect(res.statusCode).toBe(503)
  })

  it('validates and proxies GET /analogs', async () => {
    const getResearchAnalogs = vi.fn().mockResolvedValue({ contract: 'alpha-engine-historical-analogs/v1', analogs: [{ session: '2020-03-20' }] })
    const app = buildApp({ getResearchAnalogs })

    const bad = await app.inject({ method: 'GET', url: '/api/alpha-engine/public/analogs?horizon=99' })
    expect(bad.statusCode).toBe(400)

    const ok = await app.inject({ method: 'GET', url: '/api/alpha-engine/public/analogs?ticker=aapl&mode=ticker&horizon=21&top_k=10' })
    expect(ok.statusCode).toBe(200)
    expect(getResearchAnalogs).toHaveBeenCalledWith({ ticker: 'AAPL', mode: 'ticker', horizon: 21, top_k: 10 })
  })
})
