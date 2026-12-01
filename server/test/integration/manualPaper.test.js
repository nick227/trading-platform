import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Fastify from 'fastify'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
const h = vi.hoisted(() => ({ db: null, price: 100 }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, key) => h.db[key] }) }))
vi.mock('../../../worker/src/db/prisma.js', () => ({ default: new Proxy({}, { get: (_, key) => h.db[key] }) }))
vi.mock('../../src/services/metricsService.js', () => ({ default: { processExecutionFill: async () => {} } }))
vi.mock('../../../worker/src/logger.js', () => ({ log: { info() {}, warn() {}, error() {}, debug() {} } }))
vi.mock('../../src/middleware/authenticate.js', () => ({ authenticate: async req => { req.user = { id: req.headers['x-user'] || 'alice' } } }))
vi.mock('../../src/clients/engine.js', () => ({ engineClient: { getSessionClose: async () => ({ close: h.price, session: '2026-11-30' }) } }))
vi.mock('../../src/services/alphaEngineService.js', () => ({ default: { getQuote: async () => ({ price: 100 }), getStats: async () => ({}), getCompany: async () => ({}), getHistory: async () => [] } }))
vi.mock('../../src/services/alpacaClockService.js', () => ({ getUserAlpacaCredentialsOrThrow: vi.fn(() => { throw new Error('No broker calls permitted') }), fetchAlpacaMarketClock: vi.fn() }))
import * as worker from '../../../worker/src/queues/orderWorker.js'
import { clearProviderRegistryCache, resolveExecutionProviderForPortfolio } from '../../src/execution/providerRegistry.js'
import { valuePortfolio } from '../../src/services/portfolioValuationService.js'
import { engineClient } from '../../src/clients/engine.js'
import executionsRoutes from '../../src/routes/executions.js'
import ordersRoutes from '../../src/routes/orders.js'
import { getUserAlpacaCredentialsOrThrow } from '../../src/services/alpacaClockService.js'

