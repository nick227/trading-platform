/**
 * Until 2026-12-06, computeAiBotForwardEquity wrote its replayed running cash into
 * Portfolio.cashBalance. Everything else reads that field as the opening cash and subtracts fills
 * itself (internalPortfolioCash.js), so an AI account with fills had them counted twice: the
 * canonical AI Catalyst & Momentum book read -$4,482.82 cash instead of $2,758.59.
 *
 * The writer no longer touches cashBalance. Damaged books are corrected without rewriting any
 * record: one appended `adjustment` cash entry per portfolio (idempotent) restores the opening
 * cash, and only where the stored figure is exactly opening cash less what the fills spent.
 */
import prisma from '../../loaders/prisma.js'
import { recordPortfolioCashFlow } from '../portfolioAccountingService.js'
import { internalBookCash } from '../internalPortfolioCash.js'

export const OPENING_CASH_REPAIR_ID = (portfolioId) => `opening_cash_restore_v1:${portfolioId}`

/** Cash a portfolio's fills spent (buys and fees) less what they returned (sells), as the simulator counts it. */
export function cashSpentByFills(fills) {
  let spent = 0
  for (const e of fills) {
    const qty = Number(e.filledQuantity) || 0
    const px = Number(e.filledPrice) || 0
    if (qty <= 0 || px <= 0) continue
    const fees = (Number(e.fees) || 0) + (Number(e.commission) || 0)
    spent += (String(e.direction).toLowerCase() === 'sell' ? -qty : qty) * px + fees
  }
  return spent
}

export async function repairDoubleCountedOpeningCash({ prismaClient = prisma, log = console } = {}) {
  const repaired = []
  const bots = await prismaClient.bot.findMany({ where: { botType: 'strategy_based', deletedAt: null } })
  for (const bot of bots) {
    try {
      const opening = Number(bot.config?.allocatedAmount)
      if (!(opening > 0) || !bot.portfolioId) continue
      const portfolio = await prismaClient.portfolio.findUnique({ where: { id: bot.portfolioId } })
      if (!portfolio || portfolio.environment !== 'internal_sim') continue
      const fills = await prismaClient.execution.findMany({ where: { portfolioId: portfolio.id, filledQuantity: { gt: 0 } } })
      if (!fills.length) continue
      const book = await internalBookCash(portfolio, prismaClient)
      const spent = cashSpentByFills(fills)
      // Only the double-count signature: the stored opening already has the fills taken off.
      if (Math.abs(book - (opening - spent)) > 0.02 || Math.abs(spent) < 0.01) continue
      const amount = Math.round((opening - book) * 100) / 100
      await recordPortfolioCashFlow({
        prismaClient, portfolioId: portfolio.id, userId: portfolio.userId, entryType: 'adjustment', amount,
        externalActivityId: OPENING_CASH_REPAIR_ID(portfolio.id),
        metadata: { reason: 'restore_opening_cash_double_counted_fills', storedCashBalance: Number(portfolio.cashBalance), opening, fillsSpent: Math.round(spent * 100) / 100 }
      })
      repaired.push({ botId: bot.id, portfolioId: portfolio.id, amount })
    } catch (err) {
      log.error?.(`[opening_cash_repair] ${bot.id}: ${err?.message ?? err}`)
    }
  }
  return repaired
}
