import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))

const { default: createApp } = await import('../../src/loaders/fastify.js')
const { default: registerRoutes } = await import('../../src/loaders/routes.js')

let app

beforeAll(async () => {
  h.db = createMemoryPrisma()
  app = await createApp()
  await registerRoutes(app)
  await app.ready()
})

afterAll(async () => {
  await app.close()
})

describe('GET /api/ops/metrics', () => {
  it('returns runtime memory, uptime, and bounded cache stats', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/ops/metrics' })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.data.uptimeSeconds).toBeTypeOf('number')
    expect(body.data.memory.heapUsedBytes).toBeGreaterThan(0)
    expect(body.data.caches['market-data'].maxSize).toBe(500)
    expect(body.data.cacheHealth.status).toBeTypeOf('string')
  })
})
