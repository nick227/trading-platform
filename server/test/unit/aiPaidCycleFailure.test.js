import { describe, expect, it, vi } from 'vitest'
import { classifyProviderFailure } from '../../src/services/ai/aiProviderCall.js'
import { createAiUsageGovernor } from '../../src/services/ai/aiUsageGovernor.js'
import { runStockTraderResearch } from '../../src/services/ai/stockTraderResearchService.js'
import { createAiStockTraderConfig } from '../../src/services/ai/strategies/aiStockTraderStrategy.js'

const env = {
  ENABLE_FLAGSHIP_STOCK_TRADER: 'true',
  ENABLE_AI_PAID_CALLS: 'true',
  AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '100',
  AI_STOCK_TRADER_BOT_BUDGET_CENTS: '25',
  AI_STOCK_TRADER_RESERVE_CENTS_PER_CALL: '5'
}

function makeDb() {
  const calls = []
  const tx = {
    aiUsageCall: {
      create: vi.fn(async ({ data }) => { calls.push({ ...data }); return data }),
      updateMany: vi.fn(async ({ data }) => {
        Object.assign(calls[0], data)
        return { count: 1 }
      })
    },
    aiUsageBucket: {
      upsert: vi.fn(async () => ({})),
      update: vi.fn(async () => ({}))
    },
    $executeRaw: vi.fn(async () => 1)
  }
  return { calls, tx, $transaction: async fn => fn(tx) }
}

describe('paid cycle provider failure', () => {
  it('classifies timeout, rate limit, server, and malformed responses as releasable', () => {
    expect(classifyProviderFailure(Object.assign(new Error('slow'), { providerOutcome: 'release', providerFailure: 'timeout' }))).toBe('timeout')
    expect(classifyProviderFailure(Object.assign(new Error('HTTP 429'), { status: 429 }))).toBe('rate_limit')
    expect(classifyProviderFailure(Object.assign(new Error('HTTP 500'), { status: 503 }))).toBe('unavailable')
    expect(classifyProviderFailure(new Error('Failed to parse OpenAI JSON output'))).toBe('malformed')
    expect(classifyProviderFailure(new Error('socket hang up'))).toBe('uncertain')
  })

  it('leaves a queryable zero-order cycle and does not call the provider again', async () => {
    const db = makeDb()
    const governor = createAiUsageGovernor({ prismaClient: db, env, now: () => new Date('2026-11-26T12:00:00Z') })
    const provider = {
      completeStructured: vi.fn(async () => {
        throw Object.assign(new Error('OpenAI API returned HTTP 429'), { status: 429, providerOutcome: 'release', providerFailure: 'rate_limit' })
      })
    }
    const executions = []
    let persisted = null
    const prismaClient = {
      botEvent: { findMany: vi.fn(async () => []),
        findUnique: vi.fn(async () => persisted),
        create: vi.fn(async ({ data }) => { persisted = data; return data }),
        updateMany: vi.fn(async ({ data }) => { persisted = { ...persisted, ...data }; return { count: 1 } })
      },
      execution: { create: vi.fn(async ({ data }) => { executions.push(data); return data }) }
    }
    const bot = {
      id: 'bot-flagship', userId: 'usr-flagship', portfolioId: 'portfolio-flagship',
      enabled: true, config: createAiStockTraderConfig()
    }
    const opts = {
      bot,
      portfolio: { id: 'portfolio-flagship' },
      screening: { asOfSession: '2026-11-25', shortlist: [{ symbol: 'AAPL', eligible: true, inUniverse: true }], ranking: [], excluded: [] },
      portfolioSnapshot: { asOfSession: '2026-11-25', cash: 10000, positions: [] },
      provider, prismaClient, usageGovernor: governor
    }

    await expect(runStockTraderResearch(opts)).rejects.toThrow(/429/)
    expect(provider.completeStructured).toHaveBeenCalledTimes(1)
    expect(executions).toHaveLength(0)
    expect(persisted.metadata.status).toBe('failed')
    expect(db.calls[0]).toMatchObject({
      botId: 'bot-flagship', userId: 'usr-flagship', status: 'released', actualCents: 0, failure: 'rate_limit'
    })
    expect(db.calls[0].cycleId).toMatch(/^req_stock_/)

    const second = await runStockTraderResearch(opts)
    expect(second).toMatchObject({ ok: false, reason: 'research_claim_exists' })
    expect(provider.completeStructured).toHaveBeenCalledTimes(1)
    expect(db.calls.filter(row => row.status === 'reserved')).toHaveLength(0)
    expect(executions).toHaveLength(0)
  })

  it('does not close the cycle when the budget is exhausted before the provider call', async () => {
    const db = makeDb()
    db.tx.$executeRaw.mockResolvedValue(0)
    const governor = createAiUsageGovernor({ prismaClient: db, env, now: () => new Date('2026-11-26T12:00:00Z') })
    const provider = { completeStructured: vi.fn() }
    let persisted = null
    const prismaClient = {
      botEvent: { findMany: vi.fn(async () => []),
        findUnique: vi.fn(async () => persisted),
        create: vi.fn(async ({ data }) => { persisted = data; return data }),
        deleteMany: vi.fn(async () => { persisted = null; return { count: 1 } }),
        updateMany: vi.fn(async ({ data }) => { persisted = { ...persisted, ...data }; return { count: 1 } })
      }
    }
    const result = await runStockTraderResearch({
      bot: { id: 'bot-flagship', userId: 'usr-flagship', portfolioId: 'portfolio-flagship', enabled: true, config: createAiStockTraderConfig() },
      portfolio: { id: 'portfolio-flagship' },
      screening: { asOfSession: '2026-11-25', shortlist: [{ symbol: 'AAPL', eligible: true, inUniverse: true }], ranking: [], excluded: [] },
      portfolioSnapshot: { asOfSession: '2026-11-25', cash: 10000, positions: [] },
      provider, prismaClient, usageGovernor: governor
    })
    expect(result).toMatchObject({ ok: false, skipped: true, reason: 'ai_spend_not_ready' })
    expect(provider.completeStructured).not.toHaveBeenCalled()
    expect(persisted).toBeNull()
    expect(db.calls.every(row => row.status !== 'released' && row.status !== 'completed')).toBe(true)
  })

  it('skips a stock-trader cycle when the SPY bar is not the session', async () => {
    const provider = { completeStructured: vi.fn() }
    const governor = { reserve: vi.fn(), assertReady() {} }
    const result = await runStockTraderResearch({
      bot: { id: 'bot', userId: 'usr', portfolioId: 'p', enabled: true, config: createAiStockTraderConfig() },
      portfolio: { id: 'p' },
      screening: { asOfSession: '2026-11-25', shortlist: [], ranking: [], excluded: [] },
      portfolioSnapshot: { asOfSession: '2026-11-25', cash: 10000, positions: [] },
      provider,
      prismaClient: { botEvent: { findMany: vi.fn(async () => []), findUnique: vi.fn(), create: vi.fn() } },
      usageGovernor: governor,
      engine: { getDailyBars: async () => ({ bars: [['2026-11-23', 100]] }) }
    })
    expect(result).toMatchObject({ ok: false, skipped: true, reason: 'market_data_not_fresh' })
    expect(provider.completeStructured).not.toHaveBeenCalled()
    expect(governor.reserve).not.toHaveBeenCalled()
  })
})
