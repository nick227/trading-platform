import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Fastify from 'fastify'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
const h = vi.hoisted(() => ({ db: null, price: 100 }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, key) => h.db[key] }) }))
vi.mock('../../../worker/src/db/prisma.js', () => ({ default: new Proxy({}, { get: (_, key) => h.db[key] }) }))
vi.mock('../../src/middleware/authenticate.js', () => ({ authenticate: async req => { req.user = { id: req.headers['x-user'] || 'alice' } } }))
vi.mock('../../src/clients/engine.js', () => ({ engineClient: { getSessionClose: async () => ({ close: h.price, session: '2026-11-30' }) } }))
vi.mock('../../src/services/alphaEngineService.js', () => ({ default: { getQuote: async () => ({ price: 100 }), getStats: async () => ({}), getCompany: async () => ({}), getHistory: async () => [] } }))
vi.mock('../../src/services/alpacaClockService.js', () => ({ getUserAlpacaCredentialsOrThrow: vi.fn(() => { throw new Error('No broker calls permitted') }), fetchAlpacaMarketClock: vi.fn() }))
import executionsRoutes from '../../src/routes/executions.js'
import ordersRoutes from '../../src/routes/orders.js'
import { getUserAlpacaCredentialsOrThrow } from '../../src/services/alpacaClockService.js'

let app
afterEach(async () => { await app?.close(); vi.useRealTimers() })
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T15:00:00Z'))
  h.db = createMemoryPrisma()
  h.db.$queryRaw = vi.fn(async strings => String(strings).includes('UTC_TIMESTAMP') ? [{ at: new Date() }] : [])
  h.price = 100
  for (const id of ['alice', 'bob']) {
    await h.db.user.create({ data: { id, riskSettings: null } })
    await h.db.portfolio.create({ data: { id: id + '-paper', userId: id, accountKind: 'simulated_custom', environment: 'internal_sim', status: 'active', cashBalance: 1000 } })
  }
  app = Fastify()
  await app.register(executionsRoutes, { prefix: '/executions' })
  await app.register(ordersRoutes, { prefix: '/orders' })
})
const payload = overrides => ({ ticker: 'AAPL', direction: 'buy', quantity: 2, price: 100, portfolioId: 'alice-paper', requestId: 'request-1234567890', ...overrides })
const submit = body => app.inject({ method: 'POST', url: '/executions', payload: payload(body) })

describe('manual internal paper boundary', () => {
  it('records an audited, reserved manual intent without brokerage credentials and retries once', async () => {
    const first = await submit()
    expect(first.statusCode, first.body).toBe(201)
    expect(first.json().data).toMatchObject({ origin: 'manual', status: 'queued', price: 100, simSession: '2026-12-01', simulationContractVersion: 1 })
    const retry = await submit()
    expect(retry.json().data.id).toBe(first.json().data.id)
    expect(await h.db.execution.findMany({})).toHaveLength(1)
    expect(await h.db.portfolioCapitalReservation.findMany({})).toHaveLength(1)
    expect(await h.db.executionAudit.findMany({})).toHaveLength(1)
    expect(getUserAlpacaCredentialsOrThrow).not.toHaveBeenCalled()
  })
  it('rejects another account, spoofed attribution and conflicting retry', async () => {
    expect((await submit({ portfolioId: 'bob-paper' })).statusCode).toBe(404)
    expect((await submit({ botId: 'fake' })).statusCode).toBe(400)
    await submit()
    expect((await submit({ quantity: 3 })).json().error.code).toBe('REQUEST_ID_CONFLICT')
  })
  it('reserves cash and refuses overspending, overselling and emergency stop', async () => {
    await submit({ quantity: 8 })
    const refused = await submit({ quantity: 3, requestId: 'second-request-12345' })
    expect(refused.statusCode, refused.body).toBe(409)
    expect((await submit({ direction: 'sell', requestId: 'sell-request-123456' })).statusCode).toBe(409)
    await h.db.user.update({ where: { id: 'alice' }, data: { riskSettings: { emergencyStop: { active: true } } } })
    expect((await submit({ quantity: 1, requestId: 'stop-request-123456' })).statusCode).toBe(409)
  })
  it('uses quotes only for reservation estimates and blocks inactive/live accounts', async () => {
    h.price = 101
    expect((await submit()).json().data).toMatchObject({ status: 'queued', price: 101 })
    h.price = NaN
    expect((await submit({ requestId: 'missing-data-request' })).json().data).toMatchObject({ status: 'queued', price: 100 })
    await h.db.portfolio.update({ where: { id: 'alice-paper' }, data: { status: 'halted' } })
    expect((await submit()).json().error.code).toBe('PORTFOLIO_NOT_ACTIVE')
    await h.db.portfolio.update({ where: { id: 'alice-paper' }, data: { status: 'active', environment: 'alpaca_live' } })
    expect((await submit()).statusCode).toBe(403)
  })
  it('serves uncached account context with unreserved cash and manually sellable holdings', async () => {
    await submit({ quantity: 8 })
    const response = await app.inject('/orders/context?ticker=AAPL&portfolioId=alice-paper')
    expect(response.statusCode, response.body).toBe(200)
    expect(response.json().data).toMatchObject({ cash: 1000, availableCash: 200, sellableShares: 0, supportedModes: ['immediate'], observation: { price: 100, model: 'reservation_estimate' } })
    expect(response.headers['cache-control']).toBe('private, no-store')
    expect((await app.inject('/orders/context?ticker=AAPL&portfolioId=bob-paper')).statusCode).toBe(404)
  })
  it('bootstrap isolates users and portfolios and never caches ownership', async () => {
    await h.db.execution.create({ data: { id: 'fill', userId: 'alice', portfolioId: 'alice-paper', ticker: 'AAPL', direction: 'buy', status: 'filled', quantity: 2, filledQuantity: 2, filledPrice: 100, filledAt: new Date(), createdAt: new Date() } })
    const a = await app.inject('/orders/bootstrap?ticker=aapl&portfolioId=alice-paper')
    expect(a.statusCode, a.body).toBe(200)
    expect(a.json().userOwnership.currentShares).toBe(2)
    const b = await app.inject({ url: '/orders/bootstrap?ticker=AAPL&portfolioId=bob-paper', headers: { 'x-user': 'bob' } })
    expect(b.json().userOwnership.currentShares).toBe(0)
    expect((await app.inject('/orders/bootstrap?ticker=AAPL&portfolioId=bob-paper')).statusCode).toBe(404)
    expect(a.headers['cache-control']).toBe('private, no-store')
  })
})
