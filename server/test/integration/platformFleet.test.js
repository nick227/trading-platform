import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import {
  ensurePlatformFleet, getPlatformFleetHealth, platformFleetIds, isPlatformUserId, PLATFORM_FLEET_TEMPLATE_IDS,
  getPlatformEmergencyStop, setPlatformEmergencyStop,
  fleetStateOf, getPlatformFleetOverview, setPlatformFleetEnabled, getPlatformAiSpend
} from '../../src/services/platformFleetService.js'
import { triggerAdminEmergencyStop, updateUserStatus, toggleAdminBot } from '../../src/services/adminService.js'
import { getOrCreateCanonicalAiBot } from '../../src/services/ai/aiBotService.js'
import { isSimulatedOnlyAiExecution } from '../../../worker/src/queues/orderWorker.js'

const seed = JSON.parse(readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8'))
const templates = Array.isArray(seed) ? seed : seed.templates

describe('platform paper fleet', () => {
  let db
  beforeEach(async () => {
    db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })
  })

  it('creates one independent owner, portfolio and enabled bot per rule-based strategy and AI personality', async () => {
    const res = await ensurePlatformFleet({ prismaClient: db, log: { error: vi.fn() } })
    expect(res.map(r => r.status)).toEqual(PLATFORM_FLEET_TEMPLATE_IDS.map(() => 'created'))

    const bots = await db.bot.findMany({ where: { userId: { startsWith: 'usr_platform_' } } })
    expect(bots).toHaveLength(15)
    expect(new Set(bots.map(b => b.userId)).size).toBe(15)
    expect(new Set(bots.map(b => b.portfolioId)).size).toBe(15)
    expect(bots.every(b => b.enabled)).toBe(true)
    expect(bots.filter(b => b.botType === 'rule_based')).toHaveLength(7)
    expect(bots.filter(b => b.botType === 'strategy_based')).toHaveLength(8)

    const t = templates.find(x => x.id === 'tmpl_loss_guard')
    const ids = platformFleetIds('tmpl_loss_guard')
    const bot = await db.bot.findUnique({ where: { id: ids.botId } })
    expect(bot.config.allocatedAmount).toBe(100_000)
    expect(bot.config.exit).toEqual(t.config.exit)
    const rules = await db.botRule.findMany({ where: { botId: ids.botId } })
    expect(rules.map(r => [r.type, r.config])).toEqual(t.rules.map(r => [r.type, r.config]))
    const portfolio = await db.portfolio.findUnique({ where: { id: ids.portfolioId } })
    expect(portfolio).toMatchObject({ userId: ids.userId, environment: 'internal_sim', cashBalance: 100_000 })
    const user = await db.user.findUnique({ where: { id: ids.userId } })
    expect(user.passwordHash).toBe('$platform_system_locked_account$')
  })

  it('is idempotent and never re-enables or resets an existing bot', async () => {
    await ensurePlatformFleet({ prismaClient: db })
    const { botId, portfolioId } = platformFleetIds('tmpl_momentum_buy')
    await db.bot.update({ where: { id: botId }, data: { enabled: false } })
    await db.portfolio.update({ where: { id: portfolioId }, data: { cashBalance: 1234 } })

    const res = await ensurePlatformFleet({ prismaClient: db })
    expect(res.every(r => r.status === 'exists')).toBe(true)
    expect((await db.bot.findUnique({ where: { id: botId } })).enabled).toBe(false)
    expect((await db.portfolio.findUnique({ where: { id: portfolioId } })).cashBalance).toBe(1234)
    expect(await db.bot.count({ where: { userId: { startsWith: 'usr_platform_' } } })).toBe(15)
  })

  it('renames a fleet bot that still carries the old template name and leaves any other name', async () => {
    await ensurePlatformFleet({ prismaClient: db })
    const price = platformFleetIds('tmpl_momentum_buy')
    const scheduled = platformFleetIds('tmpl_dca_accumulator')
    await db.bot.update({ where: { id: price.botId }, data: { name: 'Momentum Buy (TradeLoom paper)', enabled: false } })
    await db.portfolio.update({ where: { id: price.portfolioId }, data: { name: 'Momentum Buy · TradeLoom paper', cashBalance: 1234 } })
    await db.bot.update({ where: { id: scheduled.botId }, data: { name: 'Custom paper' } })

    await ensurePlatformFleet({ prismaClient: db })

    const renamed = await db.bot.findUnique({ where: { id: price.botId } })
    expect(renamed.name).toBe('Price trigger (TradeLoom paper)')
    expect(renamed.enabled).toBe(false)
    const portfolio = await db.portfolio.findUnique({ where: { id: price.portfolioId } })
    expect(portfolio.name).toBe('Price trigger · TradeLoom paper')
    expect(portfolio.cashBalance).toBe(1234)
    expect((await db.bot.findUnique({ where: { id: scheduled.botId } })).name).toBe('Custom paper')
  })

  it('reports health per bot, attributing fills only to their own bot', async () => {
    await ensurePlatformFleet({ prismaClient: db })
    const a = platformFleetIds('tmpl_momentum_buy')
    const b = platformFleetIds('tmpl_dca_accumulator')
    const fill = { userId: a.userId, portfolioId: a.portfolioId, botId: a.botId, ticker: 'SPY', direction: 'buy', quantity: 2, price: 500,
      origin: 'bot', status: 'filled', filledQuantity: 2, filledPrice: 500, filledAt: new Date('2026-11-24T21:00:00Z'), simSession: '2026-11-24',
      brokerOrderId: 'sim_1', commission: 0, fees: 0, pnl: 0, sourceType: 'BOT' }
    await db.execution.create({ data: { id: 'e1', ...fill } })
    await db.execution.create({ data: { id: 'e2', ...fill, status: 'queued', filledQuantity: null, filledPrice: null, filledAt: null, brokerOrderId: null, simSession: '2026-11-25' } })

    const health = await getPlatformFleetHealth({ prismaClient: db })
    const ha = health.find(h => h.botId === a.botId)
    const hb = health.find(h => h.botId === b.botId)
    expect(ha).toMatchObject({ enabled: true, pendingOrders: 1, sessionsWithFills: 1, lastMarketSession: '2026-11-24', executionsByStatus: { filled: 1, queued: 1 } })
    expect(ha.openPositions.SPY.quantity).toBe(2)
    expect(hb).toMatchObject({ fillCount: 0, pendingOrders: 0, lastFill: null, openPositions: {} })
    expect(hb.lastEvaluation).toBeNull() // the start event is not an evaluation
  })

  it('identifies platform-owned accounts', () => {
    expect(isPlatformUserId('usr_platform_canonical')).toBe(true)
    expect(isPlatformUserId(platformFleetIds('tmpl_loss_guard').userId)).toBe(true)
    expect(isPlatformUserId('usr_123')).toBe(false)
    expect(isPlatformUserId(null)).toBe(false)
  })
})

