// When the desk's market-driven loops have work: from shortly before the open until shortly after the close of a
// trading session (half days included). Outside it nothing can trigger, fill or move, so the loops slow down to a
// keep-alive cadence instead of querying the database and Alpaca every few seconds all night and all weekend.
import { simulationSession, simulationSessionDateAt } from '../../../server/src/execution/simulation/calendar.js'

export const PRE_OPEN_MS = 30 * 60_000
export const POST_CLOSE_MS = 15 * 60_000

let warnedOutsideCalendar = false

/** True between 30 minutes before the open and 15 minutes after the close of today's session. */
export function marketActive(now = new Date()) {
  let cal
  try {
    cal = simulationSession(simulationSessionDateAt(now))
  } catch (err) {
    // Past the reviewed calendar (it throws): run at full speed, as before pacing existed, rather than crash the timer.
    if (!warnedOutsideCalendar) { warnedOutsideCalendar = true; console.warn('worker_market_hours_outside_calendar', String(err?.message ?? err)) }
    return true
  }
  if (!cal?.openAt || !cal?.closeAt) return false
  const t = now.getTime()
  return t >= Date.parse(cal.openAt) - PRE_OPEN_MS && t < Date.parse(cal.closeAt) + POST_CLOSE_MS
}

/**
 * Wraps a timer callback so it runs every call while the market is active and only every `idleEvery`-th call
 * otherwise. The loops run once directly at start, so pacing applies only to the timer.
 */
export function marketPaced(fn, { now = () => new Date(), idleEvery = 12 } = {}) {
  let skipped = 0
  return (...args) => {
    if (marketActive(now()) || skipped >= idleEvery - 1) { skipped = 0; return fn(...args) }
    skipped += 1
    return undefined
  }
}
