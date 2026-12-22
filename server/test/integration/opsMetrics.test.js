import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))

const { default: createApp } = await import('../../src/loaders/fastify.js')
const { default: registerRoutes } = await import('../../src/loaders/routes.js')

let app
let userToken
let operatorToken

beforeAll(async () => {
  h.db = createMemoryPrisma()
  app = await createApp()
  await registerRoutes(app)
  await app.ready()

  userToken = app.jwt.sign({ sub: 'usr_reg', sid: 'fixture:' + 'usr_reg' })
  operatorToken = app.jwt.sign({ sub: 'usr_op', sid: 'fixture:' + 'usr_op' })
})

afterAll(async () => {
  await app.close()
})

beforeEach(async () => {
  h.db.reset()
  await h.db.user.create({
    data: { id: 'usr_reg', email: 'reg@test.com', role: 'user', status: 'active', subscription: { status: 'ACTIVE' } }
  })
  await h.db.user.create({
    data: { id: 'usr_op', email: 'op@test.com', role: 'operator', status: 'active', subscription: { status: 'ACTIVE' } }
  })
})

describe('GET /api/ops/metrics', () => {
  it('denies unauthenticated requests with 401 and regular users with 403', async () => {
    const unauth = await app.inject({ method: 'GET', url: '/api/ops/metrics' })
    expect(unauth.statusCode).toBe(401)

    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/ops/metrics',
      headers: { authorization: `Bearer ${userToken}` }
    })
    expect(forbidden.statusCode).toBe(403)
  })

  it('returns runtime memory, uptime, and bounded cache stats for operators/admins', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/ops/metrics',
      headers: { authorization: `Bearer ${operatorToken}` }
    })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.data.uptimeSeconds).toBeTypeOf('number')
    expect(body.data.memory.heapUsedBytes).toBeGreaterThan(0)
    expect(body.data.caches['market-data'].maxSize).toBe(500)
    expect(body.data.cacheHealth.status).toBeTypeOf('string')
  })
})
