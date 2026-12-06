/**
 * Verifies that SQL groupBy/aggregate paths produce identical results to the
 * legacy full-scan JS reductions across historical fixtures (including null-notional rows).
 */
import { describe, it, expect, vi } from 'vitest'
import { getAdminOverview } from '../../src/services/adminService.js'

const USERS = [
  { id: 'u1', role: 'admin' },
  { id: 'u2', role: 'operator' },
  { id: 'u3', role: 'user' },
  { id: 'u4', role: 'user' }
]

const BOTS = [
  { id: 'b1', enabled: true, botType: 'ai_trader', templateId: 'tmpl_ai_catalyst_momentum', deletedAt: null },
  { id: 'b2', enabled: false, botType: 'rule', templateId: 'tmpl_momentum', deletedAt: null },
  { id: 'b3', enabled: true, botType: 'rule', templateId: 'tmpl_ai_custom', deletedAt: null }
]

const EXECUTIONS = [
  { id: 'e1', status: 'filled', notional: 1200, quantity: 10, price: 120 },
  { id: 'e2', status: 'filled', notional: null, quantity: 5, price: 50 }, // legacy null-notional row
  { id: 'e3', status: 'queued', notional: 500, quantity: 5, price: 100 },
  { id: 'e4', status: 'failed', notional: 300, quantity: 3, price: 100 }
]

function makeFallbackClient() {
  return {
    user: { findMany: vi.fn(async () => USERS) },
    subscription: { count: vi.fn(async () => 3) },
    bot: { findMany: vi.fn(async () => BOTS) },
    execution: { findMany: vi.fn(async () => EXECUTIONS) },
    workerStatus: { findMany: vi.fn(async () => []) }
  }
}

function makeSqlAggClient() {
  return {
    user: {
      groupBy: vi.fn(async () => [
        { role: 'admin', _count: { _all: 1 } },
        { role: 'operator', _count: { _all: 1 } },
        { role: 'user', _count: { _all: 2 } }
      ])
    },
    subscription: { count: vi.fn(async () => 3) },
    bot: {
      groupBy: vi.fn(async () => [
        { enabled: true, botType: 'ai_trader', templateId: 'tmpl_ai_catalyst_momentum', _count: { _all: 1 } },
        { enabled: false, botType: 'rule', templateId: 'tmpl_momentum', _count: { _all: 1 } },
        { enabled: true, botType: 'rule', templateId: 'tmpl_ai_custom', _count: { _all: 1 } }
      ])
    },
    execution: {
      groupBy: vi.fn(async () => [
        { status: 'filled', _count: { _all: 2 }, _sum: { notional: 1200 } },
        { status: 'queued', _count: { _all: 1 }, _sum: { notional: 500 } },
        { status: 'failed', _count: { _all: 1 }, _sum: { notional: 300 } }
      ]),
      findMany: vi.fn(async () => [{ quantity: 5, price: 50 }])
    },
    workerStatus: { findMany: vi.fn(async () => []) }
  }
}

describe('SQL aggregation historical equivalence', () => {
  it('getAdminOverview SQL groupBy path matches legacy full-scan JS output', async () => {
    const legacy = await getAdminOverview({ prismaClient: makeFallbackClient() })
    const sqlAgg = await getAdminOverview({ prismaClient: makeSqlAggClient() })

    expect(sqlAgg.users).toEqual(legacy.users)
    expect(sqlAgg.bots).toEqual(legacy.bots)
    expect(sqlAgg.executions).toEqual(legacy.executions)
    expect(sqlAgg.executions.filledNotional).toBe(1450)
  })
})
