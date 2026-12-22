import { settleDailySimulation } from '../support/settleDailySimulation.js'
/**
 * Rule-bot sizing within the account's own limits, and risk decisions vs. operational failures,
 * on the paper_daily simulator harness. Based on paperDaily.test.js.
 * paper_daily simulator (SIM_REPLAY_SESSION=latest): the session is Alpha Engine's latest
 * daily close, so it advances every trading day. A bot acts at most once per symbol per
 * session and awaits eligible completed evidence for a later opening.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import http from 'node:http'
import request from 'supertest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

const h = vi.hoisted(() => ({ db: null, equity: 100000, risk: null, requests: [] }))
vi.mock('../../../worker/src/db/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/services/metricsService.js', () => ({ default: { processExecutionFill: async () => {} } }))
vi.mock('../../../worker/src/logger.js', () => ({ log: { info() {}, warn() {}, error() {}, debug() {} } }))
vi.mock('../../../worker/src/market/dataStream.js', () => ({ subscribe() {}, unsubscribe() {} }))
// The gate is stubbed (h.risk); sizing uses the real shared rule on a stubbed equity (h.equity).
vi.mock('../../../worker/src/risk/riskManagement.js', async () => {
  const core = await import('../../../worker/src/risk/riskCore.js')
  return { riskManager: {
    evaluateExecutionRisk: async (req) => { h.requests.push(req); return h.risk },
    orderNotionalLimit: async (_portfolioId, stop) => ({ ...core.orderNotionalLimit({ equity: h.equity, stopLossPct: stop }), settings: core.DEFAULT_RISK_SETTINGS })
  } }
})
vi.mock('../../../worker/src/broker/alpacaClient.js', async (orig) => {
  const real = await orig()
  return { ...real, AlpacaClient: class { constructor() { throw new Error('Alpaca must never be constructed in simulator mode') } } }
})

const KEY = 'test-internal-key'
// latest[t] = the newest close Alpha Engine has; closes[t][session] = that session's close.
const ae = { latest: {}, closes: {} }
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  const send = (s, b) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)) }
  if (req.headers['x-internal-key'] !== KEY) return send(401, {})
  if (url.pathname === '/api/market/session-close') {
    const t = url.searchParams.get('ticker'); const s = url.searchParams.get('session')
    const c = s ? (ae.closes[t]?.[s] != null ? { session: s, close: ae.closes[t][s] } : null) : ae.latest[t]
    return c ? send(200, { ticker: t, session: c.session, close: c.close, volume: 3e6, avgVolume20: 2e6, timeframe: '1d', source: 'alpha-engine price_bars' }) : send(404, {})
  }
  if (url.pathname === '/api/research/latest') return send(200, { found: false, reason: 'no_accepted_publication' })
  send(404, {})
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
Object.assign(process.env, {
  ENGINE_URL: `http://127.0.0.1:${server.address().port}`, INTERNAL_READ_KEY: KEY, RESEARCH_INDEX_TTL_MS: '0',
  BROKER_MODE: 'simulated', SIM_REPLAY_SESSION: 'latest', SIM_STARTING_CASH: '100000',
})

const { clearSimulatedBrokers } = await import('../../../worker/src/broker/simulatedBroker.js')
const engine = await import('../../../worker/src/engine/botEngine.js')
const worker = await import('../../../worker/src/queues/orderWorker.js')
const { eligibilityConfig } = await import('../../../worker/src/risk/orderEligibility.js')
const { replayTick, resetReplayCloseCache } = await import('../../../worker/src/market/replayFeed.js')
const { setMarketOpenState } = await import('../../../worker/src/market/calendar.js')
const { simulationConfig, currentSimSession, resetSimSessionCache, simulatedAccount } = await import('../../src/services/simulationService.js')
const { waitForSchema } = await import('../../../worker/src/db/schemaGate.js')
const { default: createApp } = await import('../../src/loaders/fastify.js')
const { default: registerRoutes } = await import('../../src/loaders/routes.js')

let app, token
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T23:00:00Z') })
  h.db = createMemoryPrisma()
  app = await createApp(); await registerRoutes(app); await app.ready()
  token = app.jwt.sign({ sub: 'usr_a', sid: 'fixture:' + 'usr_a' })
})
afterAll(async () => { vi.useRealTimers(); await app.close(); await new Promise((r) => server.close(r)) })

const DAY1 = '2026-11-20', DAY2 = '2026-11-23'
function setSession(session, close, { at } = {}) {
  ae.latest.SPY = { session, close }
  ae.closes.SPY = { ...(ae.closes.SPY ?? {}), [session]: close }
  resetSimSessionCache()
  if (at) vi.setSystemTime(new Date(at))
}

beforeEach(async () => {
  resetReplayCloseCache() // fixtures rewrite a session's bar between tests
  h.db.reset()
  clearSimulatedBrokers()
  engine.stopBotEngine()
  engine.inflightMap.clear()
  worker.setInflightMap(engine.inflightMap)
  ae.latest = {}; ae.closes = {}
  setSession(DAY1, 728.08, { at: '2026-11-20T23:00:00Z' })
  h.equity = 100000; h.requests = []
  h.risk = { approved: true, decision: 'approve', riskScore: 0.1 }
  setMarketOpenState(true)
  Object.assign(worker.orderWorkerConfig, { sleep: async () => {}, now: () => new Date(), fillTimeoutMs: 0, fillPollIntervalMs: 0, reconcileIntervalMs: 0, notFoundGraceMs: 60_000, stuckAfterMs: 120_000, cancelPollMs: 0, maxAttempts: 3 })
  eligibilityConfig.maxPriceAgeMs = 5 * 60_000
  await h.db.user.create({ data: { id: 'usr_a', email: 'a@example.test', riskSettings: null, subscription: { status: 'ACTIVE' } } })
  await h.db.portfolio.create({ data: { id: 'por_a', userId: 'usr_a', environment: 'internal_sim', cashBalance: 100000 } })
  await h.db.bot.create({ data: { id: 'bot_p', userId: 'usr_a', portfolioId: 'por_a', name: 'P', enabled: true, botType: 'rule_based',
    config: { direction: 'buy', tickers: ['SPY'], capitalMode: 'allocated', allocatedAmount: 10_000, maxOrderNotional: 2_000 } } })
  await h.db.botRule.create({ data: { id: 'rule_pt', botId: 'bot_p', name: 'Price', type: 'price_threshold', config: { operator: 'above', price: 100 } } })
})

const bot = async () => ({ ...(await h.db.bot.findUnique({ where: { id: 'bot_p' } })), rules: await h.db.botRule.findMany({ where: { botId: 'bot_p' } }) })
const tick = async () => replayTick({ resolveSession: () => currentSimSession(), onTick: async (t) => engine.evaluateBot(await bot(), t) })
async function drain() { for (let i = 0; i < 20; i++) if (!(await worker.runOnce())) return }
const orders = () => h.db.execution.findMany({ where: { botId: 'bot_p' }, orderBy: { createdAt: 'asc' } })

const evaluations = () => h.db.botEvaluation.findMany({ where: { botId: 'bot_p' } })

describe('rule-bot sizing and risk labels (paper_daily)', () => {
  it('sizes a buy within the account’s limits instead of sending one the gate must refuse', async () => {
    h.equity = 50000 // 2% per-trade risk, no stop: $1,000 allows one SPY share; the bot is configured for two
    await tick(); await drain()
    const [o] = await orders()
    expect(o).toMatchObject({ ticker: 'SPY', quantity: 1, status: 'queued' })
    expect(h.requests[0].quantity).toBe(1)
  })

  it('records "below one share within its limits" as risk-related inactivity, not an order or a failure', async () => {
    h.equity = 10000 // $200 allowed without a stop; one SPY share is $728.08
    await tick(); await drain()
    expect(await orders()).toHaveLength(0)
    expect(h.requests).toHaveLength(0) // nothing oversized reaches the gate
    const [ev] = await evaluations()
    expect(ev).toMatchObject({ outcome: 'blocked_by_risk', reasonCode: 'below_one_share_within_limits' })
    expect(ev.humanSummary).toBe('One share of SPY ($728.08) is more than its limits allow: 2% risk per trade without a stop allows $200.00 on $10000.00 equity')
    const events = await h.db.botEvent.findMany({ where: { botId: 'bot_p', type: 'execution_blocked_by_risk' } })
    expect(events[0].metadata.reason).toBe('below_one_share_within_limits')
  })

  it('records a risk check that could not compute its inputs as an operational failure, and places nothing', async () => {
    h.risk = { approved: false, decision: 'restrict', reason: 'stress_critical', scores: { stress: { score: 0 } },
      inputsUnavailable: [{ input: 'stress', error: 'no 2026-11-20 close for AAPL' }] }
    await tick(); await drain()
    expect(await orders()).toHaveLength(0)
    const [ev] = await evaluations()
    expect(ev).toMatchObject({ outcome: 'error', reasonCode: 'risk_inputs_unavailable' })
    expect(ev.humanSummary).toBe('Risk check could not run for SPY: stress unavailable (no 2026-11-20 close for AAPL)')
    expect(await h.db.botEvent.findMany({ where: { botId: 'bot_p', type: 'execution_blocked_by_risk' } })).toHaveLength(0)
    expect(await h.db.botEvent.findMany({ where: { botId: 'bot_p', type: 'risk_evaluation_failed' } })).toHaveLength(1)
  })

  it('a real risk decision is still a risk decision', async () => {
    h.risk = { approved: false, decision: 'restrict', reason: 'execution_moderate', failedChecks: [], scores: { execution: { score: 60 } }, inputsUnavailable: [] }
    await tick(); await drain()
    expect(await orders()).toHaveLength(0)
    const [ev] = await evaluations()
    expect(ev).toMatchObject({ outcome: 'blocked_by_risk', reasonCode: 'execution_moderate' })
  })
})
