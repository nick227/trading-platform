import { settleDailySimulation } from '../support/settleDailySimulation.js'
/**
 * paper_daily simulator (SIM_REPLAY_SESSION=latest): the session is Alpha Engine's latest
 * daily close, so it advances every trading day. A bot acts at most once per symbol per
 * session and awaits eligible completed evidence for a later opening.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import http from 'node:http'
import request from 'supertest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../../worker/src/db/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/services/metricsService.js', () => ({ default: { processExecutionFill: async () => {} } }))
vi.mock('../../../worker/src/logger.js', () => ({ log: { info() {}, warn() {}, error() {}, debug() {} } }))
vi.mock('../../../worker/src/market/dataStream.js', () => ({ subscribe() {}, unsubscribe() {} }))
vi.mock('../../../worker/src/risk/riskManagement.js', () => ({ riskManager: { evaluateExecutionRisk: async () => ({ approved: true, decision: 'approve', riskScore: 0.1 }) } }))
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
  setSession(DAY1, 540.25, { at: '2026-11-20T23:00:00Z' })
  setMarketOpenState(true)
  Object.assign(worker.orderWorkerConfig, { sleep: async () => {}, now: () => new Date(), fillTimeoutMs: 0, fillPollIntervalMs: 0, reconcileIntervalMs: 0, notFoundGraceMs: 60_000, stuckAfterMs: 120_000, cancelPollMs: 0, maxAttempts: 3 })
  eligibilityConfig.maxPriceAgeMs = 5 * 60_000
  await h.db.user.create({ data: { id: 'usr_a', email: 'a@example.test', riskSettings: null, subscription: { status: 'ACTIVE' } } })
  await h.db.portfolio.create({ data: { id: 'por_a', userId: 'usr_a', environment: 'internal_sim', cashBalance: 100000 } })
  await h.db.bot.create({ data: { id: 'bot_p', userId: 'usr_a', portfolioId: 'por_a', name: 'P', enabled: true, botType: 'rule_based',
    config: { direction: 'buy', tickers: ['SPY'], capitalMode: 'allocated', allocatedAmount: 10_000, maxOrderNotional: 1_000 } } })
  await h.db.botRule.create({ data: { id: 'rule_pt', botId: 'bot_p', name: 'Price', type: 'price_threshold', config: { operator: 'above', price: 100 } } })
})

const bot = async () => ({ ...(await h.db.bot.findUnique({ where: { id: 'bot_p' } })), rules: await h.db.botRule.findMany({ where: { botId: 'bot_p' } }) })
const tick = async () => replayTick({ resolveSession: () => currentSimSession(), onTick: async (t) => engine.evaluateBot(await bot(), t) })
async function drain() { for (let i = 0; i < 20; i++) if (!(await worker.runOnce())) return }
const orders = () => h.db.execution.findMany({ where: { botId: 'bot_p' }, orderBy: { createdAt: 'asc' } })

describe('paper_daily simulator', () => {
  it('is enabled by SIM_REPLAY_SESSION=latest and resolves the latest close', async () => {
    expect(simulationConfig()).toMatchObject({ enabled: true, mode: 'paper_daily', session: null })
    expect(await currentSimSession()).toBe(DAY1)
    expect(simulationConfig({ SIM_REPLAY_SESSION: 'latest' }).enabled).toBe(false) // still needs BROKER_MODE=simulated
  })

  it('admits once per signal session and confirms only a later opening', async () => {
    await tick(); await drain()
    expect((await orders())[0].status).toBe('queued')
    await settleDailySimulation(h.db, (await orders())[0], 541)
    await tick(); await tick(); await drain() // same signal session: no more orders
    const [o, ...rest] = await orders()
    expect(rest).toHaveLength(0)
    expect(o).toMatchObject({ simSession: DAY1, simulationEligibleSession: DAY2, status: 'filled', filledPrice: 541 })
    expect(o.simulationObservationId).toMatch(/^simobs_/)
    const skips = await h.db.botEvent.findMany({ where: { botId: 'bot_p', type: 'execution_skipped' } })
    expect(skips.some((e) => e.metadata?.reason === 'acted_this_session')).toBe(true)
  })

  it('a pending order blocks another submission even with a cooldown rule', async () => {
    // Own bot id: the engine's in-memory cooldown and log-dedupe caches are keyed by bot.
    await h.db.bot.create({ data: { id: 'bot_cd', userId: 'usr_a', portfolioId: 'por_a', name: 'CD', enabled: true, botType: 'rule_based',
      config: { direction: 'buy', tickers: ['SPY'], capitalMode: 'allocated', allocatedAmount: 10_000, maxOrderNotional: 1_000 } } })
    await h.db.botRule.create({ data: { id: 'rule_cd_pt', botId: 'bot_cd', name: 'Price', type: 'price_threshold', config: { operator: 'above', price: 100 } } })
    await h.db.botRule.create({ data: { id: 'rule_cd', botId: 'bot_cd', name: 'Cooldown', type: 'cooldown', config: { windowMs: 3_600_000 } } })
    const cd = async () => ({ ...(await h.db.bot.findUnique({ where: { id: 'bot_cd' } })), rules: await h.db.botRule.findMany({ where: { botId: 'bot_cd' } }) })
    const tickCd = () => replayTick({ resolveSession: () => currentSimSession(), onTick: async (t) => engine.evaluateBot(await cd(), t) })
    await tickCd(); await drain()
    expect(await h.db.execution.count({ where: { botId: 'bot_cd', status: 'queued' } })).toBe(1)
    await tickCd()
    const skips = (await h.db.botEvent.findMany({ where: { botId: 'bot_cd', type: 'execution_skipped' } })).map((e) => e.metadata?.reason)
    expect(skips).toContain('inflight_exists')
    expect(skips).not.toContain('cooldown_active')
    // Repeated pending checks never create another order.
    for (let i = 0; i < 5; i++) { vi.setSystemTime(new Date(Date.now() + 5 * 60_000)); await tickCd() }
    expect(await h.db.execution.count({ where: { botId: 'bot_cd' } })).toBe(1)
  })

  it('admits each new signal session for a later opening with distinct event prices', async () => {
    await tick(); await settleDailySimulation(h.db, (await orders())[0], 541)
    setSession(DAY2, 551.5, { at: '2026-11-23T23:00:00Z' })
    await tick(); await settleDailySimulation(h.db, (await orders()).at(-1), 552)
    const os = await orders()
    expect(os.map((o) => [o.simSession, o.filledPrice])).toEqual([[DAY1, 541], [DAY2, 552]])
    const acct = await simulatedAccount('usr_a')
    expect(acct).toMatchObject({ simulated: true, mode: 'paper_daily' })
    expect(Number(acct.positions.find((p) => p.symbol === 'SPY').qty)).toBe(os.reduce((s, o) => s + o.filledQuantity, 0))
  })

  it('does not fill from either the decision close or a later cached close', async () => {
    await tick() // decided on DAY1
    setSession(DAY2, 551.5, { at: '2026-11-20T23:01:00Z' }) // a newer close lands a minute later
    await drain()
    const [o] = await orders()
    expect(o).toMatchObject({ simSession: DAY1, status: 'queued', filledPrice: null })
  })

  it('a refusal also uses up the session: no retry until the next close', async () => {
    await h.db.execution.create({ data: { id: 'exe_ref', userId: 'usr_a', portfolioId: 'por_a', botId: 'bot_p', ticker: 'SPY', direction: 'buy', quantity: 1, price: 540.25,
      status: 'refused', refusalReason: 'max_daily_notional', simSession: DAY1, fees: 0, commission: 0, origin: 'bot', createdAt: new Date(Date.now() - 20 * 60_000) } })
    await tick(); await drain()
    expect((await orders()).map((o) => o.id)).toEqual(['exe_ref'])
  })

  it('fails closed: stale market data or a symbol without the current close is never traded', async () => {
    vi.setSystemTime(new Date('2026-11-30T23:00:00Z')); resetSimSessionCache() // latest close DAY1 is 10 days old
    await expect(currentSimSession()).rejects.toMatchObject({ code: 'SIM_STALE_SESSION' })
    await tick(); await drain()
    expect(await orders()).toHaveLength(0)

    // Reference session is current, but this bot's symbol only has an older close.
    setSession(DAY2, 551.5, { at: '2026-11-23T23:00:00Z' })
    await h.db.bot.update({ where: { id: 'bot_p' }, data: { config: { direction: 'buy', tickers: ['XYZ'], capitalMode: 'allocated', allocatedAmount: 10_000, maxOrderNotional: 1_000 } } })
    ae.latest.XYZ = { session: DAY1, close: 10 }; ae.closes.XYZ = { [DAY1]: 10 }
    await tick(); await drain()
    expect(await orders()).toHaveLength(0)
  })

  it('reports the mode and current session to the app', async () => {
    const res = await request(app.server).get('/api/account/broker-credentials').set({ Authorization: `Bearer ${token}` })
    expect(res.body).toMatchObject({ simulated: true, mode: 'paper_daily', session: DAY1 })
  })
})

describe('worker schema gate (deploy-order safety)', () => {
  it('waits while columns are missing, then starts', async () => {
    let calls = 0
    const client = new Proxy({}, { get: () => ({ findFirst: async () => { calls++; if (calls <= 2) throw Object.assign(new Error('The column `Execution.simSession` does not exist'), { code: 'P2022' }); return null } }) })
    const sleeps = []
    expect(await waitForSchema({ client, sleep: async (ms) => { sleeps.push(ms) }, intervalMs: 5 })).toBe(true)
    expect(sleeps).toEqual([5, 5])
  })

  it('rethrows other errors, and gives up after the timeout', async () => {
    const boom = new Proxy({}, { get: () => ({ findFirst: async () => { throw Object.assign(new Error('connection refused'), { code: 'P1001' }) } }) })
    await expect(waitForSchema({ client: boom, sleep: async () => {} })).rejects.toMatchObject({ code: 'P1001' })
    let t = 0
    const missing = new Proxy({}, { get: () => ({ findFirst: async () => { throw Object.assign(new Error('missing'), { code: 'P2022' }) } }) })
    await expect(waitForSchema({ client: missing, sleep: async () => {}, timeoutMs: 10, now: () => (t += 6) })).rejects.toMatchObject({ code: 'P2022' })
  })
})

describe('paper_daily tradable symbols (server is authoritative)', () => {
  it('rejects symbols without a fresh daily close, inline on tickers; exposes the list to the app', async () => {
    const as = { Authorization: `Bearer ${token}` }
    const bad = await request(app.server).post('/api/bots/configuration').set(as).send({ portfolioId: 'por_a', name: 'x', config: { tickers: ['SPY', 'TSLA'] } })
    expect(bad.status).toBe(400)
    expect(bad.body.error).toMatchObject({ code: 'INVALID_CONFIG', field: 'tickers' })
    expect(bad.body.error.message).toMatch(/^TSLA isn’t available in paper trading\. Choose from SPY, QQQ/)
    const ok = await request(app.server).post('/api/bots/configuration').set(as).send({ portfolioId: 'por_a', name: 'y', config: { tickers: ['spy', 'msft'] } })
    expect(ok.status).toBe(201)
    const st = await request(app.server).get('/api/account/broker-credentials').set(as)
    expect(st.body.tradableSymbols).toEqual(['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'JPM', 'XOM', 'META'])
  })
})

describe('legacy historical same-close results stay distinct from operational simulation', () => {
  it('preserves historical same-close results without treating operational submissions as fills', async () => {
    const { runBacktest } = await import('../../../worker/src/backtest/historicalRunner.js')
    // Five sessions; the bot buys above 100 with 10,000 capital and 1,000 per order → 1 share/session
    // at ~540 until... capital is never hit here, so it buys once per session (paper_daily limit).
    const sessions = [['2026-11-20', 540.25], ['2026-11-23', 545.1], ['2026-11-24', 98.5], ['2026-11-25', 550.75], ['2026-11-26', 552]]
    for (const [d, c] of sessions) {
      setSession(d, c, { at: `${d}T23:00:00Z` })
      await tick(); await drain()
    }
    const live = (await orders()).filter((o) => o.status === 'filled').map((o) => ({ session: o.simSession, side: o.direction, quantity: o.filledQuantity, price: o.filledPrice }))

    // Same bars for the runner: 20 earlier sessions supply the liquidity average (volume 2e6),
    // and each traded session has volume 3e6 — what the mocked Alpha Engine reports live.
    const prior = []
    for (let t = Date.UTC(2026, 10, 19); prior.length < 20; t -= 86_400_000) { const d = new Date(t); if (d.getUTCDay() % 6) prior.unshift(d.toISOString().slice(0, 10)) }
    const bars = [...prior.map((d) => [d, 500, 501, 499, 500, 2e6]), ...sessions.map(([d, c]) => [d, c, c, c, c, 3e6])]
    const b = await bot()
    const hist = await runBacktest({ bot: { id: b.id, config: b.config, rules: b.rules }, symbols: ['SPY'], start: sessions[0][0], end: sessions.at(-1)[0],
      executionModel: 'same_close', startingCash: 100_000, data: { bars: { SPY: bars }, calendar: bars.map((x) => x[0]), regimes: {}, unusable: [] } })
    const historical = hist.trades.map((t) => ({ session: t.session, side: t.side, quantity: t.quantity, price: t.price }))

    expect(live).toEqual([])
    expect(historical.map(o => o.session)).toEqual(['2026-11-20', '2026-11-23', '2026-11-25', '2026-11-26'])
    expect((await orders()).every(o => o.simulationContractVersion === 1)).toBe(true)
  })
})
