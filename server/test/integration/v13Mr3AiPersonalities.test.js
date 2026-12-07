import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { AI_PERSONALITY_ROSTER } from '../../src/services/community/personalityRoster.js'
import { ensurePlatformAiPersonalities } from '../../src/services/platformFleetService.js'
import { runAiPaperFleet } from '../../src/jobs/aiPaperFleetJob.js'
import { runStockTraderDailyJob } from '../../src/jobs/aiStockTraderDailyJob.js'
import { getExpectedCompletedExchangeSession } from '../../src/utils/marketCalendar.js'
import { EVALUATION_KINDS } from '../../src/services/fleet/botEvaluationService.js'

const seed = JSON.parse(readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8'))
const templates = Array.isArray(seed) ? seed : seed.templates

const makeBars = (session, basePrice = 150) => Array.from({ length: 75 }, (_, i) => {
  const date = new Date(Date.parse(`${session}T00:00:00Z`) - (74 - i) * 86_400_000).toISOString().slice(0, 10)
  const close = basePrice + i * 0.5
  return [date, close, close + 1, close - 1, close, 5_000_000]
})

describe('MR3 independent AI personalities & recorded evaluations', () => {
  let db

  beforeEach(async () => {
    db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })
    await ensurePlatformAiPersonalities({ prismaClient: db })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('executes all 8 AI personalities independently with persona prompts, isolated portfolios, weekly cadence, and meaningful evaluations', async () => {
    // 2026-12-02T23:30Z = 18:30 ET on Wednesday -> expected session 2026-12-02 (mid-week for Eleanor)
    const wedClose = new Date('2026-12-02T23:30:00Z')
    vi.useFakeTimers({ toFake: ['Date'], now: wedClose })
    const wedSession = getExpectedCompletedExchangeSession(wedClose)
    expect(wedSession).toBe('2026-12-02')

    const promptsByBot = new Map()
    const engine = {
      getDailyBars: vi.fn(async (sym) => ({
        bars: makeBars(wedSession, sym === 'SPY' ? 600 : 180)
      })),
      getSessionClose: vi.fn(async (sym) => ({ ticker: sym, session: wedSession, close: 180, volume: 5_000_000, avgVolume20: 4_000_000 }))
    }
    const usageGovernor = {
      reserve: vi.fn(async ({ botId }) => ({ id: `res_${botId}`, botId, period: '2026-12', reservedCents: 5 })),
      settle: vi.fn(async () => ({ settled: true }))
    }
    const evidenceStub = { assemble: async () => ({ records: [] }) }

    const runWithPrompts = async (bot, ctx) => {
      const firstSym = bot.config.universe.symbols[0]
      let callCount = 0
      const provider = {
        completeStructured: vi.fn(async ({ systemPrompt }) => {
          callCount += 1
          if (callCount === 1) {
            return {
              model: 'mock-gpt',
              usage: { prompt_tokens: 50, completion_tokens: 30 },
              structured: { focus: `Review ${firstSym}`, requests: [] }
            }
          }
          promptsByBot.set(bot.id, systemPrompt)
          return {
            model: 'mock-gpt',
            usage: { prompt_tokens: 100, completion_tokens: 80 },
            structured: {
              marketSummary: `Review for ${bot.config.personality?.handle}`,
              decisions: [{
                symbol: firstSym,
                action: bot.config.personality?.handle === 'maya' || bot.config.personality?.handle === 'adrian' ? 'BUY' : 'HOLD',
                confidence: 0.80,
                targetAllocationPct: 0.08,
                thesis: `Thesis for ${firstSym}`,
                evidence: ['20-day relative strength'],
                risks: ['Market pullback'],
                exitRule: { takeProfitPct: 8, stopLossPct: 4 }
              }]
            }
          }
        })
      }
      return runStockTraderDailyJob({
        env: ctx.env,
        now: ctx.now,
        prismaClient: ctx.prismaClient,
        engine: ctx.engine,
        provider,
        externalEvidenceRegistry: evidenceStub,
        botLoader: async () => ({ bot, portfolio: bot.portfolio }),
        fillLoader: async () => [],
        accountant: () => ({ hasFills: false, openPositions: {} }),
        pendingProcessor: async () => ({ filledExecutions: [], failedExecutions: [] }),
        riskEvaluator: async () => ({ allowed: true }),
        usageGovernor
      })
    }

    const momentumCalls = []
    const report = await runAiPaperFleet({
      pass: 'close',
      env: { ENABLE_FLAGSHIP_STOCK_TRADER: 'true', ENABLE_AI_PAID_CALLS: 'true' },
      now: wedClose,
      prismaClient: db,
      engine,
      researchMomentum: async (bot) => {
        momentumCalls.push(bot.id)
        return { ok: true, skipped: false, cycle: { actionableCount: 0, createdExecutions: [] } }
      },
      researchFlagship: runWithPrompts,
      settle: async () => ({ filledExecutions: [] }),
      settlePaperOrders: async () => ({ ok: true }),
      simulateSyncs: async () => [],
      runScheduledResearch: async () => ({ ok: true, admitted: [] }),
    })

    expect(report.ok).toBe(true)
    expect(report.bots).toHaveLength(8)
    expect(momentumCalls).toEqual(['bot_canonical_ai_catalyst_momentum'])

    // Every personality got a distinct persona-enriched system prompt (except Eleanor who is weekly cadence)
    expect(promptsByBot.size).toBe(6)
    expect(promptsByBot.get('bot_platform_ai_marcus')).toContain('@marcus')
    expect(promptsByBot.get('bot_platform_ai_marcus')).toContain('Independently verify research claims')
    expect(promptsByBot.get('bot_platform_ai_adrian')).toContain('@adrian')
    expect(promptsByBot.get('bot_platform_ai_adrian')).toContain('Track newly disclosed, escalated, and quantified risk factors')

    // Every single one of the 8 AI bots has a recorded BotEvaluation for Wednesday
    const closeEvals = await db.botEvaluation.findMany({
      where: { session: wedSession, evaluationKind: EVALUATION_KINDS.SCHEDULED_AI_CLOSE }
    })
    expect(closeEvals).toHaveLength(8)

    // Eleanor skipped mid-week with explicit cadence_not_due
    const eleanorEval = closeEvals.find((e) => e.botId === 'bot_platform_ai_eleanor')
    expect(eleanorEval).toMatchObject({ outcome: 'hold', reasonCode: 'cadence_not_due' })

    // Maya and Adrian admitted v1.2 orders strictly into their own isolated portfolios
    const mayaExecs = await db.execution.findMany({ where: { botId: 'bot_platform_ai_stock_trader_v1' } })
    const adrianExecs = await db.execution.findMany({ where: { botId: 'bot_platform_ai_adrian' } })
    const marcusExecs = await db.execution.findMany({ where: { botId: 'bot_platform_ai_marcus' } })
    expect(mayaExecs).toHaveLength(1)
    expect(adrianExecs).toHaveLength(1)
    expect(marcusExecs).toHaveLength(0)
    expect(mayaExecs[0]).toMatchObject({
      ticker: 'QQQ',
      userId: 'usr_platform_ai_maya',
      portfolioId: 'port_platform_ai_stock_trader_v1',
      simulationContractVersion: 1,
      simulationModelVersion: 'daily_session_v1',
    })
    expect(adrianExecs[0]).toMatchObject({
      ticker: 'QQQ',
      userId: 'usr_platform_ai_adrian',
      portfolioId: 'port_platform_ai_adrian',
      simulationContractVersion: 1,
      simulationModelVersion: 'daily_session_v1',
    })

    // On Friday (final session of week), Eleanor runs her weekly research cycle
    const friClose = new Date('2026-12-04T23:30:00Z')
    vi.setSystemTime(friClose)
    const friSession = getExpectedCompletedExchangeSession(friClose)
    const friEngine = {
      getDailyBars: vi.fn(async () => ({ bars: makeBars(friSession, 180) })),
      getSessionClose: vi.fn(async (sym) => ({ ticker: sym, session: friSession, close: 180, volume: 5_000_000, avgVolume20: 4_000_000 }))
    }
    await runAiPaperFleet({
      pass: 'close',
      env: { ENABLE_FLAGSHIP_STOCK_TRADER: 'true', ENABLE_AI_PAID_CALLS: 'true' },
      now: friClose,
      prismaClient: db,
      engine: friEngine,
      researchMomentum: async () => ({ ok: true, cycle: { actionableCount: 0, createdExecutions: [] } }),
      researchFlagship: runWithPrompts,
      settle: async () => ({ filledExecutions: [] }),
      settlePaperOrders: async () => ({ ok: true }),
      simulateSyncs: async () => [],
      runScheduledResearch: async () => ({ ok: true, admitted: [] }),
    })
    expect(promptsByBot.has('bot_platform_ai_eleanor')).toBe(true)
    const eleanorFri = await db.botEvaluation.findUnique({
      where: {
        botId_evaluationKind_session_symbolScope: {
          botId: 'bot_platform_ai_eleanor',
          evaluationKind: EVALUATION_KINDS.SCHEDULED_AI_CLOSE,
          session: friSession,
          symbolScope: 'UNIVERSE',
        }
      }
    })
    expect(eleanorFri?.reasonCode).not.toBe('cadence_not_due')

    // Open pass records scheduled_ai_open evaluations for all 8 personalities
    const friOpen = new Date('2026-12-04T14:50:00Z')
    vi.setSystemTime(friOpen)
    await runAiPaperFleet({
      pass: 'open',
      now: friOpen,
      prismaClient: db,
      engine: friEngine,
      settle: async () => ({ filledExecutions: [] }),
      settlePaperOrders: async () => ({ ok: true }),
      simulateSyncs: async () => [],
    })
    const openEvals = await db.botEvaluation.findMany({
      where: { session: '2026-12-04', evaluationKind: EVALUATION_KINDS.SCHEDULED_AI_OPEN }
    })
    expect(openEvals).toHaveLength(8)
  })

  it('isolates failures to the failing personality and records provider_disabled when flags are off', async () => {
    const closeAt = new Date('2026-12-02T23:30:00Z')
    const session = getExpectedCompletedExchangeSession(closeAt)

    // 1. Flags off -> all 7 flagship personalities record provider_disabled without calling provider
    await runAiPaperFleet({
      pass: 'close',
      env: {},
      now: closeAt,
      prismaClient: db,
      researchMomentum: async () => ({ ok: true, cycle: { actionableCount: 0, createdExecutions: [] } }),
      settle: async () => ({ filledExecutions: [] }),
      settlePaperOrders: async () => ({ ok: true }),
      simulateSyncs: async () => [],
      runScheduledResearch: async () => ({ ok: true, admitted: [] }),
    })

    const disabledEvals = await db.botEvaluation.findMany({
      where: { session, outcome: 'provider_disabled' }
    })
    expect(disabledEvals).toHaveLength(7)

    // 2. One personality throws -> records error for that bot while others still succeed
    const res = await runAiPaperFleet({
      pass: 'close',
      env: { ENABLE_FLAGSHIP_STOCK_TRADER: 'true', ENABLE_AI_PAID_CALLS: 'true' },
      now: new Date('2026-12-03T23:30:00Z'),
      prismaClient: db,
      researchMomentum: async () => ({ ok: true, cycle: { actionableCount: 0, createdExecutions: [] } }),
      researchFlagship: async (bot) => {
        if (bot.id === 'bot_platform_ai_claire') throw new Error('simulated_personality_fault')
        return { ok: true, orders: { queued: [] } }
      },
      settle: async () => ({ filledExecutions: [] }),
      settlePaperOrders: async () => ({ ok: true }),
      simulateSyncs: async () => [],
      runScheduledResearch: async () => ({ ok: true, admitted: [] }),
      recordFailure: async () => {},
    })

    expect(res.ok).toBe(false)
    expect(res.bots.filter((b) => b.ok !== false)).toHaveLength(7)
    const claireErr = await db.botEvaluation.findUnique({
      where: {
        botId_evaluationKind_session_symbolScope: {
          botId: 'bot_platform_ai_claire',
          evaluationKind: EVALUATION_KINDS.SCHEDULED_AI_CLOSE,
          session: '2026-12-03',
          symbolScope: 'UNIVERSE',
        }
      }
    })
    expect(claireErr).toMatchObject({ outcome: 'error', reasonCode: 'cycle_error' })
    expect(AI_PERSONALITY_ROSTER).toHaveLength(8)
  })
})
