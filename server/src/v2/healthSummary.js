// Thin read-only ops summary for /settings/connections. Reads recorded rows only; no new writes.
import { FEED_HEALTH_JOB } from './feedHealth.js'
import { executionMode } from './execution/ExecutionAdapter.js'
import { GUARD } from './brokers/guard.js'

export const FEED_STALE_MS = 18 * 60 * 60 * 1000
export const SYNC_STALE_MS = 15 * 60 * 1000

const iso = (d) => (d ? new Date(d).toISOString() : null)
const ageMs = (now, t) => (t ? now.getTime() - new Date(t).getTime() : Infinity)

async function latestFeedRun(db) {
  if (!db.scheduledJobRun?.findFirst) return null
  return db.scheduledJobRun.findFirst({ where: { jobId: FEED_HEALTH_JOB }, orderBy: { startedAt: 'desc' } })
}

async function lastShadowSweepAt(db) {
  if (!db.workerStatus?.findMany) return null
  const workers = await db.workerStatus.findMany()
  const ticks = workers.map((w) => w.health?.v2ExecutionStats?.lastTickAt).filter(Boolean)
  if (!ticks.length) return null
  return ticks.sort((a, b) => new Date(b) - new Date(a))[0]
}

function missingStopCount(positions, now) {
  return positions.filter((p) => p.protection !== 'protected'
    && p.unprotectedSince != null
    && now.getTime() - new Date(p.unprotectedSince).getTime() >= GUARD.graceMs).length
}

/** Four readouts: feed job, active broker sync, missing-stop alerts, SHADOW mode. */
export async function loadHealthSummary(db, userId, { now = new Date(), env = process.env } = {}) {
  const [run, conn, positions, lastSweepAt] = await Promise.all([
    latestFeedRun(db),
    db.brokerConnection?.findFirst
      ? db.brokerConnection.findFirst({
        where: { userId, status: 'active' },
        select: { id: true, lastSyncedAt: true, syncStatus: true, lastError: true },
        orderBy: { createdAt: 'desc' },
      })
      : null,
    db.brokerPosition?.findMany ? db.brokerPosition.findMany({ where: { userId } }) : [],
    lastShadowSweepAt(db),
  ])
  const feedAt = run?.finishedAt ?? run?.startedAt ?? null
  const mode = executionMode(env)
  return {
    feed: {
      at: iso(feedAt),
      status: run?.status ?? null,
      result: run?.details?.result ?? null,
      stale: !run || ageMs(now, feedAt) > FEED_STALE_MS,
    },
    broker: conn
      ? {
        connected: true,
        lastSyncedAt: iso(conn.lastSyncedAt),
        syncStatus: conn.syncStatus ?? 'idle',
        lastError: conn.lastError ?? null,
        stale: ageMs(now, conn.lastSyncedAt) > SYNC_STALE_MS,
      }
      : { connected: false, lastSyncedAt: null, syncStatus: null, lastError: null, stale: false },
    missingStopCount: missingStopCount(positions ?? [], now),
    shadow: { on: mode.mode === 'shadow', lastSweepAt: iso(lastSweepAt) },
  }
}
