/**
 * Ops backfill: rebuilds the CadenceDesk per-trade TradeMetricFact rows (eventType 'v2_trade') from TradeFill.
 * Idempotent: re-running upserts the same rows and drops facts of blocks that no longer have a tracked buy.
 * Writes nothing outside TradeMetricFact. Same work as POST /api/ops/v2/trade-metrics/backfill.
 *
 *   node scripts/backfillV2TradeMetrics.mjs                         dry run (default): counts (user, session) pairs
 *   node scripts/backfillV2TradeMetrics.mjs --apply                 every user, every session with a fill
 *   node scripts/backfillV2TradeMetrics.mjs --apply --user=<id> --from=2026-12-01
 */
import prisma from '../src/loaders/prisma.js'
import { backfillTradeMetrics } from '../src/v2/tradeMetricRollup.js'

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? null
const apply = process.argv.includes('--apply')
const userId = arg('user')
const fromSession = arg('from')
const target = (() => { try { const u = new URL(process.env.DATABASE_URL); return `${u.hostname}:${u.port || 3306}${u.pathname}` } catch { return 'unknown' } })()

if (fromSession && !/^\d{4}-\d{2}-\d{2}$/.test(fromSession)) {
  console.error('--from must be YYYY-MM-DD')
  process.exit(2)
}

try {
  console.log(`[v2-trade-metrics] target ${target} · user ${userId ?? 'all'} · from ${fromSession ?? 'start'} · ${apply ? 'APPLY' : 'dry run'}`)
  if (!apply) {
    const where = { ...(userId ? { userId } : {}), ...(fromSession ? { session: { gte: fromSession } } : {}) }
    const pairs = await prisma.tradeFill.findMany({ where, select: { userId: true, session: true }, distinct: ['userId', 'session'] })
    console.log(`[v2-trade-metrics] ${pairs.length} (user, session) pairs would be rolled up. Re-run with --apply.`)
  } else {
    const totals = await backfillTradeMetrics(prisma, { userId, fromSession })
    console.log('[v2-trade-metrics] done', totals)
    if (totals.failed) process.exitCode = 1
  }
} finally {
  await prisma.$disconnect()
}
