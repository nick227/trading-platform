import { describe, it, expect } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

describe('memoryPrisma aggregate and groupBy fidelity', () => {
  it('supports aggregate _count and _sum on filtered rows', async () => {
    const db = createMemoryPrisma()
    await db.execution.create({ data: { id: 'e1', userId: 'u1', ticker: 'AAPL', status: 'filled', pnl: 10, notional: 100 } })
    await db.execution.create({ data: { id: 'e2', userId: 'u1', ticker: 'AAPL', status: 'filled', pnl: 20, notional: null } })
    await db.execution.create({ data: { id: 'e3', userId: 'u1', ticker: 'MSFT', status: 'queued', pnl: 0, notional: 50 } })

    const agg = await db.execution.aggregate({
      where: { userId: 'u1', status: 'filled' },
      _count: { _all: true },
      _sum: { pnl: true, notional: true }
    })
    expect(agg._count._all).toBe(2)
    expect(agg._sum.pnl).toBe(30)
    expect(agg._sum.notional).toBe(100)
  })

  it('supports groupBy with _count, _sum, orderBy and take', async () => {
    const db = createMemoryPrisma()
    await db.execution.create({ data: { id: 'e1', userId: 'u1', ticker: 'AAPL', status: 'filled', notional: 100 } })
    await db.execution.create({ data: { id: 'e2', userId: 'u1', ticker: 'AAPL', status: 'filled', notional: 200 } })
    await db.execution.create({ data: { id: 'e3', userId: 'u1', ticker: 'MSFT', status: 'queued', notional: 50 } })

    const top = await db.execution.groupBy({
      by: ['ticker'],
      where: { userId: 'u1' },
      _count: { ticker: true },
      _sum: { notional: true },
      orderBy: { _count: { ticker: 'desc' } },
      take: 1
    })
    expect(top).toEqual([{ ticker: 'AAPL', _count: { ticker: 2 }, _sum: { notional: 300 } }])
  })
})
