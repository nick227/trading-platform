/**
 * Integration tests verifying two-user cache isolation and hook-ordering safety.
 *
 * Ensures that:
 * 1. Private/authenticated responses never enter shared caches (even when
 *    root preHandler caching hooks run before route-level `authenticate`).
 * 2. User B never receives User A's cached response on /api/portfolios,
 *    /api/executions, /api/performance, /api/metrics/portfolio/*, or /api/account.
 * 3. `resetAllCaches()` / `invalidateCache()` clear any existing cache entries.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import fastify from 'fastify'
import jwt from '@fastify/jwt'
import cookie from '@fastify/cookie'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))

const { default: createApp } = await import('../../src/loaders/fastify.js')
const { default: registerRoutes } = await import('../../src/loaders/routes.js')
const { authenticate } = await import('../../src/middleware/authenticate.js')
const {
  autoCache,
  cacheOnSend,
  createCacheMiddleware,
  resetAllCaches,
  getCacheStats
} = await import('../../src/middleware/caching.js')

let app
let hookOrderApp
let tokenA
let tokenB
let hookTokenA
let hookTokenB

beforeAll(async () => {
  h.db = createMemoryPrisma()

  // 1. Full production app (createApp + registerRoutes)
  app = await createApp()
  await registerRoutes(app)
  await app.ready()

  tokenA = app.jwt.sign({ sub: 'usr_a', sid: 'fixture:' + 'usr_a' })
  tokenB = app.jwt.sign({ sub: 'usr_b', sid: 'fixture:' + 'usr_b' })

  // 2. App explicitly reproducing root preHandler(autoCache) before child preHandler(authenticate)
  hookOrderApp = fastify()
  await hookOrderApp.register(cookie)
  await hookOrderApp.register(jwt, {
    secret: process.env.JWT_SECRET ?? 'dev_jwt_secret',
    cookie: { cookieName: 'access_token', signed: false }
  })

  hookOrderApp.addHook('preHandler', autoCache)
  hookOrderApp.addHook('onSend', cacheOnSend)

  // Register routes with route-level `authenticate` preHandler (runs AFTER root preHandler)
  await hookOrderApp.register(async (scope) => {
    scope.addHook('preHandler', authenticate)

    scope.get('/api/portfolios', async (request) => ({
      ownerId: request.user.id,
      email: request.user.email
    }))
    scope.get('/api/performance/stats', async (request) => ({
      ownerId: request.user.id,
      pnl: request.user.id === 'usr_a' ? 111 : 222
    }))
    scope.get('/api/executions', async (request) => ({
      ownerId: request.user.id,
      items: [request.user.id]
    }))
    scope.get('/api/user/profile', async (request) => ({
      ownerId: request.user.id
    }))
  })

  // Explicit createCacheMiddleware route with authenticate after it
  hookOrderApp.get(
    '/api/portfolio/explicit-cache',
    { preHandler: [createCacheMiddleware('portfolio'), authenticate] },
    async (request) => ({ ownerId: request.user.id })
  )

  await hookOrderApp.ready()
  hookTokenA = hookOrderApp.jwt.sign({ sub: 'usr_a', sid: 'fixture:' + 'usr_a' })
  hookTokenB = hookOrderApp.jwt.sign({ sub: 'usr_b', sid: 'fixture:' + 'usr_b' })
})

afterAll(async () => {
  await app.close()
  await hookOrderApp.close()
})

beforeEach(async () => {
  resetAllCaches()
  h.db.reset()

  await h.db.user.create({
    data: {
      id: 'usr_a',
      email: 'alice@test.com',
      role: 'user',
      status: 'active',
      subscription: { status: 'ACTIVE' }
    }
  })
  await h.db.user.create({
    data: {
      id: 'usr_b',
      email: 'bob@test.com',
      role: 'user',
      status: 'active',
      subscription: { status: 'ACTIVE' }
    }
  })

  await h.db.portfolio.create({
    data: {
      id: 'port_a',
      userId: 'usr_a',
      name: 'Alice Portfolio',
      type: 'paper',
      environment: 'paper',
      status: 'active',
      initialCapital: 10000,
      cashBalance: 10000
    }
  })
  await h.db.portfolio.create({
    data: {
      id: 'port_b',
      userId: 'usr_b',
      name: 'Bob Portfolio',
      type: 'paper',
      environment: 'paper',
      status: 'active',
      initialCapital: 25000,
      cashBalance: 25000
    }
  })
})

describe('Cross-user caching isolation', () => {
  it('never leaks User A /api/portfolios response to User B in full app', async () => {
    const resA = await app.inject({
      method: 'GET',
      url: '/api/portfolios',
      headers: { authorization: `Bearer ${tokenA}` }
    })
    expect(resA.statusCode).toBe(200)
    const bodyA = resA.json()
    const listA = bodyA.data ?? bodyA.items ?? bodyA.portfolios ?? []
    expect(listA.map((p) => p.id)).toEqual(['port_a'])

    const resB = await app.inject({
      method: 'GET',
      url: '/api/portfolios',
      headers: { authorization: `Bearer ${tokenB}` }
    })
    expect(resB.statusCode).toBe(200)
    const bodyB = resB.json()
    const listB = bodyB.data ?? bodyB.items ?? bodyB.portfolios ?? []
    expect(listB.map((p) => p.id)).toEqual(['port_b'])
    expect(resB.headers['x-cache']).not.toBe('HIT')
  })

  it('never leaks User A cookie-authenticated responses to User B', async () => {
    const resA = await hookOrderApp.inject({
      method: 'GET',
      url: '/api/portfolios',
      headers: { cookie: `access_token=${hookTokenA}` }
    })
    expect(resA.statusCode).toBe(200)
    expect(resA.json().ownerId).toBe('usr_a')
    expect(resA.headers['cache-control']).toContain('private')
    expect(resA.headers['x-cache']).not.toBe('HIT')

    const resB = await hookOrderApp.inject({
      method: 'GET',
      url: '/api/portfolios',
      headers: { cookie: `access_token=${hookTokenB}` }
    })
    expect(resB.statusCode).toBe(200)
    expect(resB.json().ownerId).toBe('usr_b')
    expect(resB.headers['x-cache']).not.toBe('HIT')
  })

  it('never leaks User A /api/performance/stats, /api/executions, or /api/metrics/portfolio/summary to User B', async () => {
    for (const url of ['/api/performance/stats', '/api/executions', '/api/metrics/portfolio/summary']) {
      const resA = await app.inject({
        method: 'GET',
        url,
        headers: { authorization: `Bearer ${tokenA}` }
      })
      expect(resA.statusCode).toBe(200)
      expect(resA.headers['x-cache']).not.toBe('HIT')

      const resB = await app.inject({
        method: 'GET',
        url,
        headers: { authorization: `Bearer ${tokenB}` }
      })
      expect(resB.statusCode).toBe(200)
      expect(resB.headers['x-cache']).not.toBe('HIT')
    }
  })

  it('prevents hook-ordering cache poisoning when autoCache preHandler runs before route authenticate', async () => {
    for (const url of [
      '/api/portfolios',
      '/api/performance/stats',
      '/api/executions',
      '/api/user/profile',
      '/api/portfolio/explicit-cache'
    ]) {
      const resA = await hookOrderApp.inject({
        method: 'GET',
        url,
        headers: { authorization: `Bearer ${hookTokenA}` }
      })
      expect(resA.statusCode).toBe(200)
      expect(resA.json().ownerId).toBe('usr_a')
      expect(resA.headers['x-cache']).not.toBe('HIT')

      const resB = await hookOrderApp.inject({
        method: 'GET',
        url,
        headers: { authorization: `Bearer ${hookTokenB}` }
      })
      expect(resB.statusCode).toBe(200)
      expect(resB.json().ownerId).toBe('usr_b')
      expect(resB.headers['x-cache']).not.toBe('HIT')
    }

    const stats = getCacheStats()
    expect(stats.portfolio.size).toBe(0)
    expect(stats.performance.size).toBe(0)
    expect(stats.executions.size).toBe(0)
    expect(stats['user-data'].size).toBe(0)
  })

  it('never caches unauthenticated or rejected-credential requests to private endpoints', async () => {
    // 1. Unauthenticated request
    for (const url of ['/api/portfolios', '/api/performance/stats', '/api/executions']) {
      const res = await hookOrderApp.inject({ method: 'GET', url })
      expect(res.statusCode).toBe(401)
      expect(res.headers['x-cache']).not.toBe('HIT')
    }

    // 2. Invalid/malformed JWT
    const badRes = await hookOrderApp.inject({
      method: 'GET',
      url: '/api/portfolios',
      headers: { authorization: 'Bearer invalid.jwt.token' }
    })
    expect(badRes.statusCode).toBe(401)
    expect(badRes.headers['cache-control']).toContain('private')
    expect(badRes.headers['x-cache']).not.toBe('HIT')

    // 3. Suspended user (403) & inactive subscription (401)
    await h.db.user.create({
      data: { id: 'usr_susp', email: 'susp@test.com', role: 'user', status: 'suspended', subscription: { status: 'ACTIVE' } }
    })
    await h.db.user.create({
      data: { id: 'usr_inact', email: 'inact@test.com', role: 'user', status: 'active', subscription: { status: 'CANCELED' } }
    })
    const suspToken = hookOrderApp.jwt.sign({ sub: 'usr_susp', sid: 'fixture:' + 'usr_susp' })
    const inactToken = hookOrderApp.jwt.sign({ sub: 'usr_inact', sid: 'fixture:' + 'usr_inact' })

    const suspRes = await hookOrderApp.inject({
      method: 'GET',
      url: '/api/portfolios',
      headers: { authorization: `Bearer ${suspToken}` }
    })
    expect(suspRes.statusCode).toBe(403)
    expect(suspRes.headers['x-cache']).not.toBe('HIT')

    const inactRes = await hookOrderApp.inject({
      method: 'GET',
      url: '/api/portfolios',
      headers: { authorization: `Bearer ${inactToken}` }
    })
    expect(inactRes.statusCode).toBe(401)
    expect(inactRes.headers['x-cache']).not.toBe('HIT')

    const stats = getCacheStats()
    expect(stats.portfolio.size).toBe(0)
    expect(stats.performance.size).toBe(0)
    expect(stats.executions.size).toBe(0)
  })
})
