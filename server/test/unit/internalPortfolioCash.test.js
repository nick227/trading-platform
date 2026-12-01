import { describe, expect, it } from 'vitest'
import { computePortfolioAvailableResourcesTx } from '../../src/policy/centralPolicyEngine.js'
import { InternalSimulatorProvider } from '../../src/execution/providers/InternalSimulatorProvider.js'
import { ensureDefaultPaperPortfolio } from '../../src/services/defaultPaperPortfolioService.js'
import { toMicros } from '../../src/domain/money.js'

describe('internal portfolio cash', () => {
  it('keeps a zero balance at zero in policy and the internal simulator', async () => {
    const tx = {
      execution: { findMany: async () => [] },
      portfolioCapitalReservation: { findMany: async () => [] },
      portfolioCashEntry: { findMany: async () => [] },
      positionLot: { findMany: async () => [] },
    }
    const resources = await computePortfolioAvailableResourcesTx(tx, {
      id: 'empty',
      userId: 'user-1',
      environment: 'internal_sim',
      cashBalance: 0,
    })
    expect(resources.availableCashMicros).toBe(0n)

    const funded = await computePortfolioAvailableResourcesTx(tx, {
      id: 'funded',
      userId: 'user-1',
      environment: 'internal_sim',
      cashBalance: 2500,
    })
    expect(funded.availableCashMicros).toBe(toMicros(2500))

    const db = {
      portfolio: { findUnique: async () => ({ id: 'empty', cashBalance: 0 }) },
      execution: { findMany: async () => [] },
    }
    const provider = new InternalSimulatorProvider('user-1', {
      portfolioId: 'empty',
      prismaClient: db,
      resolveSession: async () => '2026-11-19',
    })
    const account = await provider.getAccount()
    expect(account.cash).toBe(0)
    expect(account.equity).toBe(0)
    expect(account.buying_power).toBe(0)
  })

  it('provisions a missing portfolio and leaves an existing balance unchanged', async () => {
    const portfolios = new Map()
    const links = new Map()
    const db = {
      defaultPaperPortfolio: {
        findUnique: async ({ where }) => {
          const portfolioId = links.get(where.userId)
          if (!portfolioId) return null
          return { userId: where.userId, portfolioId, portfolio: portfolios.get(portfolioId) }
        },
        create: async ({ data }) => {
          links.set(data.userId, data.portfolioId)
          return data
        },
      },
      portfolio: {
        upsert: async ({ where, update, create }) => {
          expect(update).not.toHaveProperty('cashBalance')
          const existing = portfolios.get(where.id)
          if (existing) return existing
          portfolios.set(where.id, { ...create })
          return portfolios.get(where.id)
        },
      },
      $transaction: async (fn) => fn(db),
    }

    const created = await ensureDefaultPaperPortfolio('admin-user', { prismaClient: db })
    expect(created.cashBalance).toBe(10000)
    portfolios.get(created.id).cashBalance = 4321

    const again = await ensureDefaultPaperPortfolio('admin-user', { prismaClient: db })
    expect(again.cashBalance).toBe(4321)
  })
})
