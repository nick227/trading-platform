/**
 * Read-only RQO5 session verification script.
 *
 * Inspects a single market session (ResearchRun, published findings,
 * aiUsageGovernor buckets & original-source calls, session evidence by
 * sourceKind/evidenceClass, and ResearchLedger totals).
 *
 * Strictly read-only: performs no writes, no research workflow triggers,
 * and no paid API calls.
 *
 * Usage:
 *   node server/scripts/verifyRqo5Session.mjs 2026-12-07
 *   SESSION=2026-12-08 node server/scripts/verifyRqo5Session.mjs
 *   railway ssh -- node server/scripts/verifyRqo5Session.mjs 2026-12-07
 */
import prisma from '../src/loaders/prisma.js'

const argSession = process.argv.find(a => /^\d{4}-\d{2}-\d{2}$/.test(a))
const session = process.env.SESSION || argSession || new Date().toISOString().slice(0, 10)
if (!/^\d{4}-\d{2}-\d{2}$/.test(session)) {
  console.error(`Invalid session format: ${session}. Expected YYYY-MM-DD.`)
  process.exit(1)
}
const period = session.slice(0, 7)

try {
  const [runs, findings, buckets, calls, evByKind, totals] = await Promise.all([
    prisma.researchRun.findMany({
      where: { session },
      orderBy: { ownerId: 'asc' },
      select: { ownerId: true, workflow: true, status: true, model: true, costCents: true, evidenceCount: true, summary: true }
    }),
    prisma.researchLedgerEntry.findMany({
      where: { ownerKind: 'platform_agent', kind: 'finding', openedSession: session },
      orderBy: { createdAt: 'asc' },
      select: { id: true, ownerId: true, symbol: true, status: true, title: true }
    }),
    prisma.aiUsageBucket.findMany({
      where: { period, OR: [{ id: `platform:${period}` }, { id: { startsWith: 'research:' } }] },
      orderBy: { id: 'asc' },
      select: { id: true, spentCents: true, reservedCents: true, budgetCents: true }
    }),
    prisma.aiUsageCall.groupBy({
      by: ['botId', 'status'],
      where: { period, jobKey: { startsWith: 'orig:' } },
      _sum: { actualCents: true },
      _count: true
    }).catch(() => []),
    prisma.researchLedgerEvidence.groupBy({
      by: ['sourceKind', 'evidenceClass'],
      where: { session },
      _count: true
    }).catch(() => []),
    Promise.all([
      prisma.researchLedgerEntry.count(),
      prisma.researchLedgerRevision.count(),
      prisma.researchLedgerEvidence.count(),
      prisma.researchLedgerLink.count()
    ])
  ])

  console.log(JSON.stringify({
    session,
    runs,
    runCostCentsTotal: runs.reduce((s, r) => s + (r.costCents || 0), 0),
    findingsCount: findings.length,
    findings,
    governorBuckets: buckets,
    originalSourceCalls: calls,
    sessionEvidenceByKindClass: evByKind,
    ledgerTotals: {
      entries: totals[0],
      revisions: totals[1],
      evidence: totals[2],
      links: totals[3]
    }
  }, null, 2))
} finally {
  await prisma.$disconnect()
}
