import prisma from '../loaders/prisma.js'
import { engineClient } from '../clients/engine.js'
import { ensureDefaultPaperPortfolio } from './defaultPaperPortfolioService.js'
import { isExplicitInternalSimPortfolio } from '../execution/providerRegistry.js'
import { computePortfolioAvailableResourcesTx } from '../policy/centralPolicyEngine.js'
import { microsToDollars, microsTo4Decimals } from '../domain/money.js'
import { calculateFifoAccounting } from './botAccountingService.js'
import { ACTIVE_EXECUTION_STATUSES } from '../../../worker/src/queues/executionStatus.js'

export async function getManualPaperContext(userId, { portfolioId = null, ticker } = {}) {
  const portfolio = portfolioId
    ? await prisma.portfolio.findFirst({ where: { id: portfolioId, userId } })
    : await ensureDefaultPaperPortfolio(userId)
  if (!portfolio) throw Object.assign(new Error('Portfolio not found'), { statusCode: 404, code: 'PORTFOLIO_NOT_FOUND' })
  if (!isExplicitInternalSimPortfolio(portfolio) || portfolio.environment !== 'internal_sim') {
    throw Object.assign(new Error('Select an internal paper account'), { statusCode: 403, code: 'PAPER_ONLY' })
  }
  const quote = await engineClient.getSessionClose(ticker).catch(() => null)
  const price = Number(quote?.close)
  const age = Date.now() - Date.parse(`${quote?.session}T00:00:00Z`)
  const priceAvailable = Number.isFinite(price) && price > 0 && Number.isFinite(age) && age >= 0 && age <= 5 * 86400000
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM Portfolio WHERE id = ${portfolio.id} FOR UPDATE`
    const current = await tx.portfolio.findUnique({ where: { id: portfolio.id } })
    const resources = await computePortfolioAvailableResourcesTx(tx, current)
    const rows = await tx.execution.findMany({ where: { userId, portfolioId: portfolio.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
    const holdings = calculateFifoAccounting(rows).openPositions
    const manualHoldings = resources.ownedLots.buckets[`manual_platform:${userId}`]?.openPositions ?? {}
    const held = manualHoldings[ticker]?.quantity ?? 0
    const reservedShares = microsTo4Decimals(resources.reservedSellByOwnerSymbol.get(`manual_platform:${userId}:${ticker}`) ?? 0n)
    return {
      portfolio: { id: portfolio.id, name: current.name, environment: current.environment, status: current.status },
      simulated: true, supportedModes: ['immediate'],
      cash: microsToDollars(resources.availableCashMicros + resources.reservedCashMicros),
      availableCash: Math.max(0, microsToDollars(resources.availableCashMicros)),
      holdings, manualHoldings, sellableShares: Math.max(0, held - reservedShares),
      pendingOrders: rows.filter(row => ACTIVE_EXECUTION_STATUSES.includes(row.status)),
      observation: priceAvailable ? { symbol: ticker, price, session: quote.session, source: quote.source ?? 'alpha-engine', model: 'reservation_estimate' } : null,
      priceError: priceAvailable ? null : 'A recent simulation session close is unavailable'
    }
  })
}