let app
afterEach(async () => { await app?.close(); vi.useRealTimers() })
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-30T15:00:00Z'))
  clearProviderRegistryCache()
  Object.assign(worker.orderWorkerConfig, { sleep: async () => {}, now: () => new Date(), engine: engineClient, fillTimeoutMs: 0, fillPollIntervalMs: 0, reconcileIntervalMs: 0, maxAttempts: 3 })
  h.db = createMemoryPrisma()
  h.db.$queryRaw = vi.fn().mockResolvedValue([])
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
    expect(first.json().data).toMatchObject({ origin: 'manual', status: 'queued', price: 100, simSession: '2026-11-30' })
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
  it('blocks inactive and live accounts and changed or missing server prices', async () => {
    h.price = 101
    expect((await submit()).json().error.code).toBe('PRICE_CHANGED')
    h.price = NaN
    expect((await submit()).json().error.code).toBe('SIMULATION_PRICE_UNAVAILABLE')
    await h.db.portfolio.update({ where: { id: 'alice-paper' }, data: { status: 'halted' } })
    expect((await submit()).json().error.code).toBe('PORTFOLIO_NOT_ACTIVE')
    await h.db.portfolio.update({ where: { id: 'alice-paper' }, data: { status: 'active', environment: 'alpaca_live' } })
    expect((await submit()).statusCode).toBe(403)
  })
  it('serves uncached account context with unreserved cash and manually sellable holdings', async () => {
    await submit({ quantity: 8 })
    const response = await app.inject('/orders/context?ticker=AAPL&portfolioId=alice-paper')
    expect(response.statusCode, response.body).toBe(200)
    expect(response.json().data).toMatchObject({ cash: 1000, availableCash: 200, sellableShares: 0, supportedModes: ['immediate'], observation: { price: 100, model: 'daily_close' } })
    expect(response.headers['cache-control']).toBe('private, no-store')
    expect((await app.inject('/orders/context?ticker=AAPL&portfolioId=bob-paper')).statusCode).toBe(404)
  })
  it('settles manual buys and sells once through the worker with consistent FIFO, cash and realized P/L', async () => {
    const [first, concurrent] = await Promise.all([submit(), submit()])
    expect(first.statusCode, first.body).toBe(201)
    expect(concurrent.json().data.id).toBe(first.json().data.id)
    await worker.runOnce()
    let bought = await h.db.execution.findUnique({ where: { id: first.json().data.id } })
    expect(bought).toMatchObject({ status: 'filled', filledPrice: 100, filledQuantity: 2, sourceType: 'MANUAL' })
    expect(await h.db.portfolioCapitalReservation.findMany({ where: { status: 'active' } })).toHaveLength(0)
    await worker.runOnce()
    expect(await h.db.execution.findMany({})).toHaveLength(1)
    vi.setSystemTime(new Date('2026-11-30T15:01:00Z'))
    h.price = 120
    const sell = await submit({ direction: 'sell', quantity: 1, price: 120, requestId: 'sell-lifecycle-12345' })
    expect(sell.statusCode, sell.body).toBe(201)
    await worker.runOnce()
    const sold = await h.db.execution.findUnique({ where: { id: sell.json().data.id } })
    expect(sold).toMatchObject({ status: 'filled', filledPrice: 120, filledQuantity: 1, pnl: 20 })
    const value = await valuePortfolio('alice', { portfolioId: 'alice-paper', prismaClient: h.db, engine: engineClient })
    expect(value).toMatchObject({ cash: 920, equity: 1040, realizedPnl: 20, unrealizedPnl: 20, fillCount: 2 })
    expect(value.positions[0]).toMatchObject({ quantity: 1, avgPrice: 100, costBasis: 100 })
    const provider = await resolveExecutionProviderForPortfolio({ userId: 'alice', portfolioId: 'alice-paper', prismaClient: h.db, engine: engineClient })
    const account = await provider.getAccount()
    expect(account.cash).toBe(value.cash)
    expect(account.equity).toBe(value.equity)
    expect(account.positions[0]).toMatchObject({ qty: '1', avg_entry_price: 100 })
    const context = (await app.inject('/orders/context?ticker=AAPL&portfolioId=alice-paper')).json().data
    expect(context).toMatchObject({ cash: 920, availableCash: 920, sellableShares: 1 })
    const retry = await submit({ direction: 'sell', quantity: 1, price: 120, requestId: 'sell-lifecycle-12345' })
    expect(retry.json().data.id).toBe(sold.id)
    expect(await h.db.execution.findMany({})).toHaveLength(2)
  })
  it('keeps a manual sell in its own FIFO lot and isolates valuation across portfolios', async () => {
    const base = { userId: 'alice', portfolioId: 'alice-paper', ticker: 'AAPL', status: 'filled', filledQuantity: 1, quantity: 1 }
    const fills = [
      { ...base, id: 'agent-buy', direction: 'buy', botId: 'agent', origin: 'bot', filledPrice: 50, filledAt: new Date('2026-11-27T15:00:00Z') },
      { ...base, id: 'manual-buy', direction: 'buy', botId: null, origin: 'manual', filledPrice: 100, filledAt: new Date('2026-11-30T14:00:00Z') },
      { ...base, id: 'manual-sell', direction: 'sell', botId: null, origin: 'manual', filledPrice: 120, filledAt: new Date('2026-11-30T15:00:00Z') }
    ]
    for (const data of fills) await h.db.execution.create({ data })
    await h.db.execution.create({ data: { ...base, id: 'other-account', portfolioId: 'other-paper', direction: 'buy', filledPrice: 300, brokerOrderId: 'simdaily_2026-11-30_other', filledAt: new Date() } })
    const value = await valuePortfolio('alice', { portfolioId: 'alice-paper', prismaClient: h.db, engine: engineClient })
    expect(value).toMatchObject({ cash: 970, fillCount: 3, realizedPnl: 20 })
    expect(value.positions[0]).toMatchObject({ quantity: 1, costBasis: 50, avgPrice: 50 })
    expect((await submit({ direction: 'sell', quantity: 1, requestId: 'cannot-sell-agent-12345' })).statusCode).toBe(409)
    await expect(valuePortfolio('bob', { portfolioId: 'alice-paper', prismaClient: h.db })).rejects.toMatchObject({ statusCode: 404 })
  })
  it('does not replenish a zero-cash account and releases cancelled reservations', async () => {
    const order = await submit()
    expect((await app.inject({ method: 'POST', url: `/executions/${order.json().data.id}/cancel` })).statusCode).toBe(200)
    const context = (await app.inject('/orders/context?ticker=AAPL&portfolioId=alice-paper')).json().data
    expect(context.availableCash).toBe(1000)
    await h.db.portfolio.update({ where: { id: 'alice-paper' }, data: { cashBalance: 0 } })
    expect((await submit({ requestId: 'zero-cash-12345678' })).statusCode).toBe(409)
    expect((await app.inject('/orders/context?ticker=AAPL&portfolioId=alice-paper')).json().data.availableCash).toBe(0)
  })
  it('refuses revised simulation prices after admission rather than overspending reserved cash', async () => {
    const order = await submit()
    h.price = 500
    await worker.runOnce()
    const recorded = await h.db.execution.findUnique({ where: { id: order.json().data.id } })
    expect(recorded.status).toBe('cancelled')
    expect(recorded.filledQuantity).toBeNull()
    expect(await h.db.portfolioCapitalReservation.findMany({ where: { status: 'active' } })).toHaveLength(0)
  })
  it('defaults to internal paper even with a connected broker and retains partial fills after cancellation', async () => {
    await h.db.brokerAccount.create({ data: { id: 'broker', userId: 'alice', paper: true } })
    const defaultContext = (await app.inject('/orders/context?ticker=AAPL')).json().data
    expect(defaultContext.portfolio.environment).toBe('internal_sim')
    expect(defaultContext.portfolio.id).not.toBe('broker')
    await h.db.execution.create({ data: { id: 'partial', userId: 'alice', portfolioId: 'alice-paper', ticker: 'AAPL', origin: 'manual', direction: 'buy', quantity: 10, filledQuantity: 2, filledPrice: 100, fees: 1, commission: 1, status: 'cancelled', filledAt: new Date() } })
    const value = await valuePortfolio('alice', { portfolioId: 'alice-paper', prismaClient: h.db, engine: engineClient })
    expect(value).toMatchObject({ cash: 798, availableCash: 798, fillCount: 1 })
    expect(value.positions[0].quantity).toBe(2)
    expect((await app.inject('/orders/context?ticker=AAPL&portfolioId=alice-paper')).json().data.sellableShares).toBe(2)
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
