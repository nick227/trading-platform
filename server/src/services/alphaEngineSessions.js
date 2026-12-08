/**
 * Alpha Engine session record (alpha-engine-session/v1), as Trading Platform reads it.
 *
 * Two things Trading Platform adds, because only it knows them:
 *   - engine availability: Alpha Engine answers 503 "initializing" while it verifies its database after a
 *     deploy, which is not a failure; a refused connection means it is down or restarting;
 *   - regime lag: the SPY regime snapshot (MarketRegime; the trend_filter rule reads these rows) (MarketRegime, captured by
 *     regimeSnapshotJob) against the newest session Alpha Engine has completed.
 *
 * Reporting only: nothing here changes which regime the simulation uses.
 */

/** Classify an engineClient error into an availability state. */
export function engineAvailability(error) {
  const body = error?.body && typeof error.body === 'object' ? error.body : null
  if (error?.statusCode === 503 && body?.status === 'initializing') {
    return { status: 'initializing', phase: body.phase ?? null, since: body.since ?? null, bootId: body.boot_id ?? null }
  }
  if (error?.statusCode === 503 && body?.status === 'failed') {
    return { status: 'failed', reason: body.failure?.reason ?? null, detail: body.failure?.detail ?? null }
  }
  if (error?.statusCode === 502) return { status: 'unreachable', detail: error?.cause?.code ?? error?.message ?? null }
  return { status: 'error', httpStatus: error?.statusCode ?? null, detail: error?.message ?? null }
}

const day = (d) => (d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null)

/**
 * Sessions the simulation's regime is behind Alpha Engine.
 * @param {object} args
 * @param {{ asOf: Date, createdAt?: Date, regime?: string, symbol?: string } | null} args.snapshot  latest MarketRegime row
 * @param {string[]} args.recordedSessions  Alpha Engine recorded sessions (any order)
 * @param {string|null} args.latestMarketSession  Alpha Engine's latest market session
 */
export function regimeLag({ snapshot, recordedSessions = [], latestMarketSession = null }) {
  const asOf = day(snapshot?.asOf)
  const latest = latestMarketSession ?? [...recordedSessions].sort().at(-1) ?? null
  if (!asOf) {
    return { symbol: snapshot?.symbol ?? 'SPY', asOf: null, capturedAt: null, regime: null, alphaEngineSession: latest,
      sessionsBehind: null, current: false, note: 'no regime snapshot stored' }
  }
  const newer = new Set(recordedSessions.filter((s) => s > asOf))
  if (latest && latest > asOf) newer.add(latest)
  const behind = newer.size
  return {
    symbol: snapshot.symbol ?? 'SPY',
    regime: snapshot.regime ?? null,
    asOf,
    capturedAt: snapshot.createdAt instanceof Date ? snapshot.createdAt.toISOString() : null,
    alphaEngineSession: latest,
    sessionsBehind: behind,
    current: behind === 0,
    note: behind === 0
      ? 'the simulation reads the regime for the latest Alpha Engine session'
      : `the simulation reads the regime from ${asOf}; Alpha Engine has completed ${latest}. ` +
        'The regime snapshot runs at 21:15 UTC, before Alpha Engine ingests the session (22:00 UTC).'
  }
}

/** Latest stored SPY regime snapshot (MarketRegime, as read by the trend_filter rule). */
export async function latestRegimeSnapshot(prisma, symbol = 'SPY') {
  return prisma.marketRegime.findFirst({
    where: { symbol },
    orderBy: { asOf: 'desc' },
    select: { symbol: true, asOf: true, regime: true, createdAt: true }
  })
}
