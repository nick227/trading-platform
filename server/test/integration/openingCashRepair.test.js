import { describe, expect, it } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { repairDoubleCountedOpeningCash, OPENING_CASH_REPAIR_ID } from '../../src/services/ai/openingCashRepair.js'
import { internalBookCash } from '../../src/services/internalPortfolioCash.js'

// Production, 2026-12-06: AI Catalyst & Momentum ($10k) bought AAPL, GOOGL, AMZN, META; the forward-equity
// job had stored the running cash ($2,758.59) as the opening cash, so valuation read -$4,482.82.
const FILLS = [['AAPL', 5, 350.9849853515625], ['GOOGL', 6, 295.0549926757812], ['AMZN', 7, 258.1499938964844], ['META', 3, 636.3699951171875]]

async function account(cashBalance, fills = FILLS) {
  const db = createMemoryPrisma()
  await db.portfolio.create({ data: { id: 'por_ai', userId: 'usr_ai', environment: 'internal_sim', cashBalance, totalValue: cashBalance } })
  await db.bot.create({ data: { id: 'bot_ai', userId: 'usr_ai', portfolioId: 'por_ai', botType: 'strategy_based', enabled: true, config: { allocatedAmount: 10000 } } })
  for (const [i, [ticker, q, px]] of fills.entries()) {
    await db.execution.create({ data: { id: `exe_${i}`, userId: 'usr_ai', portfolioId: 'por_ai', botId: 'bot_ai', ticker, direction: 'buy', quantity: q, filledQuantity: q, filledPrice: px, status: 'filled' } })
  }
  return db
}

describe('AI books whose opening cash absorbed their fills', () => {
  it('restores the opening cash by one appended adjustment, leaving the stored record as it was', async () => {
    const db = await account(2758.59)
    expect(await repairDoubleCountedOpeningCash({ prismaClient: db })).toEqual([{ botId: 'bot_ai', portfolioId: 'por_ai', amount: 7241.41 }])
    const portfolio = await db.portfolio.findUnique({ where: { id: 'por_ai' } })
    expect(portfolio.cashBalance).toBe(2758.59)
    const [entry] = await db.portfolioCashEntry.findMany({ where: { portfolioId: 'por_ai' } })
    expect(entry).toMatchObject({ entryType: 'adjustment', externalActivityId: OPENING_CASH_REPAIR_ID('por_ai') })
    expect(await internalBookCash(portfolio, db)).toBe(10000)
    // Idempotent
    expect(await repairDoubleCountedOpeningCash({ prismaClient: db })).toEqual([])
    expect(await db.portfolioCashEntry.findMany({ where: { portfolioId: 'por_ai' } })).toHaveLength(1)
  })

  it('leaves correct books, and books without fills, alone', async () => {
    for (const db of [await account(10000), await account(10000, [])]) {
      expect(await repairDoubleCountedOpeningCash({ prismaClient: db })).toEqual([])
      expect(await db.portfolioCashEntry.findMany({})).toHaveLength(0)
    }
  })
})
