// Read-only paper-beta release verification. Never places orders or changes controls.
import prisma from '../src/loaders/prisma.js'
import { currentSimSession, simulationConfig, DEFAULT_TRADABLE_SYMBOLS } from '../src/services/simulationService.js'
import { engineClient } from '../src/clients/engine.js'
import { normalizeSecurity } from '../src/services/activeSecurityUniverse.js'
import { presentQuote } from '../src/services/quotePresentation.js'
const config = simulationConfig()
if (!config.enabled || config.mode !== 'paper_daily') throw new Error('Evidence check requires paper_daily simulation containment')
try {
  const now = new Date()
  const [core, rows, job, workers, migrations, session] = await Promise.all([
    prisma.coreSecurity.findMany({ select: { symbol: true } }),
    prisma.liveQuote.findMany(),
    prisma.marketDataJob.findUnique({ where: { id: 'shared-market-data' } }),
    prisma.workerStatus.findMany({ where: { lastSeen: { gte: new Date(+now - 120000) } } }),
    prisma.$queryRawUnsafe('SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 8'),
    currentSimSession({ cacheMs: 0 }),
  ])
  const quotes = new Map(rows.map(row => [row.ticker, row]))
  const symbols = core.map(row => normalizeSecurity(row.symbol))
  const coverage = await prisma.marketDataCoverage.findMany({ where: { active: true } })
  const closes = await Promise.all(DEFAULT_TRADABLE_SYMBOLS.map(ticker => engineClient.getSessionClose(ticker)))
  const failures = []
  if (!job?.lastSuccessAt || +now - +job.lastSuccessAt > 15 * 60000) failures.push('background_job_not_recently_successful')
  if (!workers.length || workers.some(w => w.health?.orderWorker !== 'simulated')) failures.push('simulated_worker_not_healthy')
  for (const symbol of symbols) {
    const quote = quotes.get(symbol)
    if (!coverage.some(c => c.ticker === symbol && c.core)) failures.push(`core_not_monitored:${symbol}`)
    if (!quote?.observedAt || !(quote.last > 0) || !['alpaca', 'alpha-engine'].includes(quote.source)) failures.push(`invalid_quote:${symbol}`)
    if (quote?.observedAt && +quote.observedAt > +now) failures.push(`future_quote:${symbol}`)
  }
  if (closes.some(c => c.session !== session || !(c.close > 0))) failures.push('paper_session_coverage_incomplete')
  console.log(JSON.stringify({ at: now, commit: process.env.RAILWAY_GIT_COMMIT_SHA, containment: { brokerMode: process.env.BROKER_MODE, mode: config.mode },
    session, failures, coreCount: symbols.length, activeCoverageCount: coverage.length, persistedQuoteCount: rows.length,
    coreQuotes: symbols.map(s => quotes.has(s) ? presentQuote(quotes.get(s), +now) : { symbol: s, freshness: 'missing' }),
    job: { lastStartedAt: job?.lastStartedAt, lastSuccessAt: job?.lastSuccessAt, lastError: job?.lastError, engineHealth: job?.engineHealth },
    workers: workers.map(w => ({ id: w.id, lastSeen: w.lastSeen, health: w.health })), migrations, closes }, null, 2))
  if (failures.length) process.exitCode = 1
} finally { await prisma.$disconnect() }
