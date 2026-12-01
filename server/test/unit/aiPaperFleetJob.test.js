import { describe, expect, it } from 'vitest'
import { isSchedulableAiBot, runAiPaperFleet } from '../../src/jobs/aiPaperFleetJob.js'
import { resolvePersonalTraderLifecycle } from '../../src/services/ai/personalAiTraderService.js'
import { STRATEGY_ID as MOMENTUM_TEMPLATE_ID } from '../../src/services/ai/strategies/catalystMomentumStrategy.js'
import { AI_STOCK_TRADER_STRATEGY_ID } from '../../src/services/ai/strategies/aiStockTraderStrategy.js'

const CLOSE = new Date('2026-11-24T21:45:00Z')
const OPEN = new Date('2026-11-25T14:50:00Z')

function bot(overrides) {
  return {
    id: 'bot_personal_ai_u1',
    userId: 'u1',
    enabled: true,
    deletedAt: null,
    templateId: AI_STOCK_TRADER_STRATEGY_ID,
    portfolioId: 'p1',
    portfolio: { environment: 'internal_sim', status: 'active' },
    config: { mode: 'paper' },
    ...overrides
  }
}

describe('AI paper fleet', () => {
  it('researches an enabled personal bot from the close pass', async () => {
    const calls = []
    const report = await runAiPaperFleet({ settlePaperOrders: async () => [], simulateSyncs: async () => [],
      pass: 'close',
      now: CLOSE,
      listBots: async () => [bot()],
      settle: async (id) => { calls.push(['settle', id]) },
      researchPersonal: async (row) => { calls.push(['research', row.userId]); return { ok: true } },
      recordFailure: async () => {},
      runScheduledResearch: async () => ({ admitted: [] })
    })
    expect(calls).toEqual([['settle', 'bot_personal_ai_u1'], ['research', 'u1']])
    expect(report.bots[0].researched).toBe(true)
  })

  it('treats a second close on the same session as a no-op when research was already claimed', async () => {
    const report = await runAiPaperFleet({ settlePaperOrders: async () => [], simulateSyncs: async () => [],
      pass: 'close',
      now: CLOSE,
      listBots: async () => [bot()],
      settle: async () => {},
      researchPersonal: async () => ({ ok: true, skipped: true, reason: 'session_already_researched' }),
      recordFailure: async () => {},
      runScheduledResearch: async () => ({ admitted: [] })
    })
    expect(report.ok).toBe(true)
    expect(report.bots[0].researched).toBe(false)
    expect(report.bots[0].reason).toBe('session_already_researched')
  })

  it('settles a paused bot and does not research it', async () => {
    let researched = false
    const report = await runAiPaperFleet({ settlePaperOrders: async () => [], simulateSyncs: async () => [],
      pass: 'close',
      now: CLOSE,
      listBots: async () => [bot({ enabled: false })],
      settle: async () => ({ filledExecutions: [{ id: 'e1' }] }),
      researchPersonal: async () => { researched = true },
      recordFailure: async () => {},
      runScheduledResearch: async () => ({ admitted: [] })
    })
    expect(researched).toBe(false)
    expect(report.bots[0]).toMatchObject({ settled: true, researched: false, reason: 'paused' })
  })

  it('continues after one bot throws', async () => {
    const seen = []
    const momentum = bot({
      id: 'bot_canonical_ai_catalyst_momentum',
      templateId: MOMENTUM_TEMPLATE_ID,
      config: {}
    })
    await runAiPaperFleet({ settlePaperOrders: async () => [], simulateSyncs: async () => [],
      pass: 'close',
      now: CLOSE,
      listBots: async () => [bot(), momentum],
      settle: async (id) => {
        seen.push(id)
        if (id.startsWith('bot_canonical')) throw new Error('momentum down')
      },
      researchPersonal: async () => ({ ok: true }),
      runScheduledResearch: async () => ({ admitted: [] }),
      recordFailure: async (row) => { seen.push(`failed:${row.id}`) }
    })
    expect(seen).toEqual([
      'bot_canonical_ai_catalyst_momentum',
      'failed:bot_canonical_ai_catalyst_momentum',
      'bot_personal_ai_u1'
    ])
  })

  it('does not research on the open pass', async () => {
    let researched = false
    const report = await runAiPaperFleet({ settlePaperOrders: async () => [], simulateSyncs: async () => [],
      pass: 'open',
      now: OPEN,
      listBots: async () => [bot()],
      settle: async () => {},
      researchPersonal: async () => { researched = true },
      recordFailure: async () => {},
      runScheduledResearch: async () => ({ admitted: [] })
    })
    expect(researched).toBe(false)
    expect(report.bots[0].settled).toBe(true)
    expect(report.session).toBe('2026-11-25')
  })

  it('ignores a live-venue bot', () => {
    expect(isSchedulableAiBot(bot({
      portfolio: { environment: 'alpaca_live', accountKind: 'brokerage', status: 'active' }
    }))).toBe(false)
  })

  it('does not research a customer copy of the momentum template', async () => {
    let researched = false
    const report = await runAiPaperFleet({ settlePaperOrders: async () => [], simulateSyncs: async () => [],
      pass: 'close',
      now: CLOSE,
      listBots: async () => [bot({
        id: 'bot_customer_momentum',
        userId: 'customer',
        templateId: MOMENTUM_TEMPLATE_ID,
        config: {}
      })],
      settle: async () => {},
      researchMomentum: async () => { researched = true; return { ok: true } },
      recordFailure: async () => {},
      runScheduledResearch: async () => ({ admitted: [] })
    })
    expect(researched).toBe(false)
    expect(report.bots).toEqual([])
  })

  it('dispatches educational research on the close pass only', async () => {
    const passes = []
    const hook = async () => { passes.push('close'); return { admitted: [{ executed: true }] } }
    const close = await runAiPaperFleet({ settlePaperOrders: async () => [], simulateSyncs: async () => [],
      pass: 'close', now: CLOSE, listBots: async () => [], runScheduledResearch: hook, recordFailure: async () => {}
    })
    await runAiPaperFleet({ settlePaperOrders: async () => [], simulateSyncs: async () => [],
      pass: 'open', now: OPEN, listBots: async () => [bot()], settle: async () => {},
      runScheduledResearch: async () => { passes.push('open'); return { admitted: [] } },
      recordFailure: async () => {}
    })
    expect(passes).toEqual(['close'])
    expect(close.scheduled.admitted).toHaveLength(1)
  })
})

describe('personal trader pause copy', () => {
  const env = {
    ENABLE_USER_AI_TRADERS: 'true',
    ENABLE_AI_PAID_CALLS: 'true',
    AI_USER_TRADER_MONTHLY_BUDGET_CENTS: '50',
    AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '500'
  }

  it('tells a paused bot that queued orders still fill at the next open', () => {
    const life = resolvePersonalTraderLifecycle({
      bot: { enabled: false },
      queuedOrdersCount: 1,
      openPositionsCount: 2,
      env
    })
    expect(life.state).toBe('paused_by_user')
    expect(life.whatHappensNext).toContain('Research stays off')
    expect(life.whatHappensNext).toContain('9:50 a.m. ET')
    expect(life.whatHappensNext).toContain('stay open')
    expect(life.whatHappensNext).not.toContain('session close')
  })
})
