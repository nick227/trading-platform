import { settleDailySimulation } from '../support/settleDailySimulation.js'
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest'
import { useFixtureEngine } from '../support/fixtureEngine.js'
import prisma from '../../src/loaders/prisma.js'
import { registerCustomProvider } from '../../src/services/ai/providers/providerRegistry.js'
import { MockLLMProvider } from '../../src/services/ai/providers/mockProvider.js'
import { executeAiStrategyCycle, getOrCreateCanonicalAiBot, getAiDecisionsHistory, nextTradingSession } from '../../src/services/ai/aiBotService.js'
import { validateAiDecisionOutput } from '../../src/services/ai/strategies/catalystMomentumStrategy.js'
import { getPublicStrategy, listPublicStrategies } from '../../src/services/strategyEvidenceService.js'
import { SimulatedBroker } from '../../../worker/src/broker/simulatedBroker.js'
import createFastifyApp from '../../src/loaders/fastify.js'
import registerRoutes from '../../src/loaders/routes.js'

describe('AI Catalyst & Momentum Strategy Integration', () => {
  // Recorded Alpha Engine bars, not whatever engine happens to be reachable.
  let restoreEngine
  beforeAll(() => { restoreEngine = useFixtureEngine() })
  afterAll(() => restoreEngine?.())

  const origBrokerMode = process.env.BROKER_MODE
  const origSimSession = process.env.SIM_REPLAY_SESSION

  beforeEach(async () => {
    process.env.BROKER_MODE = 'simulated'
    process.env.SIM_REPLAY_SESSION = 'latest'
    // Ensure clean state for AI bot executions
    const execs = await prisma.execution.findMany({ where: { botId: 'bot_test_ai_strat_int' }, select: { id: true } })
    const execIds = execs.map(e => e.id)
    if (execIds.length > 0) {
      await prisma.executionAudit.deleteMany({ where: { executionId: { in: execIds } } })
      await prisma.botEvent.deleteMany({ where: { executionId: { in: execIds } } })
      await prisma.execution.deleteMany({ where: { id: { in: execIds } } })
    }
    await prisma.botEvent.deleteMany({ where: { botId: 'bot_test_ai_strat_int' } })
  })

  afterEach(() => {
    process.env.BROKER_MODE = origBrokerMode
    process.env.SIM_REPLAY_SESSION = origSimSession
  })

  it('computes nextTradingSession correctly avoiding look-ahead', () => {
    // Friday rolls to Monday
    expect(nextTradingSession('2026-11-20')).toBe('2026-11-23')
    // Monday rolls to Tuesday
    expect(nextTradingSession('2026-11-23')).toBe('2026-11-24')
    // Thanksgiving is closed: Wednesday rolls to Friday
    expect(nextTradingSession('2026-11-25')).toBe('2026-11-27')
    // Christmas Friday: Thursday rolls to Monday
    expect(nextTradingSession('2026-12-24')).toBe('2026-12-28')
  })

  it('validates and sanitizes AI decision schema enforcing universe and rules', () => {
    const context = {
      asOfSession: '2026-11-20',
      symbols: [{ symbol: 'SPY' }, { symbol: 'NVDA' }, { symbol: 'AAPL' }],
      portfolio: {
        allocatedCapital: 10000,
        cash: 10000,
        positions: [{ symbol: 'AAPL', quantity: 10 }]
      }
    }

    const rawOutput = {
      asOfSession: '2026-11-20',
      marketSummary: 'Consolidating near resistance',
      symbolEvaluations: [
        {
          symbol: 'NVDA',
          action: 'BUY',
          confidence: 0.85,
          targetAllocationPct: 0.15,
          thesis: 'Datacenter momentum',
          evidence: ['Above SMA20']
        },
        {
          symbol: 'AAPL',
          action: 'SELL',
          confidence: 0.70,
          thesis: 'Reversal detected',
          evidence: ['Below SMA50']
        },
        {
          symbol: 'SPY',
          action: 'HOLD',
          confidence: 0.60,
          thesis: 'Neutral market',
          evidence: ['Choppy index action']
        }
      ],
      selectedDecisions: [
        {
          symbol: 'NVDA',
          action: 'BUY',
          confidence: 0.85,
          targetAllocationPct: 0.15,
          thesis: 'Datacenter momentum',
          evidence: ['Above SMA20']
        },
        {
          symbol: 'AAPL',
          action: 'SELL',
          confidence: 0.70,
          thesis: 'Reversal detected',
          evidence: ['Below SMA50']
        }
      ]
    }

    const sanitized = validateAiDecisionOutput(rawOutput, context)
    expect(sanitized.symbolEvaluations).toHaveLength(3)
    expect(sanitized.selectedDecisions).toHaveLength(2)
    expect(sanitized.selectedDecisions[0].symbol).toBe('NVDA')
    expect(sanitized.selectedDecisions[0].action).toBe('BUY')
    expect(sanitized.selectedDecisions[1].symbol).toBe('AAPL')
    expect(sanitized.selectedDecisions[1].action).toBe('SELL')
  })

  it('blocks SELL orders for symbols not currently held', () => {
    const context = {
      asOfSession: '2026-11-20',
      symbols: [{ symbol: 'SPY' }, { symbol: 'NVDA' }],
      portfolio: {
        allocatedCapital: 10000,
        cash: 10000,
        positions: [] // Empty portfolio
      }
    }

    const rawOutput = {
      asOfSession: '2026-11-20',
      marketSummary: 'Risk-off market',
      symbolEvaluations: [
        { symbol: 'NVDA', action: 'SELL', confidence: 0.8, thesis: 'No holding' }
      ],
      selectedDecisions: [
        { symbol: 'NVDA', action: 'SELL', confidence: 0.8, thesis: 'No holding' }
      ]
    }

    const sanitized = validateAiDecisionOutput(rawOutput, context)
    // Selected decisions should filter out the invalid SELL
    expect(sanitized.selectedDecisions).toHaveLength(0)
  })

  it('executes AI cycle, records audit trail, and queues valid executable orders', { timeout: 60_000 }, async () => {
    const mockDecision = {
      asOfSession: '2026-11-20',
      marketSummary: 'Selective opportunity in megacap tech',
      symbolEvaluations: [
        {
          symbol: 'SPY',
          action: 'HOLD',
          confidence: 0.65,
          targetAllocationPct: 0,
          entryType: 'next_open',
          exitRule: { takeProfitPct: 6, stopLossPct: 3 },
          thesis: 'Index consolidating, preserve cash',
          evidence: ['SPY neutral trend']
        },
        {
          symbol: 'NVDA',
          action: 'BUY',
          confidence: 0.88,
          targetAllocationPct: 0.15,
          entryType: 'next_open',
          exitRule: { takeProfitPct: 10, stopLossPct: 4 },
          thesis: 'Strong AI datacenter demand with volume expansion',
          evidence: ['Volume ratio 1.5x', 'Strong cash flow guidance']
        }
      ],
      selectedDecisions: [
        {
          symbol: 'NVDA',
          action: 'BUY',
          confidence: 0.88,
          targetAllocationPct: 0.15,
          entryType: 'next_open',
          exitRule: { takeProfitPct: 10, stopLossPct: 4 },
          thesis: 'Strong AI datacenter demand with volume expansion',
          evidence: ['Volume ratio 1.5x', 'Strong cash flow guidance']
        }
      ]
    }

    registerCustomProvider('test_mock', new MockLLMProvider({ fixedResponse: mockDecision }))

    // Reset the fixture bot every run: a row left by an older run can point at a
    // stale owner or portfolio, which admission (correctly) refuses.
    const canonical = await getOrCreateCanonicalAiBot({ prismaClient: prisma })
    const fixture = {
      userId: canonical.user.id,
      portfolioId: canonical.portfolio.id,
      templateId: 'tmpl_ai_catalyst_momentum',
      name: 'AI Test Bot',
      botType: 'strategy_based',
      enabled: true,
      deletedAt: null,
      config: { allocatedAmount: 10000, maxOrderNotional: 2000 }
    }
    const bot = await prisma.bot.upsert({
      where: { id: 'bot_test_ai_strat_int' },
      update: fixture,
      create: { id: 'bot_test_ai_strat_int', ...fixture }
    })

    const res = await executeAiStrategyCycle({
      botId: bot.id,
      session: '2026-11-20',
      providerName: 'test_mock',
      dryRun: false,
      prismaClient: prisma
    })

    expect(res.ok).toBe(true)
    expect(res.model).toBe('mock-llm-v1')
    expect(res.evaluationsCount).toBe(2)
    expect(res.holdCount).toBe(1)
    expect(res.actionableCount).toBe(1)
    expect(res.createdExecutions).toHaveLength(1)

    const created = res.createdExecutions[0]
    expect(created.symbol).toBe('NVDA')
    expect(created.direction).toBe('buy')
    expect(created.targetSession > '2026-11-23').toBe(true) // Old research cannot backdate current acceptance

    // Verify execution exists in DB
    const dbExec = await prisma.execution.findUnique({ where: { id: created.id } })
    expect(dbExec).not.toBeNull()
    expect(dbExec.ticker).toBe('NVDA')
    expect(dbExec.direction).toBe('buy')
    expect(dbExec.status).toBe('queued')
    expect(dbExec.simSession).toBe(created.targetSession)
    expect(dbExec.simulationEligibleAt > dbExec.simulationAcceptedAt).toBe(true)

    const updatedExec = await settleDailySimulation(prisma, dbExec, 142.50)
    expect(updatedExec.status).toBe('filled')
    expect(updatedExec.filledPrice).toBe(142.50)
    expect(updatedExec.simulationObservationId).toMatch(/^simobs_/)

    // Verify audit events exist in BotEvent
    const events = await getAiDecisionsHistory(bot.id)
    expect(events.length).toBeGreaterThanOrEqual(1)
    const cycleEvent = events.find(e => e.metadata?.model)
    expect(cycleEvent).toBeDefined()
    expect(cycleEvent.metadata.model).toBe('mock-llm-v1')
    expect(cycleEvent.metadata.strategy).toBe('tmpl_ai_catalyst_momentum')
  }, 35_000)

  it('serves AI strategy in public catalog and strategy detail without login', async () => {
    const list = await listPublicStrategies()
    const aiStrat = list.find(s => s.templateId === 'tmpl_ai_catalyst_momentum')
    expect(aiStrat).toBeDefined()
    expect(aiStrat.name).toMatch(/AI (Catalyst & Momentum|Momentum & Technical Breakout)/)
    expect(aiStrat.tags).toContain('ai')
    if (aiStrat.version) {
      expect(aiStrat.version.backtestable).toBe(false)
      expect(aiStrat.version.reason).toContain('Autonomous AI strategies are evaluated on verified forward paper trading')
    }

    const detail = await getPublicStrategy('tmpl_ai_catalyst_momentum')
    expect(detail).not.toBeNull()
    expect(detail.name).toMatch(/AI (Catalyst & Momentum|Momentum & Technical Breakout)/)
    expect(detail.definition.config.signalSource).toBe('ai_catalyst_momentum')
    expect(detail.version.backtestable).toBe(false)
  })

  it('exposes AI decisions and status through HTTP routes', async () => {
    const app = await createFastifyApp()
    await registerRoutes(app)

    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/ai/strategies/tmpl_ai_catalyst_momentum/status'
    })
    expect(statusRes.statusCode).toBe(200)
    const statusData = JSON.parse(statusRes.payload)
    expect(statusData.success).toBe(true)
    expect(statusData.data.templateId).toBe('tmpl_ai_catalyst_momentum')
    // The route reports the canonical bot's configured capital (100000 when freshly
    // created; an existing bot's config is never rewritten by getOrCreateCanonicalAiBot).
    const { bot: canonicalBot } = await getOrCreateCanonicalAiBot({ prismaClient: prisma })
    expect(statusData.data.capitalAllocated).toBe(Number(canonicalBot.config.allocatedAmount))

    const decisionsRes = await app.inject({
      method: 'GET',
      url: '/api/ai/strategies/tmpl_ai_catalyst_momentum/decisions'
    })
    expect(decisionsRes.statusCode).toBe(200)
    const decisionsData = JSON.parse(decisionsRes.payload)
    expect(decisionsData.success).toBe(true)
    expect(decisionsData.data.templateId).toBe('tmpl_ai_catalyst_momentum')
    expect(Array.isArray(decisionsData.data.decisions)).toBe(true)

    await app.close()
  })
})
