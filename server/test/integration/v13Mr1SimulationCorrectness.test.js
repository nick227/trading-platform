import http from 'node:http'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { getExpectedCompletedExchangeSession } from '../../src/utils/marketCalendar.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../../worker/src/db/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../../worker/src/logger.js', () => ({ log: { info() {}, warn() {}, error() {}, debug() {} } }))
vi.mock('../../../worker/src/market/dataStream.js', () => ({ subscribe() {}, unsubscribe() {} }))

const KEY = 'v13-mr1-test-key'
const EXPECTED_SESSION = getExpectedCompletedExchangeSession(new Date('2026-12-03T18:00:00Z')) // 2026-12-02
const ae = {
  closeSession: EXPECTED_SESSION,
  closePrice: 732.92,
  volume: 59_930_700,
  avgVolume20: 65_082_405,
  researchError: false,
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x')
  const send = (s, b) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)) }
  if (req.headers['x-internal-key'] !== KEY) return send(401, {})
  if (url.pathname === '/api/market/session-close') {
    const t = url.searchParams.get('ticker')
    return send(200, {
      ticker: t,
      session: ae.closeSession,
      close: ae.closePrice,
      volume: ae.volume,
      avgVolume20: ae.avgVolume20,
      timeframe: '1d',
      source: 'alpha-engine price_bars',
    })
  }
  if (url.pathname === '/api/research/latest') {
    if (ae.researchError) return send(503, { error: 'unavailable' })
    return send(200, { found: false, reason: 'no_accepted_publication' })
  }
  if (url.pathname === '/api/market/regime') {
    return send(200, { regime: 'risk_on' })
  }
  return send(404, {})
})

await new Promise((r) => server.listen(0, '127.0.0.1', r))
Object.assign(process.env, {
  ENGINE_URL: `http://127.0.0.1:${server.address().port}`,
  INTERNAL_READ_KEY: KEY,
  RESEARCH_INDEX_TTL_MS: '0',
  BROKER_MODE: 'simulated',
  SIM_REPLAY_SESSION: 'latest',
  SIM_STARTING_CASH: '100000',
})

const engine = await import('../../../worker/src/engine/botEngine.js')
const { replayTick, resetReplayCloseCache } = await import('../../../worker/src/market/replayFeed.js')
const { setMarketOpenState } = await import('../../../worker/src/market/calendar.js')
const { resetSimSessionCache, currentSimSession, simulationConfig } = await import('../../src/services/simulationService.js')
const { resetCooldownCache } = await import('../../../worker/src/engine/rules/cooldown.js')
const { runAiPaperFleet } = await import('../../src/jobs/aiPaperFleetJob.js')
const { AI_STOCK_TRADER_PLATFORM_BOT_ID, AI_STOCK_TRADER_STRATEGY_ID } = await import('../../src/services/ai/strategies/aiStockTraderStrategy.js')

const NOW_MIDDAY_DEC3 = new Date('2026-12-03T18:00:00Z')

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW_MIDDAY_DEC3 })
  h.db = createMemoryPrisma()
})

afterAll(async () => {
  vi.useRealTimers()
  await new Promise((r) => server.close(r))
})

beforeEach(() => {
  resetReplayCloseCache() // fixtures rewrite a session's bar between tests
  h.db.reset()
  resetSimSessionCache()
  resetCooldownCache()
  engine.stopBotEngine()
  engine.inflightMap.clear()
  setMarketOpenState(true)
  ae.closeSession = EXPECTED_SESSION
  ae.closePrice = 732.92
  ae.volume = 59_930_700
  ae.avgVolume20 = 65_082_405
  ae.researchError = false
})

