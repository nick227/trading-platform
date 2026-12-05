import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fastify from 'fastify'
import { readFileSync } from 'node:fs'
import { createEvidenceGateway } from '../../src/services/researchEvidence/gateway.js'

const fixture = name => JSON.parse(readFileSync(new URL(`../fixtures/researchEvidence/${name}`, import.meta.url), 'utf8'))
const SUMMARY = fixture('console-summary.json')
const AAPL = fixture('aapl-research-context-v1.2.json')
const { default: routes } = await import('../../src/routes/researchEvidence.js')

function build(engine, counts = async (_kind, ids) => Object.fromEntries(ids.map(id => [id, { objectives: 2, theses: id === 'victor' ? 1 : 0, questions: 0, watching: 0, plans: 0 }]))) {
  const app = fastify()
  app.register(routes, { prefix: '/api/research-evidence', gateway: createEvidenceGateway({ engine }), getResearchCounts: counts })
  return app
}
const up = {
  getResearchConsole: vi.fn(async () => SUMMARY),
  getMarketResearchContext: vi.fn(async t => (t === 'NOPE' ? Promise.reject(Object.assign(new Error('nf'), { statusCode: 404 })) : { ...AAPL, symbol: t }))
}

let app
beforeAll(async () => { app = build(up); await app.ready() })
afterAll(() => app.close())

describe('research evidence routes', () => {
  it('serves engine evidence publicly with every registered hypothesis', async () => {
    const res = await app.inject({ url: '/api/research-evidence/engine' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toMatch(/public/)
    const d = res.json().data
    expect(d.directional.evidenceClass).toBe('absent')
    expect(d.hypotheses).toHaveLength(16)
    expect(d.experiment.data).toMatchObject({ tests: 16, supported: 0 })
    expect(d.counts.rejected).toBeGreaterThanOrEqual(16)
  })

  it('serves symbol evidence, rejects bad tickers and 404s unknown ones', async () => {
    expect((await app.inject({ url: '/api/research-evidence/symbol/aapl' })).json().data.symbol).toBe('AAPL')
    expect((await app.inject({ url: '/api/research-evidence/symbol/!!' })).statusCode).toBe(400)
    expect((await app.inject({ url: '/api/research-evidence/symbol/NOPE' })).statusCode).toBe(404)
  })

  it('summarizes the pulse: engine knowledge, market state and open research', async () => {
    const d = (await app.inject({ url: '/api/research-evidence/pulse' })).json().data
    expect(d.engine).toMatchObject({ asOfSession: '2026-12-04', validatedSignals: 0, hypothesesTested: 16, hypothesesSupported: 0 })
    expect(d.engine.rangeCoverage5.backtest).toBeGreaterThan(0.7)
    expect(d.market.spyRegime).toBe('risk_on')
    expect(d.research).toMatchObject({ agents: 8, objectives: 16, theses: 1 })
  })

  it('degrades: engine down still serves research counts; both down is 503', async () => {
    const down = { getResearchConsole: async () => { throw new Error('down') }, getMarketResearchContext: async () => { throw new Error('down') } }
    const a = build(down); await a.ready()
    const d = (await a.inject({ url: '/api/research-evidence/pulse' })).json().data
    expect(d.engine).toBeNull(); expect(d.research.objectives).toBe(16)
    expect((await a.inject({ url: '/api/research-evidence/engine' })).statusCode).toBe(503)
    await a.close()
    const b = build(down, async () => { throw new Error('db') }); await b.ready()
    expect((await b.inject({ url: '/api/research-evidence/pulse' })).statusCode).toBe(503)
    await b.close()
  })
})
