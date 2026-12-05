import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fastify from 'fastify'

vi.mock('../../src/services/community/index.js', () => ({
  getProfileCalendar: vi.fn(), getPublicProfileDetail: vi.fn(),
  listCommunityResearchFeed: vi.fn(), listPublicProfileDirectory: vi.fn()
}))
vi.mock('../../src/services/researchLedger/index.js', () => ({
  getPersonalityResearchOutlook: vi.fn(async handle => (handle === 'victor'
    ? { handle, methodology: { name: 'Macro regime rotation' }, objectives: [], theses: [] }
    : null)),
  getResearchPulse: vi.fn(async () => ({ agents: 8, totals: { findings: 1 }, findings: [{ handle: 'victor', title: 'F' }], upcoming: [] }))
}))
vi.mock('../../src/services/researchWorkflows/budgets.js', () => ({
  researchUsage: vi.fn(async () => ({ period: '2026-12', enabled: true, agents: { victor: { budgetCents: 25, spentCents: 4, reservedCents: 1, sessions: 2 } } }))
}))
vi.mock('../../src/services/researchLedger/engineEvidence.js', () => ({
  engineInputAvailability: vi.fn(async () => ({ engine_regime: true }))
}))
const { default: routes } = await import('../../src/routes/publicProfiles.js')
const { getPersonalityResearchOutlook } = await import('../../src/services/researchLedger/index.js')

let app
beforeAll(async () => { app = fastify(); await app.register(routes, { prefix: '/api/public/profiles' }); await app.ready() })
afterAll(() => app.close())

describe('GET /api/public/profiles/:handle/research', () => {
  it('serves a personality outlook publicly and resolves legacy handles', async () => {
    const res = await app.inject({ url: '/api/public/profiles/victor/research' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toMatch(/public/)
    expect(res.json().data.methodology.name).toBe('Macro regime rotation')
    expect(res.json().data.budget).toEqual({ period: '2026-12', enabled: true, usedPct: 20, sessions: 2 })
    expect(getPersonalityResearchOutlook).toHaveBeenCalledWith('victor', { inputAvailability: { engine_regime: true } })
    // alpha-research-follower is Victor's old public handle.
    expect((await app.inject({ url: '/api/public/profiles/alpha-research-follower/research' })).statusCode).toBe(200)
  })
  it('serves the platform research pulse', async () => {
    const res = await app.inject({ url: '/api/public/profiles/research-pulse' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data.findings[0].handle).toBe('victor')
  })
  it('returns 404 for a profile without a research outlook', async () => {
    const res = await app.inject({ url: '/api/public/profiles/someone/research' })
    expect(res.statusCode).toBe(404)
    expect(res.json().error.code).toBe('RESEARCH_OUTLOOK_NOT_FOUND')
  })
})