describe('MR1 simulation correctness & evaluation deduplication', () => {
  it('blocks stale market data in paper_daily and records one skipped_stale_data evaluation per bot', async () => {
    ae.closeSession = '2026-11-30' // stale relative to 2026-12-02
    await h.db.user.create({ data: { id: 'usr_1', email: 'u1@test.local', riskSettings: null } })
    await h.db.portfolio.create({ data: { id: 'port_1', userId: 'usr_1', environment: 'internal_sim', cashBalance: 10_000, totalValue: 10_000 } })
    await h.db.bot.create({
      data: {
        id: 'bot_1', userId: 'usr_1', portfolioId: 'port_1', enabled: true, botType: 'rule_based',
        config: { direction: 'buy', tickers: ['SPY'], capitalMode: 'allocated', allocatedAmount: 10_000 },
      },
    })

    const onTick = vi.fn()
    const out1 = await replayTick({
      resolveSession: () => currentSimSession({ config: simulationConfig(), now: NOW_MIDDAY_DEC3.getTime() }),
      onTick,
      prismaClient: h.db,
      now: NOW_MIDDAY_DEC3,
    })
    const out2 = await replayTick({
      resolveSession: () => currentSimSession({ config: simulationConfig(), now: NOW_MIDDAY_DEC3.getTime() }),
      onTick,
      prismaClient: h.db,
      now: NOW_MIDDAY_DEC3,
    })

    expect(out1).toEqual([])
    expect(out2).toEqual([])
    expect(onTick).not.toHaveBeenCalled()
    const evals = await h.db.botEvaluation.findMany({ where: { botId: 'bot_1' } })
    expect(evals).toHaveLength(1)
    expect(evals[0]).toMatchObject({
      session: EXPECTED_SESSION,
      outcome: 'skipped_stale_data',
      reasonCode: 'stale_market_data',
    })
  })

  it('unblocks stop-protected SPY buy on normal daily volume, admits v1.2 order, and deduplicates subsequent ticks', async () => {
    await h.db.user.create({ data: { id: 'usr_lg', email: 'lg@test.local', riskSettings: null } })
    await h.db.portfolio.create({ data: { id: 'port_lg', userId: 'usr_lg', environment: 'internal_sim', cashBalance: 10_000, totalValue: 10_000 } })
    await h.db.bot.create({
      data: {
        id: 'bot_lg',
        userId: 'usr_lg',
        portfolioId: 'port_lg',
        enabled: true,
        botType: 'rule_based',
        config: {
          direction: 'buy',
          tickers: ['SPY'],
          capitalMode: 'allocated',
          allocatedAmount: 10_000,
          maxOrderNotional: 1_000,
          exit: { rules: [{ type: 'stop_loss', config: { pct: 10 } }] },
        },
      },
    })
    await h.db.botRule.create({
      data: { id: 'r_mh', botId: 'bot_lg', name: 'Market Hours', type: 'market_hours', config: {}, enabled: true },
    })

    const bot = {
      ...(await h.db.bot.findUnique({ where: { id: 'bot_lg' } })),
      rules: await h.db.botRule.findMany({ where: { botId: 'bot_lg' } }),
    }

    await replayTick({
      resolveSession: () => currentSimSession({ config: simulationConfig(), now: NOW_MIDDAY_DEC3.getTime() }),
      onTick: async (ticker) => engine.evaluateBot(bot, ticker),
      prismaClient: h.db,
      now: NOW_MIDDAY_DEC3,
    })
    await replayTick({
      resolveSession: () => currentSimSession({ config: simulationConfig(), now: NOW_MIDDAY_DEC3.getTime() }),
      onTick: async (ticker) => engine.evaluateBot(bot, ticker),
      prismaClient: h.db,
      now: NOW_MIDDAY_DEC3,
    })

    const execs = await h.db.execution.findMany({ where: { botId: 'bot_lg' } })
    expect(execs).toHaveLength(1)
    expect(execs[0]).toMatchObject({
      ticker: 'SPY',
      direction: 'buy',
      quantity: 1,
      status: 'queued',
      simulationContractVersion: 1,
      simulationModelVersion: 'daily_session_v1',
      simSession: EXPECTED_SESSION,
    })
    const evals = await h.db.botEvaluation.findMany({ where: { botId: 'bot_lg' } })
    expect(evals).toHaveLength(1)
    expect(evals[0]).toMatchObject({
      session: EXPECTED_SESSION,
      outcome: 'order_admitted',
      executionId: execs[0].id,
    })
  })

  it('blocks genuine position-size violations with accurate units and zero duplicate tick spam', async () => {
    // $5,000 portfolio -> 10% cap is $500; 1 share of SPY at $732.92 genuinely fails position_size
    await h.db.user.create({ data: { id: 'usr_mb', email: 'mb@test.local', riskSettings: null } })
    await h.db.portfolio.create({ data: { id: 'port_mb', userId: 'usr_mb', environment: 'internal_sim', cashBalance: 5_000, totalValue: 5_000 } })
    await h.db.bot.create({
      data: {
        id: 'bot_mb',
        userId: 'usr_mb',
        portfolioId: 'port_mb',
        enabled: true,
        botType: 'rule_based',
        config: { direction: 'buy', quantity: 1, tickers: ['SPY'], capitalMode: 'allocated', allocatedAmount: 5_000, maxOrderNotional: 1_000 },
      },
    })
    await h.db.botRule.create({
      data: { id: 'r_mb', botId: 'bot_mb', name: 'Market Hours', type: 'market_hours', config: {}, enabled: true },
    })
    const bot = {
      ...(await h.db.bot.findUnique({ where: { id: 'bot_mb' } })),
      rules: await h.db.botRule.findMany({ where: { botId: 'bot_mb' } }),
    }

    // Fire 3 consecutive ticks for the same session
    for (let i = 0; i < 3; i++) {
      await replayTick({
        resolveSession: () => currentSimSession({ config: simulationConfig(), now: NOW_MIDDAY_DEC3.getTime() }),
        onTick: async (ticker) => engine.evaluateBot(bot, ticker),
        prismaClient: h.db,
        now: NOW_MIDDAY_DEC3,
      })
    }

    expect(await h.db.execution.count({ where: { botId: 'bot_mb' } })).toBe(0)
    // Deduplicated to 1 evaluation and 1 risk-block event (not 3!)
    const evals = await h.db.botEvaluation.findMany({ where: { botId: 'bot_mb' } })
    expect(evals).toHaveLength(1)
    expect(evals[0].outcome).toBe('blocked_by_risk')
    // Sized within the account's limits first: one share is already over them, so nothing oversized
    // reaches the gate, and the record says which limit holds it (2% per trade without a stop = $100).
    expect(evals[0].reasonCode).toBe('below_one_share_within_limits')
    expect(evals[0].humanSummary).toBe('One share of SPY ($732.92) is more than its limits allow: 2% risk per trade without a stop allows $100.00 on $5000.00 equity')
    expect(evals[0].humanSummary).not.toContain('100000%')

    const blockedEvents = await h.db.botEvent.findMany({ where: { botId: 'bot_mb', type: 'execution_blocked_by_risk' } })
    expect(blockedEvents).toHaveLength(1)
  })

  it('records honest research_unavailable status and AI fleet provider_disabled / paused evaluations', async () => {
    await h.db.user.create({ data: { id: 'usr_ar', email: 'ar@test.local', riskSettings: null } })
    await h.db.portfolio.create({ data: { id: 'port_ar', userId: 'usr_ar', environment: 'internal_sim', cashBalance: 100_000, totalValue: 100_000 } })
    await h.db.bot.create({
      data: {
        id: 'bot_ar',
        userId: 'usr_ar',
        portfolioId: 'port_ar',
        enabled: true,
        botType: 'rule_based',
        config: { signalSource: 'alpha_research', tickers: ['SPY'], capitalMode: 'allocated', allocatedAmount: 10_000 },
      },
    })
    await h.db.botRule.create({
      data: { id: 'r_ar', botId: 'bot_ar', name: 'Market Hours', type: 'market_hours', config: {}, enabled: true },
    })
    const arBot = {
      ...(await h.db.bot.findUnique({ where: { id: 'bot_ar' } })),
      rules: await h.db.botRule.findMany({ where: { botId: 'bot_ar' } }),
    }
    await replayTick({
      resolveSession: () => currentSimSession({ config: simulationConfig(), now: NOW_MIDDAY_DEC3.getTime() }),
      onTick: async (ticker) => engine.evaluateBot(arBot, ticker),
      prismaClient: h.db,
      now: NOW_MIDDAY_DEC3,
    })

    const arEvals = await h.db.botEvaluation.findMany({ where: { botId: 'bot_ar' } })
    expect(arEvals).toHaveLength(1)
    expect(arEvals[0]).toMatchObject({
      outcome: 'research_unavailable',
      reasonCode: 'no_research_prediction',
    })

    // Also verify runAiPaperFleet records provider_disabled when flagship flags are off
    await h.db.user.create({ data: { id: 'usr_platform_canonical', email: 'plat@test.local', riskSettings: null } })
    await h.db.portfolio.create({ data: { id: 'port_flag', userId: 'usr_platform_canonical', environment: 'internal_sim', status: 'active', cashBalance: 100_000, totalValue: 100_000 } })
    const flagship = await h.db.bot.create({
      data: {
        id: AI_STOCK_TRADER_PLATFORM_BOT_ID,
        userId: 'usr_platform_canonical',
        portfolioId: 'port_flag',
        templateId: AI_STOCK_TRADER_STRATEGY_ID,
        enabled: true,
        botType: 'strategy_based',
        config: { mode: 'paper', universe: { symbols: ['SPY', 'QQQ'] } },
      },
    })

    await runAiPaperFleet({
      pass: 'close',
      env: {},
      now: NOW_MIDDAY_DEC3,
      prismaClient: h.db,
      listBots: async () => [{ ...flagship, portfolio: { id: 'port_flag', environment: 'internal_sim', status: 'active' } }],
      settle: async () => ({ filledExecutions: [] }),
      settlePaperOrders: async () => ({ ok: true }),
      simulateSyncs: async () => [],
      runScheduledResearch: async () => ({ ok: true, admitted: [] }),
    })

    const flagEvals = await h.db.botEvaluation.findMany({ where: { botId: AI_STOCK_TRADER_PLATFORM_BOT_ID } })
    expect(flagEvals).toHaveLength(1)
    expect(flagEvals[0]).toMatchObject({
      outcome: 'provider_disabled',
      reasonCode: 'flagship_not_enabled',
    })
  })
})
