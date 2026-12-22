// Live-feed honesty for the v2 calendar (blueprint §2, §4.5). One classifier shared by the worker
// (which records observations) and the API (which reports state). Pure: no I/O.
//
//   LIVE      last observation ≤ 5 s old
//   DELAYED   5–60 s old
//   STALE     > 60 s old, or the stream dropped less than 2 minutes ago
//   NO_FEED   never observed, or disconnected for 2 minutes or more
//
// Outside regular session hours an old observation is expected, so the API reports `marketOpen`
// alongside the state and the UI words it accordingly; the classifier itself stays mechanical.

export const UNIVERSE = Object.freeze(['SPY', 'QQQ', 'IWM', 'NVDA', 'AMD', 'AAPL', 'MSFT', 'TSLA', 'META', 'AMZN'])
export const LIVE_MS = 5_000
export const DELAYED_MS = 60_000
export const NO_FEED_AFTER_DISCONNECT_MS = 120_000
export const FEED_STATES = Object.freeze(['LIVE', 'DELAYED', 'STALE', 'NO_FEED'])

const ms = (v) => (v == null ? null : (v instanceof Date ? v.getTime() : new Date(v).getTime()))

/** @param {{lastObservedAt?: Date|string|null, streamConnected?: boolean, disconnectedAt?: Date|string|null}|null} row */
export function classifyFeed(row, now = Date.now()) {
  const t = typeof now === 'number' ? now : ms(now)
  const observed = ms(row?.lastObservedAt)
  const ageMs = observed == null ? null : Math.max(0, t - observed)
  if (!row || observed == null) return { state: 'NO_FEED', ageMs }
  if (!row.streamConnected) {
    const down = ms(row.disconnectedAt)
    if (down == null || t - down >= NO_FEED_AFTER_DISCONNECT_MS) return { state: 'NO_FEED', ageMs }
    return { state: 'STALE', ageMs }
  }
  // A symbol past the 30-symbol stream limit is polled every 15 s (L7): never LIVE, however fresh its last trade.
  if (ageMs <= LIVE_MS && row.feed !== 'poll') return { state: 'LIVE', ageMs }
  if (ageMs <= DELAYED_MS) return { state: 'DELAYED', ageMs }
  return { state: 'STALE', ageMs }
}

/** Worst state across symbols, for the header badge. */
export function overallFeedState(states) {
  let worst = 0
  for (const s of states) worst = Math.max(worst, FEED_STATES.indexOf(s))
  return states.length ? FEED_STATES[worst] : 'NO_FEED'
}
