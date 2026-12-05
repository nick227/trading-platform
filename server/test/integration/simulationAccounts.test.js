import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

const h = vi.hoisted(() => ({ db: null, prices: {}, calls: [] }))
vi.mock('../../../worker/src/db/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/clients/engine.js', () => ({ engineClient: {
  getSessionClose: async (ticker, session) => {
    h.calls.push({ ticker, session })
    await Promise.resolve()
    const close = h.prices[session]
    if (!close) throw new Error('missing session')
    return { ticker, session, close }
  },
  getHistory: async () => ({ points: [{ t: '2026-11-19', c: 100 }, { t: '2026-11-20', c: 200 }, { t: '2026-11-23', c: 999 }] }),
  locateResearchPrediction: async (ticker, tenant, context) => { h.calls.push({ research: ticker, ...context }); return null },
} }))
vi.mock('../../src/services/metricsService.js', () => ({ default: { processExecutionFill: async () => {} } }))
vi.mock('../../../worker/src/logger.js', () => ({ log: { info() {}, warn() {}, error() {}, debug() {} } }))
vi.mock('../../../worker/src/market/dataStream.js', () => ({ subscribe() {}, unsubscribe() {} }))
vi.mock('../../../worker/src/risk/riskManagement.js', () => ({ riskManager: { evaluateExecutionRisk: async () => ({ approved: true, decision: 'approve', riskScore: 0.1 }) } }))
vi.mock('../../../worker/src/broker/alpacaClient.js', async (orig) => ({ ...(await orig()), AlpacaClient: class { constructor() { throw new Error('Alpaca must not be constructed') } } }))

const { createSimulationAccount, simulationConfigForUser, withSimulation, currentSimulation } = await import('../../src/services/simulationService.js')
const { valuePortfolio, valueHistory } = await import('../../src/services/portfolioValuationService.js')
const { activateEmergencyStop } = await import('../../src/services/emergencyStopService.js')
const { getBrokerClient } = await import('../../../worker/src/broker/clientCache.js')
const { clearSimulatedBrokers, SimulatedBroker } = await import('../../../worker/src/broker/simulatedBroker.js')
const { replayTick, replayAccountsTick } = await import('../../../worker/src/market/replayFeed.js')
const { priceCache } = await import('../../../worker/src/market/priceCache.js')
const engine = await import('../../../worker/src/engine/botEngine.js')
const worker = await import('../../../worker/src/queues/orderWorker.js')
const { default: createApp } = await import('../../src/loaders/fastify.js')
const { default: accountRoutes } = await import('../../src/routes/account.js')
const { symbolResearch } = await import('../../src/routes/researchRoutes.js')
let app

beforeEach(async () => {
  vi.stubEnv('BROKER_MODE', 'simulated')
  vi.stubEnv('SIM_REPLAY_SESSION', '') // no global replay configuration
  vi.stubEnv('SIM_STARTING_CASH', '999999')
  h.db = createMemoryPrisma(); h.prices = { '2026-11-19': 100, '2026-11-20': 200 }; h.calls = []
  clearSimulatedBrokers(); engine.stopBotEngine(); engine.inflightMap.clear()
  worker.setInflightMap(engine.inflightMap)
  Object.assign(worker.orderWorkerConfig, { sleep: async () => {}, now: () => new Date(), fillTimeoutMs: 0, reconcileIntervalMs: 0 })
  for (const userId of ['a', 'b']) {
    await h.db.user.create({ data: { id: userId, email: `${userId}@example.test`, riskSettings: {}, subscription: { status: 'ACTIVE' } } })
    await h.db.portfolio.create({ data: { id: `p_${userId}`, userId } })
  }
})
afterEach(async () => { if (app) { await app.close(); app = null }; vi.unstubAllEnvs() })
async function configure() {
  await createSimulationAccount('a', { session: '2026-11-19', startingCash: 1000 })
  await createSimulationAccount('b', { session: '2026-11-20', startingCash: 5000 })
}
async function bot(userId, maxOrderNotional = 200) {
  return h.db.bot.create({ data: { id: `bot_${userId}`, userId, portfolioId: `p_${userId}`, botType: 'rule_based', rules: [{ id: 'market', type: 'market_hours', config: {} }],
    config: { direction: 'buy', tickers: ['SPY'], capitalMode: 'allocated', allocatedAmount: 1000, maxOrderNotional } } })
}
async function tick(b) {
  const config = await simulationConfigForUser(b.userId)
  return withSimulation(config, () => replayTick({ session: config.session, userId: b.userId, onTick: () => engine.evaluateBot(b, 'SPY') }))
}
async function drain() { for (let i = 0; i < 10; i++) if (!(await worker.runOnce())) break }
async function queued(userId, id, qty = 1) {
  return h.db.execution.create({ data: { id, userId, portfolioId: `p_${userId}`, clientOrderId: `tp_${id}`, ticker: 'SPY', direction: 'buy', quantity: qty, price: 100, status: 'processing' } })
}

