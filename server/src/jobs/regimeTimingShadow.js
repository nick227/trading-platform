/**
 * Regime timing comparison, observational only (P4).
 *
 * The trend_filter rule reads the latest MarketRegime row for its symbol (the risk gate receives no regime while
 * BROKER_MODE=simulated; see worker/src/engine/botEngine.js marketDataFor), written by the 4:15 PM ET snapshot. That snapshot runs before Alpha
 * Engine ingests the day, so during session S's close pass the gate sees the regime as of S-1. This job runs after
 * Alpha Engine reports session S ready and records what an after-engine snapshot would have read, beside what the
 * gate used. It writes no MarketRegime row and changes no decision; the result is in ScheduledJobRun.details.
 */
import { fetchAlphaEngineRegime } from './regimeSnapshotJob.js'

const day = d => (d ? new Date(d).toISOString().slice(0, 10) : null)

export async function compareRegimeTiming({ prismaClient, session, symbol = 'SPY', fetchRegime = fetchAlphaEngineRegime }) {
  const clock = await prismaClient.marketRegime.findFirst({
    where: { symbol }, orderBy: { asOf: 'desc' }, select: { asOf: true, regime: true, score: true, createdAt: true }
  })
  let res
  try {
    res = await fetchRegime(symbol)
  } catch (error) {
    return { status: 'skipped', reason: `after-engine regime unavailable: ${error.message}`, session }
  }
  if (!res?.ok || !res.json) return { status: 'skipped', reason: `after-engine regime unavailable (HTTP ${res?.status ?? '?'})`, session }
  const after = { asOf: res.json.asOf ?? null, regime: res.json.regime ?? null, score: res.json.score ?? null }
  const used = clock ? { asOf: day(clock.asOf), regime: clock.regime, score: clock.score ?? null, capturedAt: clock.createdAt ?? null } : null
  return {
    status: 'completed', session, symbol,
    clockSnapshot: used,
    afterEngine: after,
    sameAsOf: Boolean(used && used.asOf === after.asOf),
    sameRegime: Boolean(used && used.regime === after.regime),
    note: 'observational: the trend_filter rule kept reading clockSnapshot'
  }
}
