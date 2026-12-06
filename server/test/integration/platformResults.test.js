import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { fixtureEngine } from '../support/fixtureEngine.js'
import { ensurePlatformFleet, platformFleetIds, setPlatformEmergencyStop } from '../../src/services/platformFleetService.js'
import {
  buildRecordedPerformance, historyStateOf, summarizeActivity, firstSessionOnOrAfter,
  listPlatformResults, getPlatformResult, RESULT_TYPE
} from '../../src/services/platformResultsService.js'
import { windowResultTypes } from '../../src/services/strategyEvidenceService.js'

const seed = JSON.parse(readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8'))
const templates = Array.isArray(seed) ? seed : seed.templates
const fill = (o) => ({ status: 'filled', commission: 0, fees: 0, origin: 'bot', sourceType: 'BOT', brokerOrderId: `sim_${o.id}`,
  filledAt: new Date(`${o.simSession}T21:00:00Z`), createdAt: new Date(`${o.simSession}T21:00:00Z`), ...o })

describe('recorded performance (pure)', () => {
  const closes = new Map([
    ['SPY', new Map([['2026-11-23', 100], ['2026-11-24', 110], ['2026-11-25', 105]])]
  ])
  const sessions = ['2026-11-23', '2026-11-24', '2026-11-25']

  it('is flat at starting capital with no fills, with the benchmark still tracked', () => {
    const p = buildRecordedPerformance({ startingCapital: 1000, sessions, fills: [], closes })
    expect(p.curve.map(c => c.equity)).toEqual([1000, 1000, 1000])
    expect(p).toMatchObject({ returnPct: 0, fillCount: 0, positions: [], realizedPnl: 0 })
    expect(p.benchmark.returnPct).toBe(5)
  })

  it('marks positions at each close and realizes FIFO P&L net of fees in cash', () => {
    const fills = [
      fill({ id: 'b1', ticker: 'SPY', direction: 'buy', filledQuantity: 2, filledPrice: 100, simSession: '2026-11-23', fees: 1 }),
      fill({ id: 's1', ticker: 'SPY', direction: 'sell', filledQuantity: 1, filledPrice: 110, simSession: '2026-11-24' })
    ]
    const p = buildRecordedPerformance({ startingCapital: 1000, sessions, fills, closes })
    // 11-23: cash 1000-200-1 = 799, 2 sh @100 → 999. 11-24: cash 799+110 = 909, 1 sh @110 → 1019. 11-25: 909 + 105 = 1014
    expect(p.curve.map(c => c.equity)).toEqual([999, 1019, 1014])
    expect(p.realizedPnl).toBe(10)
    expect(p.positions).toEqual([expect.objectContaining({ symbol: 'SPY', quantity: 1, avgCost: 100, mark: 105, marketValue: 105, unrealizedPnl: 5 })])
    expect(p.returnPct).toBe(1.4)
    expect(p.maxDrawdownPct).toBeCloseTo(0.49, 2)
    expect(p.perExecutionPnl.get('s1')).toBe(10)
  })

  it('classifies history without hiding zero-trade bots', () => {
    expect(historyStateOf({ fillCount: 0, sessionsTracked: 40 })).toBe('no_trades')
    expect(historyStateOf({ fillCount: 3, sessionsTracked: 5 })).toBe('limited')
    expect(historyStateOf({ fillCount: 3, sessionsTracked: 20 })).toBe('established')
  })

  it('starts on the first exchange session on or after the bot was created', () => {
    expect(firstSessionOnOrAfter('2026-11-29T03:00:00Z')).toBe('2026-11-30') // Sunday → Monday
    expect(firstSessionOnOrAfter('2026-11-26T12:00:00Z')).toBe('2026-11-27') // Thanksgiving → Friday
    expect(firstSessionOnOrAfter('2026-11-24')).toBe('2026-11-24')
  })

  it('collapses repeated checks and hides internal pipeline bookkeeping', () => {
    const at = (h) => new Date(`2026-11-27T${h}:00:00Z`)
    const events = [
      { type: 'execution_blocked_by_risk', detail: 'Risk management restricted execution for SPY', metadata: { reason: 'execution_moderate' }, createdAt: at('22') },
      { type: 'execution_blocked_by_risk', detail: 'Risk management restricted execution for SPY', metadata: { reason: 'execution_moderate' }, createdAt: at('21') },
      { type: 'decision_made', detail: '[Pipeline: market_data_ingestion] Session 2026-11-25 -> ok', createdAt: at('20') },
      { type: 'signal_hold', detail: 'AI Research Request Claim [2026-11-25]: in_progress', createdAt: at('19') },
      { type: 'error_occurred', detail: 'OPENAI_API_KEY is not configured', createdAt: at('18') }
    ]
    expect(summarizeActivity(events)).toEqual([
      { at: at('22'), kind: 'held_by_risk', summary: 'Held: trading volume was too low.', reason: 'execution_moderate' },
      { at: at('18'), kind: 'error', summary: 'The check did not finish; it runs again next session.', reason: null }
    ])
  })

  it('labels backtests apart from recorded trading in the strategy API', () => {
    expect(windowResultTypes({ botType: 'rule_based' })).toMatchObject({ '5Y': 'historical_backtest', forward: 'forward_replay' })
    expect(windowResultTypes({ botType: 'strategy_based' }).forward).toBe('recorded_paper_trading')
  })
})

describe('public platform bot results', () => {
  let db
  const now = new Date('2026-11-27T23:00:00Z')
  beforeEach(async () => {
    db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })
    await ensurePlatformFleet({ prismaClient: db })
    // Started Monday 11-23 so the fixture has sessions to mark.
    for (const b of await db.bot.findMany({})) await db.bot.update({ where: { id: b.id }, data: { createdAt: new Date('2026-11-23T15:00:00Z') } })
  })

  it('lists every platform bot, including ones with no trades yet', async () => {
    const list = await listPlatformResults({ prismaClient: db, engine: fixtureEngine, now, useCache: false })
    expect(list.resultType).toBe(RESULT_TYPE)
    expect(list.disclosure).toMatch(/Simulated paper trading/)
    expect(list.bots).toHaveLength(15)
    const dca = list.bots.find(b => b.templateId === 'tmpl_dca_accumulator')
    expect(dca).toMatchObject({ status: 'running', historyState: 'no_trades', transactionCount: 0, returnPct: 0, equity: 100000,
      startSession: '2026-11-23', asOf: '2026-11-27', sessionsTracked: 4, resultType: RESULT_TYPE })
    expect(dca.benchmark.returnPct).not.toBeNull()
  })

  it('details one bot with positions, transactions, curve, activity and configuration', async () => {
    const ids = platformFleetIds('tmpl_momentum_buy')
    const spyClose = (await fixtureEngine.getSessionClose('SPY', '2026-11-24')).close
    await db.execution.create({ data: fill({ id: 'x1', userId: ids.userId, portfolioId: ids.portfolioId, botId: ids.botId, ticker: 'SPY', direction: 'buy',
      quantity: 1, price: spyClose, filledQuantity: 1, filledPrice: spyClose, simSession: '2026-11-24', pnl: 0 }) })
    await db.botEvent.create({ data: { id: 'ev1', botId: ids.botId, portfolioId: ids.portfolioId, type: 'execution_created', detail: 'Created buy execution for SPY', createdAt: new Date('2026-11-24T21:00:00Z') } })

    const r = await getPlatformResult('tmpl_momentum_buy', { prismaClient: db, engine: fixtureEngine, now })
    expect(r).toMatchObject({ historyState: 'limited', transactionCount: 1, openPositions: 1 })
    expect(r.transactions).toEqual([expect.objectContaining({ id: 'x1', side: 'buy', symbol: 'SPY', session: '2026-11-24', realizedPnl: null })])
    expect(r.positions[0]).toMatchObject({ symbol: 'SPY', quantity: 1 })
    expect(r.curve.map(c => c.date)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27'])
    expect(r.curve[0].equity).toBe(100000)
    expect(r.activity.map(a => a.kind)).toEqual(expect.arrayContaining(['order', 'started']))
    expect(r.configuration).toMatchObject({ symbols: ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA'], capital: 100000 })
    expect(r.configuration.rules.length).toBeGreaterThan(0)
  })

  it('reports stopped bots and 404s strategies no platform bot runs', async () => {
    await setPlatformEmergencyStop(true, 'drill', { prismaClient: db })
    const list = await listPlatformResults({ prismaClient: db, engine: fixtureEngine, now, useCache: false })
    expect(list.bots.every(b => b.status === 'stopped')).toBe(true)
    expect(await getPlatformResult('tmpl_unknown_nonexistent', { prismaClient: db, engine: fixtureEngine, now })).toBeNull()
  })
})
