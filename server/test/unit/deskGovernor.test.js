import { describe, expect, it } from 'vitest'
import { deskGovernor } from '../../src/v2/ai/governor.js'

function fakePrisma() {
  const buckets = new Map()
  const calls = new Map()
  const db = {
    aiUsageBucket: {
      findUnique: async ({ where }) => buckets.get(where.id) ?? null,
      upsert: async ({ where, create, update }) => {
        const row = buckets.get(where.id)
        if (!row) {
          buckets.set(where.id, { ...create })
          return buckets.get(where.id)
        }
        Object.assign(row, update)
        return row
      },
      update: async ({ where, data }) => {
        const row = buckets.get(where.id)
        if (data.reservedCents?.decrement) row.reservedCents -= data.reservedCents.decrement
        if (data.reservedCents?.increment) row.reservedCents += data.reservedCents.increment
        if (data.spentCents?.increment) row.spentCents += data.spentCents.increment
        return row
      },
    },
    aiUsageCall: {
      create: async ({ data }) => { calls.set(data.id, { ...data }); return data },
      updateMany: async ({ where, data }) => {
        const row = calls.get(where.id)
        if (!row || (where.status && row.status !== where.status)) return { count: 0 }
        Object.assign(row, data)
        return { count: 1 }
      },
    },
    $executeRaw: async (_strings, reserveCents, id) => {
      const row = buckets.get(id)
      if (!row) return 0
      if (row.reservedCents + row.spentCents + reserveCents <= row.budgetCents) {
        row.reservedCents += reserveCents
        return 1
      }
      return 0
    },
    $transaction: async (fn) => fn(db),
  }
  return db
}

const env = {
  V2_AI_ENABLED: 'true',
  V2_AI_MONTHLY_BUDGET_CENTS: '2500',
  V2_AI_USER_MONTHLY_BUDGET_CENTS: '6',
  V2_AI_RESERVE_CENTS_PER_CALL: '3',
}

describe('desk governor per-user cap', () => {
  it('lets one user spend up to their cap and then refuses without touching another user', async () => {
    const g = deskGovernor({ prisma: fakePrisma(), env, now: () => new Date('2026-12-22T00:00:00Z') })
    await g.reserve({ userId: 'u1', model: g.model, jobKey: 'a' })
    await g.reserve({ userId: 'u1', model: g.model, jobKey: 'b' })
    await expect(g.reserve({ userId: 'u1', model: g.model, jobKey: 'c' })).rejects.toMatchObject({ code: 'USER_BUDGET', statusCode: 429 })
    await expect(g.reserve({ userId: 'u2', model: g.model, jobKey: 'd' })).resolves.toMatchObject({ userId: 'u2' })
  })
})
