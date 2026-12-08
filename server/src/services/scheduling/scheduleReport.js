/**
 * Scheduling, readiness and freshness report (tradeloom-schedule/v1, P4).
 *
 *   jobs         declared dependencies (jobs/jobGraph.js) with each job's recent executions (ScheduledJobRun)
 *   readiness    for the expected exchange session, which declared Alpha Engine requirements are available
 *   freshness    Alpha Engine's latest session vs the exchange calendar; the regime snapshot's as-of (read by the trend_filter rule);
 *                original-source research's last run (its sources are fetched at run time)
 *   regimeTiming the observational comparison of the snapshot regime the trend_filter rule read and the after-engine regime
 */
import { JOB_GRAPH } from '../../jobs/jobGraph.js'
import { readinessFor } from '../../jobs/jobRuns.js'
import { getExpectedCompletedExchangeSession } from '../../utils/marketCalendar.js'

export const SCHEDULE_CONTRACT = 'tradeloom-schedule/v1'
const day = d => (d ? new Date(d).toISOString().slice(0, 10) : null)

function runView(r) {
  return { jobId: r.jobId, session: r.session, attempt: r.attempt, status: r.status, reason: r.reason,
    startedAt: r.startedAt, finishedAt: r.finishedAt, durationMs: r.durationMs,
    ...(r.readiness?.missing?.length ? { missing: r.readiness.missing } : {}) }
}

export async function scheduleReport({ prisma, engine, now = () => new Date(), runsPerJob = 6 }) {
  const expected = getExpectedCompletedExchangeSession(now())
  const runs = await prisma.scheduledJobRun?.findMany?.({ orderBy: { startedAt: 'desc' }, take: 400 }).catch(() => []) ?? []
  const byJob = {}
  for (const r of runs) (byJob[r.jobId] ??= []).length < runsPerJob && byJob[r.jobId].push(runView(r))

  const readinessJobs = Object.entries(JOB_GRAPH).filter(([, j]) => j.requires.alphaEngine.length)
  const readiness = {}
  for (const [id] of readinessJobs) readiness[id] = await readinessFor(engine, id, expected)

  const regime = await prisma.marketRegime?.findFirst?.({ where: { symbol: 'SPY' }, orderBy: { asOf: 'desc' }, select: { asOf: true, regime: true, createdAt: true } }).catch(() => null)
  const aeSession = Object.values(readiness).find(r => r.session)?.session ?? null
  const lastOriginal = runs.find(r => r.jobId === 'original_source_research') ?? null

  const shadow = runs.filter(r => r.jobId === 'regime_timing_shadow' && r.status === 'completed' && r.details)
    .slice(0, 20).map(r => ({ session: r.session, clockSnapshot: r.details.clockSnapshot ?? null, afterEngine: r.details.afterEngine ?? null,
      sameAsOf: r.details.sameAsOf ?? null, sameRegime: r.details.sameRegime ?? null }))

  return {
    contract: SCHEDULE_CONTRACT, generatedAt: now().toISOString(), expectedSession: expected,
    // An opt-in job whose flag is off is never scheduled: reported as disabled, not as missing runs.
    jobs: Object.fromEntries(Object.entries(JOB_GRAPH).map(([id, j]) => [id, {
      ...j, enabled: j.optIn ? process.env[j.optIn] === 'true' : true, recentRuns: byJob[id] ?? []
    }])),
    readiness,
    freshness: {
      alphaEngine: { latestSession: aeSession, expectedSession: expected, current: Boolean(aeSession && aeSession >= expected) },
      regimeSnapshot: regime ? { asOf: day(regime.asOf), regime: regime.regime, capturedAt: regime.createdAt,
        behindExpected: day(regime.asOf) < expected } : null,
      originalSource: lastOriginal ? { lastRun: lastOriginal.startedAt, session: lastOriginal.session, status: lastOriginal.status,
        sources: 'SEC filings fetched at run time' } : null
    },
    regimeTiming: {
      note: 'observational: the trend_filter rule keeps reading the 4:15 PM ET snapshot; nothing here changes it',
      sessions: shadow.length, differentRegime: shadow.filter(s => s.sameRegime === false).length, comparisons: shadow
    }
  }
}
