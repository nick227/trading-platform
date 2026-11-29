import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import fastify from 'fastify'

vi.mock('../../src/services/platformResultsService.js', () => ({
  listPlatformResults: vi.fn(async () => ({ resultType: 'recorded_paper_trading', bots: [{ templateId: 'tmpl_dca_accumulator' }] })),
  getPlatformResult: vi.fn(async (id) => (id === 'tmpl_dca_accumulator' ? { templateId: id, transactions: [] } : null))
}))
const { default: routes } = await import('../../src/routes/publicPlatformBots.js')

let app
beforeAll(async () => { app = fastify(); await app.register(routes, { prefix: '/api/public/platform-bots' }); await app.ready() })
afterAll(() => app.close())

describe('GET /api/public/platform-bots', () => {
  it('serves the list without authentication, cacheable', async () => {
    const res = await app.inject({ url: '/api/public/platform-bots' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['cache-control']).toMatch(/public/)
    expect(res.json().data.resultType).toBe('recorded_paper_trading')
  })
  it('serves one bot by strategy, 404 when no platform bot runs it', async () => {
    expect((await app.inject({ url: '/api/public/platform-bots/tmpl_dca_accumulator' })).json().data.templateId).toBe('tmpl_dca_accumulator')
    expect((await app.inject({ url: '/api/public/platform-bots/tmpl_unknown' })).statusCode).toBe(404)
  })
})