describe('platform-wide emergency stop', () => {
  let db
  beforeEach(async () => {
    db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })
    await getOrCreateCanonicalAiBot({ prismaClient: db })
    await ensurePlatformFleet({ prismaClient: db })
  })

  it('the admin platform stop pauses every platform bot and cancels their active orders', async () => {
    const a = platformFleetIds('tmpl_dca_accumulator')
    await db.execution.create({ data: { id: 'q1', userId: a.userId, portfolioId: a.portfolioId, botId: a.botId, ticker: 'SPY', direction: 'buy', quantity: 1, price: 1, origin: 'bot', status: 'queued', commission: 0, fees: 0, pnl: 0, sourceType: 'BOT' } })

    const res = await triggerAdminEmergencyStop({ active: true, reason: 'drill', prismaClient: db })
    expect(res).toMatchObject({ scope: 'platform', accounts: 15, botsPaused: 15, cancellationsRequested: 1 })
    expect(await db.bot.count({ where: { userId: { startsWith: 'usr_platform_' }, enabled: true } })).toBe(0)
    expect((await db.execution.findUnique({ where: { id: 'q1' } })).cancelRequestReason).toBe('emergency_stop')
    expect(await getPlatformEmergencyStop({ prismaClient: db })).toMatchObject({ active: true, accountsStopped: 15, partial: false, reason: 'drill' })

    const cleared = await setPlatformEmergencyStop(false, null, { prismaClient: db })
    expect(cleared).toMatchObject({ active: false, accounts: 15, botsResumed: 0 })
    expect(await getPlatformEmergencyStop({ prismaClient: db })).toMatchObject({ active: false, accountsStopped: 0 })
    // Clearing never resumes bots
    expect(await db.bot.count({ where: { userId: { startsWith: 'usr_platform_' }, enabled: true } })).toBe(0)
  })

  it('reports a partial stop when only one platform account is stopped', async () => {
    await triggerAdminEmergencyStop({ active: true, targetUserId: platformFleetIds('tmpl_loss_guard').userId, prismaClient: db })
    expect(await getPlatformEmergencyStop({ prismaClient: db })).toMatchObject({ active: true, accountsStopped: 1, partial: true })
  })

  it('creates new fleet members paused and stopped while the platform is stopped', async () => {
    const fresh = createMemoryPrisma()
    for (const t of templates) await fresh.botTemplate.create({ data: t })
    await getOrCreateCanonicalAiBot({ prismaClient: fresh })
    await setPlatformEmergencyStop(true, 'halt', { prismaClient: fresh })
    const res = await ensurePlatformFleet({ prismaClient: fresh })
    expect(res.every(r => r.status === 'created' && r.enabled === false)).toBe(true)
    expect(await getPlatformEmergencyStop({ prismaClient: fresh })).toMatchObject({ active: true, accountsStopped: 15, partial: false })
  })

  it('refuses to suspend a fleet system account', async () => {
    await expect(updateUserStatus({ targetUserId: platformFleetIds('tmpl_momentum_buy').userId, newStatus: 'suspended', prismaClient: db }))
      .rejects.toThrow(/platform system user/)
  })
})