describe('independent simulation accounts', () => {
  it('runs the same ticker in two concurrent replay sessions with independent prices and balances', async () => {
    await configure()
    const a = await bot('a', 100), b = await bot('b', 200)
    await Promise.all([tick(a), tick(b)])
    await drain()
    const fills = await h.db.execution.findMany({ where: { status: 'filled' } })
    expect(fills).toHaveLength(2)
    expect(fills.find((e) => e.userId === 'a')).toMatchObject({ price: 100, filledPrice: 100, quantity: 1 })
    expect(fills.find((e) => e.userId === 'b')).toMatchObject({ price: 200, filledPrice: 200, quantity: 1 })
    expect(await valuePortfolio('a')).toMatchObject({ cash: 900, equity: 1000, pricesAsOf: '2026-11-19' })
    expect(await valuePortfolio('b')).toMatchObject({ cash: 4800, equity: 5000, pricesAsOf: '2026-11-20' })
    expect(priceCache.get('SPY')).toBeNull() // replay prices never enter the global live cache
    expect(currentSimulation()).toBeNull()
    const history = await valueHistory('a')
    expect(history.points.every((p) => p.date <= '2026-11-19')).toBe(true)
    for (const u of ['a', 'b']) await symbolResearch('SPY', { config: await simulationConfigForUser(u) })
    expect(h.calls.filter((c) => c.research).map((c) => c.session)).toEqual(['2026-11-19', '2026-11-20'])
  })

  it('stopping one owner leaves the other eligible; restart restores each saved session and cash', async () => {
    await configure()
    const a = await bot('a'), b = await bot('b')
    await activateEmergencyStop('a', 'test')
    await Promise.all([tick(a), tick(b)]); await drain()
    expect(await h.db.execution.count({ where: { userId: 'a' } })).toBe(0)
    expect(await h.db.execution.count({ where: { userId: 'b', status: 'filled' } })).toBe(1)
    clearSimulatedBrokers(); engine.stopBotEngine()
    vi.stubEnv('SIM_REPLAY_SESSION', '2000-01-01'); vi.stubEnv('SIM_STARTING_CASH', '1')
    expect(await (await getBrokerClient('a')).getAccount()).toMatchObject({ session: '2026-11-19', cash: 1000 })
    expect(await (await getBrokerClient('b')).getAccount()).toMatchObject({ session: '2026-11-20', cash: 4800 })
  })

  it('a missing session price stops only that owner’s evaluation', async () => {
    await configure(); const a = await bot('a'), b = await bot('b')
    delete h.prices['2026-11-19']
    await replayAccountsTick({ onTick: () => engine.evaluateBot(currentSimulation().userId === 'a' ? a : b, 'SPY') })
    await drain()
    expect(await h.db.execution.count({ where: { userId: 'a' } })).toBe(0)
    expect(await h.db.execution.count({ where: { userId: 'b', status: 'filled' } })).toBe(1)
  })

  it('persists acceptance before the worker can crash and reconciles from a fresh broker instance', async () => {
    await configure(); const e = await queued('a', 'crash')
    const broker = await getBrokerClient('a')
    const order = await broker.submitOrder({ ticker: 'SPY', side: 'buy', qty: 1, clientOrderId: e.clientOrderId })
    clearSimulatedBrokers()
    const restarted = await getBrokerClient('a')
    expect(await restarted.getOrderByClientOrderId(e.clientOrderId)).toMatchObject({ alpacaOrderId: order.alpacaOrderId, filledQty: 1, filledAvgPrice: 100 })
    await expect(restarted.submitOrder({ ticker: 'SPY', side: 'buy', qty: 1, clientOrderId: e.clientOrderId })).rejects.toThrow()
    expect((await restarted.getAccount()).cash).toBe(900)
    expect(await (await getBrokerClient('b')).getOrderByClientOrderId(e.clientOrderId)).toBeNull()
  })

  it('serializes competing fills against one balance, without consuming another owner’s cash', async () => {
    await configure(); await queued('a', 'one', 6); await queued('a', 'two', 6)
    const config = await simulationConfigForUser('a')
    const brokers = [new SimulatedBroker('a', { config }), new SimulatedBroker('a', { config })]
    const outcomes = await Promise.allSettled(brokers.map((b, i) => b.submitOrder({ ticker: 'SPY', side: 'buy', qty: 6, clientOrderId: i ? 'tp_two' : 'tp_one' })))
    expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect((await brokers[0].getAccount()).cash).toBe(400)
    expect((await (await getBrokerClient('b')).getAccount()).cash).toBe(5000)
  })

  it('enforces each bot’s configured order limit independently', async () => {
    await configure(); await bot('a', 50); await bot('b', 500)
    for (const u of ['a', 'b']) await h.db.execution.create({ data: { id: `limit_${u}`, userId: u, portfolioId: `p_${u}`, botId: `bot_${u}`, clientOrderId: `tp_limit_${u}`, ticker: 'SPY', direction: 'buy', quantity: 1, price: u === 'a' ? 100 : 200 } })
    await drain()
    expect(await h.db.execution.findUnique({ where: { id: 'limit_a' } })).toMatchObject({ status: 'cancelled', cancelReason: 'refused:max_order_value' })
    expect(await h.db.execution.findUnique({ where: { id: 'limit_b' } })).toMatchObject({ status: 'filled', filledPrice: 200 })
  })

  it('uses each account’s persisted risk limits for simulated fills', async () => {
    await createSimulationAccount('a', { session: '2026-11-19', startingCash: 1000, riskLimits: { maxOrderNotional: 50 } })
    await createSimulationAccount('b', { session: '2026-11-20', startingCash: 5000, riskLimits: { maxSessionNotional: 300 } })
    await queued('a', 'risk_a'); await queued('b', 'risk_b'); await queued('b', 'risk_b2')
    await expect((await getBrokerClient('a')).submitOrder({ ticker: 'SPY', side: 'buy', qty: 1, clientOrderId: 'tp_risk_a' })).rejects.toThrow(/max_order_notional/)
    await (await getBrokerClient('b')).submitOrder({ ticker: 'SPY', side: 'buy', qty: 1, clientOrderId: 'tp_risk_b' })
    await expect((await getBrokerClient('b')).submitOrder({ ticker: 'SPY', side: 'buy', qty: 1, clientOrderId: 'tp_risk_b2' })).rejects.toThrow(/max_session_notional/)
  })

  it('never falls through to Alpaca for a persisted simulation account when the deployment mode changes', async () => {
    await configure()
    vi.stubEnv('BROKER_MODE', 'paper')
    expect(await getBrokerClient('a')).toBeNull()
    expect(await simulationConfigForUser('a')).toMatchObject({ requested: true, enabled: false, accountId: 'a' })
  })

  it('authenticates configuration, derives ownership from the session, and forbids reinterpretation', async () => {
    app = await createApp(); await app.register(accountRoutes, { prefix: '/api/account' }); await app.ready()
    const headers = { authorization: `Bearer ${app.jwt.sign({ sub: 'a' })}` }
    expect((await app.inject({ method: 'GET', url: '/api/account/simulation' })).statusCode).toBe(401)
    const post = (payload) => app.inject({ method: 'POST', url: '/api/account/simulation', headers, payload })
    expect((await post({ session: '2026-02-30', startingCash: 1000 })).statusCode).toBe(400)
    expect((await post({ session: '2026-11-19', startingCash: 10.123 })).statusCode).toBe(400)
    expect((await post({ session: '2026-11-19', startingCash: 1000 })).statusCode).toBe(201)
    expect((await post({ session: '2026-11-19', startingCash: 1000 })).statusCode).toBe(201)
    expect((await post({ session: '2026-11-20', startingCash: 1000 })).statusCode).toBe(409)
    const config = (await app.inject({ method: 'GET', url: '/api/account/simulation', headers })).json()
    expect(config).toMatchObject({ userId: 'a', session: '2026-11-19', startingCash: 1000, persisted: true })
    expect(await h.db.simulationAccount.findUnique({ where: { userId: 'b' } })).toBeNull()
    const bheaders = { authorization: `Bearer ${app.jwt.sign({ sub: 'b' })}` }
    const bview = (await app.inject({ method: 'GET', url: '/api/account/simulation', headers: bheaders })).json()
    expect(bview).toMatchObject({ enabled: false, userId: 'b' })
  })
})
