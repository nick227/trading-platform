import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fastify from 'fastify'

vi.mock('../../src/services/community/index.js', () => ({
  getProfileCalendar: vi.fn(), getPublicProfileDetail: vi.fn(),
  listCommunityResearchFeed: vi.fn(), listPublicProfileDirectory: vi.fn()
}))
vi.mock('../../src/services/researchLedger/index.js', () => ({
  getPersonalityResearchOutlook: vi.fn(async handle => (handle === 'victor'
    ? { handle, methodology: { name: 'Macro regime rotation' }, objectives: [], theses: [] }
    : null))
}))
vi.mock('../../src/services/researchEvidence/gateway.js', () => ({
  evidenceGateway: { availability: vi.fn(async () => ({ asOfSession: '2026-12-04', inputs: { engine_regime: true } })) }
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
    expect(getPersonalityResearchOutlook).toHaveBeenCalledWith('victor', { inputAvailability: { engine_regime: true } })
    // alpha-research-follower is Victor's old public handle.
    expect((await app.inject({ url: '/api/public/profiles/alpha-research-follower/research' })).statusCode).toBe(200)
  })
  it('returns 404 for a profile without a research outlook', async () => {
    const res = await app.inject({ url: '/api/public/profiles/someone/research' })
    expect(res.statusCode).toBe(404)
    expect(res.json().error.code).toBe('RESEARCH_OUTLOOK_NOT_FOUND')
  })
})