describe('admin fleet monitoring', () => {
  let db
  beforeEach(async () => {
    db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })
    await getOrCreateCanonicalAiBot({ prismaClient: db })
    await ensurePlatformFleet({ prismaClient: db })
  })
  const ev = (type, minutesAgo, metadata = {}, detail = type) => ({ type, detail, metadata, createdAt: new Date(Date.now() - minutesAgo * 60_000) })

  it('classifies each bot into one operational state, most severe first', () => {
    const on = { enabled: true }
    expect(fleetStateOf({ bot: on, stop: { active: true, reason: 'drill' } }).state).toBe('stopped')
    expect(fleetStateOf({ bot: { enabled: false }, stop: { active: false } }).state).toBe('paused')
    expect(fleetStateOf({ bot: on, stop: {}, lastEvaluation: ev('decision_made', 10), lastError: ev('error_occurred', 5, {}, 'boom') }))
      .toEqual({ state: 'failed', reason: 'boom' })
    expect(fleetStateOf({ bot: on, stop: {}, lastEvaluation: ev('execution_blocked_by_risk', 1, { reason: 'execution_moderate' }), lastError: ev('error_occurred', 60) }))
      .toEqual({ state: 'blocked', reason: 'execution_moderate' })
    expect(fleetStateOf({ bot: on, stop: {}, lastEvaluation: ev('execution_skipped', 1, { reason: 'trend_filter_regime_mismatch' }) }).state).toBe('waiting')
    expect(fleetStateOf({ bot: on, stop: {}, lastEvaluation: ev('execution_created', 1) }).state).toBe('active')
  })

  it('summarizes the fleet with state counts, the stop and AI spend', async () => {
    const { botId, portfolioId } = platformFleetIds('tmpl_momentum_buy')
    await db.botEvent.create({ data: { id: 'b1', botId, portfolioId, type: 'execution_blocked_by_risk', detail: 'Risk management restricted execution for SPY', metadata: { reason: 'execution_moderate' } } })
    await db.botEvent.create({ data: { id: 'ai1', botId: 'bot_canonical_ai_catalyst_momentum', portfolioId: 'port_platform_canonical', type: 'decision_made', detail: 'AI Research Cycle', metadata: { estimatedCostUsd: 0.0005, cached: false } } })
    const o = await getPlatformFleetOverview({ prismaClient: db, env: {} })
    expect(o.total).toBe(15)
    expect(o.counts.blocked).toBe(1)
    expect(o.bots.find(b => b.botId === botId)).toMatchObject({ state: 'blocked', stateReason: 'execution_moderate' })
    expect(o.emergencyStop.active).toBe(false)
    expect(o.aiSpend).toMatchObject({ providerConfigured: false, flagshipEnabled: false, momentum: { cyclesLast30Days: 1, estimatedUsdLast30Days: 0.0005 } })
  })

  it('pauses and resumes the whole fleet, refusing to resume during an emergency stop', async () => {
    expect(await setPlatformFleetEnabled(false, { prismaClient: db })).toEqual({ enabled: false, changed: 15 })
    expect(await db.bot.count({ where: { userId: { startsWith: 'usr_platform_' }, enabled: true } })).toBe(0)
    await setPlatformEmergencyStop(true, 'halt', { prismaClient: db })
    await expect(setPlatformFleetEnabled(true, { prismaClient: db })).rejects.toMatchObject({ code: 'EMERGENCY_STOP_ACTIVE' })
    await setPlatformEmergencyStop(false, null, { prismaClient: db })
    expect(await setPlatformFleetEnabled(true, { prismaClient: db })).toEqual({ enabled: true, changed: 15 })
  })

  it('admin per-bot toggle cannot resume a bot whose account is emergency-stopped', async () => {
    const { botId } = platformFleetIds('tmpl_loss_guard')
    await setPlatformEmergencyStop(true, 'halt', { prismaClient: db })
    await expect(toggleAdminBot({ botId, prismaClient: db })).rejects.toThrow(/Emergency stop is active/)
    expect((await db.bot.findUnique({ where: { id: botId } })).enabled).toBe(false)
  })

  it('reports flagship budget usage from the governed usage tables', async () => {
    const now = new Date('2026-11-28T12:00:00Z')
    await db.aiUsageBucket.create({ data: { id: 'b', period: '2026-11', budgetCents: 1000, spentCents: 12, reservedCents: 5 } })
    await db.aiUsageCall.create({ data: { id: 'c', botId: 'x', period: '2026-11', jobKey: 'k', model: 'm', status: 'completed', reservedCents: 5, actualCents: 3 } })
    const spend = await getPlatformAiSpend({ prismaClient: db, now, env: { OPENAI_API_KEY: 'k', ENABLE_AI_PAID_CALLS: 'true' } })
    expect(spend).toMatchObject({ period: '2026-11', providerConfigured: true, paidCallsEnabled: true, flagship: { budgetCents: 1000, spentCents: 12, calls: 1, callCents: 3 } })
  })
})

describe('order worker leaves AI Momentum next-session orders to the AI daily job', () => {
  it('treats AI Momentum entries and exits as simulator-only', () => {
    expect(isSimulatedOnlyAiExecution({ id: 'exec_ai_7fde3cd4000c452b', botId: 'bot_canonical_ai_catalyst_momentum' })).toBe(true)
    expect(isSimulatedOnlyAiExecution({ id: 'exec_ai_exit_abc', botId: 'bot_canonical_ai_catalyst_momentum' })).toBe(true)
    expect(isSimulatedOnlyAiExecution({ id: 'exec_123', botId: 'bot_platform_momentum_buy' })).toBe(false)
  })
})
