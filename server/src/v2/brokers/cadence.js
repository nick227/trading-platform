/**
 * When a connection is due for a sync. Pure.
 *   Market hours: every 15 s while "hot" (a block watching / in_trade, or a broker position open), else every 60 s.
 *   One sweep 10 minutes before the open (pre-market fills) and one 15 minutes after the close (after-hours fills
 *   so far; later ones arrive with the next pre-open sweep). Nothing on non-trading days, nothing overnight.
 */
import { simulationSession, simulationSessionDateAt } from '../../execution/simulation/calendar.js'

export const CADENCE = Object.freeze({ hotMs: 15_000, coolMs: 60_000, preOpenMs: 10 * 60_000, postCloseMs: 15 * 60_000 })

const ms = (d) => (d == null ? null : new Date(d).getTime())

export function syncDue({ lastSyncedAt = null, hot = false, now = new Date(), session = null }) {
  const t = now.getTime()
  const cal = simulationSession(session ?? simulationSessionDateAt(now))
  if (!cal) return { due: false, reason: null }
  const open = ms(cal.openAt); const close = ms(cal.closeAt)
  const last = ms(lastSyncedAt)
  if (t >= open && t < close) {
    const every = hot ? CADENCE.hotMs : CADENCE.coolMs
    return { due: last == null || t - last >= every, reason: 'market', everyMs: every }
  }
  const preStart = open - CADENCE.preOpenMs
  if (t >= preStart && t < open) return { due: last == null || last < preStart, reason: 'pre_open' }
  const postAt = close + CADENCE.postCloseMs
  if (t >= postAt) return { due: last == null || last < postAt, reason: 'post_close' }
  return { due: false, reason: null }
}

/** Where a fresh connection's first import starts: 4:00 AM ET of the session (pre-market included). */
export function sessionStart(session) {
  const cal = simulationSession(session)
  if (!cal) return new Date(`${session}T09:00:00Z`)
  return new Date(ms(cal.openAt) - 5.5 * 3_600_000)
}
