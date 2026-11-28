import { describe, expect, it, vi } from 'vitest'
import { createAiUsageGovernor } from '../../src/services/ai/aiUsageGovernor.js'

const attribution = { botId: 'bot-x', userId: 'usr-x', cycleId: 'cycle-x', model: 'gpt-4o-mini' }

const env = {
  ENABLE_FLAGSHIP_STOCK_TRADER: 'true',
  ENABLE_AI_PAID_CALLS: 'true',
  AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '100',
  AI_STOCK_TRADER_BOT_BUDGET_CENTS: '25',
  AI_STOCK_TRADER_RESERVE_CENTS_PER_CALL: '5'
}

function makeDb({ permitted = true, denyScope = null } = {}) {
  const calls = []
  const buckets = []
  const tx = {
    aiUsageCall: {
      create: vi.fn(async ({ data }) => { calls.push(data); return data }),
      updateMany: vi.fn(async () => ({ count: 1 }))
    },
    aiUsageBucket: {
      upsert: vi.fn(async () => ({})),
      update: vi.fn(async ({ where, data }) => { buckets.push({ where, data }) })
    },
    $executeRaw: vi.fn(async (_query, ...values) => {
      if (!permitted) return 0
      if (denyScope && values.some(value => typeof value === 'string' && value.includes(denyScope))) return 0
      return 1
    })
  }
  return { tx, calls, buckets, $transaction: async fn => fn(tx) }
}

describe('flagship AI usage governor', () => {
  it('requires two explicit enable flags and positive budgets', async () => {
    const db = makeDb()
    const governor = createAiUsageGovernor({ prismaClient: db, env: { ...env, ENABLE_AI_PAID_CALLS: 'false' } })
    await expect(governor.reserve({ ...attribution, jobKey: 'job-x' })).rejects.toThrow(/not enabled/)
    expect(db.calls).toHaveLength(0)
  })

  it('atomically reserves both platform and bot scope and settles actual usage', async () => {
    const db = makeDb()
    const governor = createAiUsageGovernor({ prismaClient: db, env, now: () => new Date('2026-11-26T12:00:00Z') })
    const res = await governor.reserve({ ...attribution, jobKey: 'job-x' })
    expect(db.tx.$executeRaw).toHaveBeenCalledTimes(2)
    expect(db.calls[0]).toMatchObject({ period: '2026-11', userId: 'usr-x', cycleId: 'cycle-x' })
    const settled = await governor.settle(res, { usage: { prompt_tokens: 150, completion_tokens: 50 } })
    expect(settled.settled).toBe(true)
    expect(settled.actualCents).toBe(1)
    expect(db.buckets).toHaveLength(2)
    expect(db.buckets[0].data.reservedCents.decrement).toBe(5)
  })

  it('rejects when either atomic budget update cannot reserve', async () => {
    const db = makeDb({ permitted: false })
    const governor = createAiUsageGovernor({ prismaClient: db, env })
    await expect(governor.reserve({ ...attribution, jobKey: 'too-expensive' })).rejects.toThrow(/exhausted/)
  })

  it('charges full reservation when provider outcome is uncertain', async () => {
    const db = makeDb()
    const governor = createAiUsageGovernor({ prismaClient: db, env })
    const res = await governor.reserve({ ...attribution, jobKey: 'uncertain' })
    const settled = await governor.settle(res, { uncertain: true })
    expect(settled.status).toBe('uncertain')
    expect(settled.actualCents).toBe(res.reservedCents)
  })

  it('refuses momentum, flagship, and personal calls before writing a reservation', async () => {
    const db = makeDb()
    const off = { ...env, ENABLE_AI_PAID_CALLS: 'false', ENABLE_USER_AI_TRADERS: 'true', AI_USER_TRADER_MONTHLY_BUDGET_CENTS: '25' }
    const engines = [
      createAiUsageGovernor({ audience: 'momentum', prismaClient: db, env: off }),
      createAiUsageGovernor({ audience: 'flagship', prismaClient: db, env: off }),
      createAiUsageGovernor({ audience: 'personal', userId: 'user-a', prismaClient: db, env: off })
    ]
    for (const governor of engines) {
      await expect(governor.reserve({ ...attribution, jobKey: 'job-x' })).rejects.toThrow(/not enabled/)
    }
    expect(db.calls).toHaveLength(0)
  })

  it('refuses momentum when the budget is missing and still reserves when only the flagship flag is off', async () => {
    const missing = makeDb()
    const withoutBudget = { ...env, AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '0' }
    const blocked = createAiUsageGovernor({ audience: 'momentum', prismaClient: missing, env: withoutBudget })
    await expect(blocked.reserve({ ...attribution, jobKey: 'missing' })).rejects.toThrow(/budget/)
    expect(missing.calls).toHaveLength(0)

    const db = makeDb()
    const flagshipOff = { ...env, ENABLE_FLAGSHIP_STOCK_TRADER: 'false' }
    const momentum = createAiUsageGovernor({ audience: 'momentum', prismaClient: db, env: flagshipOff })
    await momentum.reserve({ ...attribution, jobKey: 'momentum' })
    const flagship = createAiUsageGovernor({ prismaClient: db, env: flagshipOff })
    await expect(flagship.reserve({ ...attribution, jobKey: 'flagship' })).rejects.toThrow(/not enabled/)
    expect(db.calls).toHaveLength(1)
  })

  it('releases a failed call without spending the reservation', async () => {
    const db = makeDb()
    const governor = createAiUsageGovernor({ audience: 'momentum', prismaClient: db, env })
    const reserved = await governor.reserve({ ...attribution, jobKey: 'rate-limit' })
    const released = await governor.release(reserved, { failure: 'rate_limit' })
    expect(released).toMatchObject({ settled: true, status: 'released', actualCents: 0 })
    const spend = db.buckets.find(row => row.data.spentCents)
    expect(spend).toBeUndefined()
    expect(db.buckets.at(-1).data.reservedCents.decrement).toBe(5)
  })

  it('keeps another user reservation when one user budget is exhausted', async () => {
    const db = makeDb({ denyScope: 'user_trader:user-a:' })
    const personalEnv = {
      ...env,
      ENABLE_USER_AI_TRADERS: 'true',
      AI_USER_TRADER_MONTHLY_BUDGET_CENTS: '25'
    }
    const now = () => new Date('2026-11-26T12:00:00Z')
    const blocked = createAiUsageGovernor({ audience: 'personal', userId: 'user-a', prismaClient: db, env: personalEnv, now })
    const open = createAiUsageGovernor({ audience: 'personal', userId: 'user-b', prismaClient: db, env: personalEnv, now })
    await expect(blocked.reserve({ botId: 'bot-a', cycleId: 'cycle-a', jobKey: 'cycle-a', model: 'gpt-4o-mini' })).rejects.toThrow(/user-a/)
    const kept = await open.reserve({ botId: 'bot-b', cycleId: 'cycle-b', jobKey: 'cycle-b', model: 'gpt-4o-mini' })
    expect(kept).toMatchObject({ userId: 'user-b', cycleId: 'cycle-b' })
    expect(db.calls.some(row => row.userId === 'user-b' && row.status === 'reserved')).toBe(true)
  })
})
