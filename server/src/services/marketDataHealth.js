import prisma from '../loaders/prisma.js'
import { presentQuote } from './quotePresentation.js'
export async function getMarketDataHealth(db = prisma, now = Date.now()) {
  const [coverage, quotes, job, workers] = await Promise.all([
    db.marketDataCoverage.findMany({ where: { active: true }, orderBy: { ticker: 'asc' } }),
    db.liveQuote.findMany(), db.marketDataJob.findUnique({ where: { id: 'shared-market-data' } }),
    db.workerStatus.findMany({ where: { lastSeen: { gte: new Date(now - 120000) } }, select: { id: true, lastSeen: true, health: true } }),
  ])
  const bySymbol = new Map(quotes.map(q => [q.ticker, q]))
  const symbols = coverage.map(c => ({ ...c, quote: bySymbol.has(c.ticker) ? presentQuote(bySymbol.get(c.ticker), now) : null }))
  return { job, workers, monitored: symbols.length,
    missing: symbols.filter(s => !s.quote).map(s => s.ticker),
    stale: symbols.filter(s => s.quote && ['stale', 'unknown'].includes(s.quote.freshness)).map(s => s.ticker),
    providerErrors: symbols.filter(s => s.lastError || s.providerHealth?.lastError).map(s => ({ ticker: s.ticker, error: s.lastError || s.providerHealth.lastError, at: s.lastError ? s.lastAttemptAt : s.providerHealth.lastAttemptAt })),
    missingHistory: symbols.filter(s => s.historyRequired && !s.historyBars).map(s => s.ticker),
    missingResearch: symbols.filter(s => s.researchRequired && !s.researchAvailable).map(s => s.ticker),
    symbols }
}
