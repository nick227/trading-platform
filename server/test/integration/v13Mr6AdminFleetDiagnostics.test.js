import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { ensurePlatformFleet, getPlatformFleetOverview, platformFleetIds } from '../../src/services/platformFleetService.js'
import { adoptPlatformPersonalities } from '../../src/services/community/platformPersonalities.js'
import {
  compareHistoricalFleetExperiments,
  runPlatformBotDiagnosticDryRun,
  setPlatformProfileBroadcasting,
  updatePlatformBotConfig,
} from '../../src/services/fleet/fleetAdminDiagnosticsService.js'

const templates = JSON.parse(
  readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8')
)

async function setupFleetDb() {
  const db = createMemoryPrisma()
  for (const t of templates) await db.botTemplate.create({ data: t })
  await ensurePlatformFleet({ prismaClient: db })
  await adoptPlatformPersonalities({ prismaClient: db, apply: true, now: new Date('2026-11-27T21:00:00Z') })
  return db
}

describe('MR6 centralized fleet administration & diagnostics', () => {
  it('enriches platform fleet overview with curated universes, broadcasting states, evaluations, and accurate block diagnostics', async () => {
    const db = await setupFleetDb()
    const { botId, portfolioId } = platformFleetIds('tmpl_momentum_buy')

    await db.botEvaluation.create({
      data: {
        id: 'eval_block_1',
        botId,
        portfolioId,
        session: '2026-11-27',
        evaluationKind: 'scheduled_rule',
        symbolScope: 'SPY',
        symbolsEvaluated: ['SPY'],
        outcome: 'blocked_by_risk',
        reasonCode: 'position_size',
        humanSummary: 'Position size $15000.00 exceeds 10% cap ($10000.00)',
        details: {
          failedChecks: [{ type: 'position_size', current: 15_000, limit: 10_000 }],
          settings: { maxPositionSize: 0.1 },
        },
        evaluatedAt: new Date('2026-11-27T21:05:00Z'),
      },
    })
    await db.botEvent.create({
      data: {
        id: 'evt_block_1',
        botId,
        portfolioId,
        type: 'execution_blocked_by_risk',
        detail: 'Blocked by risk policy',
        metadata: {
          reason: 'position_size',
          riskDecision: {
            failedChecks: [{ type: 'position_size', current: 15_000, limit: 10_000 }],
            settings: { maxPositionSize: 0.1 },
          },
        },
      },
    })

    const overview = await getPlatformFleetOverview({
      prismaClient: db,
      env: { ALPHA_PIPELINE_ENABLED: 'false' },
    })

    expect(overview.total).toBe(15)
    expect(overview.broadcastingCount).toBe(15)
    expect(overview.dependencies.alphaPipelineEnabled).toBe(false)

    const row = overview.bots.find((b) => b.botId === botId)
    expect(row.symbols).toEqual(['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA'])
    expect(row.maxOrderNotional).toBe(1_000)
    expect(row.profile).toMatchObject({ broadcasting: true })
    expect(row.recentEvaluations).toHaveLength(1)
    expect(row.blockDiagnostics).toBe('Position size $15000.00 exceeds 10% cap ($10000.00)')
  })

  it('updates curated symbols and caps maxOrderNotional without weakening risk limits', async () => {
    const db = await setupFleetDb()

    // Rule bot: attempts to raise unhedged maxOrderNotional above $2,000 (2% of $100k) get risk-capped cleanly
    const { botId } = platformFleetIds('tmpl_take_profit_rebuy')
    const ruleRes = await updatePlatformBotConfig(
      botId,
      { symbols: ['QQQ', 'SPY'], maxOrderNotional: 15_000 },
      { prismaClient: db, actorUserId: 'usr_admin_1' }
    )
    expect(ruleRes.after.symbols).toEqual(['QQQ', 'SPY'])
    expect(ruleRes.after.maxOrderNotional).toBe(2_000)

    // AI personality: updates universe.symbols + cadence
    const aiRes = await updatePlatformBotConfig(
      'bot_platform_ai_eleanor',
      { symbols: ['MSFT', 'AAPL', 'COST'], cadence: 'daily' },
      { prismaClient: db, actorUserId: 'usr_admin_1' }
    )
    expect(aiRes.after.symbols).toEqual(['MSFT', 'AAPL', 'COST'])
    expect(aiRes.after.cadence).toBe('daily')

    // Recorded by the admin route in the audit log; bot event types are a closed enum without one for this.
    expect(aiRes.before).toBeDefined()
    expect((await db.botEvent.findMany({ where: { botId } })).map((e) => e.type)).not.toContain('config_updated')
  })

  it('toggles profile broadcasting while preserving operator pause overrides against provisioning adoption', async () => {
    const db = await setupFleetDb()

    const paused = await setPlatformProfileBroadcasting('bot_platform_ai_evelyn', false, {
      prismaClient: db,
      actorUserId: 'usr_admin_1',
    })
    expect(paused.broadcasting).toBe(false)
    expect(paused.revision).toBeGreaterThan(1)

    // Re-running adoptPlatformPersonalities must NOT overwrite admin pause
    const adopted = await adoptPlatformPersonalities({ prismaClient: db, apply: true })
    expect(adopted.results.find((r) => r.handle === 'evelyn').broadcastingEnabled).toBe(false)
    const profile = await db.publicProfile.findUnique({ where: { handle: 'evelyn' } })
    expect(profile.broadcasting).toBe(false)
  })

  it('executes strictly non-mutating diagnostic dry runs with accurate dependency & risk diagnostics', async () => {
    const db = await setupFleetDb()

    const execBefore = await db.execution.count()
    const evalBefore = await db.botEvaluation.count()
    const eventBefore = await db.botEvent.count()

    const aiDry = await runPlatformBotDiagnosticDryRun('bot_platform_ai_maya'.replace('maya', 'stock_trader_v1'), {
      prismaClient: db,
      env: {},
    })
    expect(aiDry).toMatchObject({
      dryRun: true,
      mutatedOperationalState: false,
      readiness: 'degraded_dependencies',
      broadcasting: true,
    })
    expect(aiDry.blockReasons[0]).toMatch(/ENABLE_FLAGSHIP_STOCK_TRADER/)

    const ruleDry = await runPlatformBotDiagnosticDryRun(platformFleetIds('tmpl_momentum_buy').botId, {
      prismaClient: db,
      env: {},
    })
    expect(ruleDry).toMatchObject({
      dryRun: true,
      mutatedOperationalState: false,
      readiness: 'ready',
      effectiveMaxOrderNotional: 1_000,
    })

    // Zero writes occurred anywhere
    expect(await db.execution.count()).toBe(execBefore)
    expect(await db.botEvaluation.count()).toBe(evalBefore)
    expect(await db.botEvent.count()).toBe(eventBefore)
  })

  it('compares isolated historical daily_session_v1 experiments cleanly without mutating operational state', async () => {
    const res = await compareHistoricalFleetExperiments({
      sessionsCount: 30,
      baselineSessionsCount: 45,
      programIds: ['bot_platform_ai_evelyn', 'bot_platform_take_profit_rebuy'],
    })

    expect(res.hypothetical).toBe(true)
    expect(res.isolatedFromOperationalPortfolios).toBe(true)
    expect(res.simulationModelVersion).toBe('daily_session_v1')
    expect(res.currentWindow.count).toBe(30)
    expect(res.baselineWindow.count).toBe(45)
    expect(res.defectInactiveCount).toBe(0)
    expect(res.accountingFailuresCount).toBe(0)
    expect(res.comparisons).toHaveLength(2)
    expect(res.comparisons[0].current.fills).toBeGreaterThan(0)
    expect(res.comparisons[0].baseline.fills).toBeGreaterThan(0)
  }, 15_000)
})
