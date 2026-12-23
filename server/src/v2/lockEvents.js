// Close-out feed: reconstruct today's lock-state changes from fills + RiskDayState, plus recorded
// mental-stop acknowledgments and unplanned_broker flags. No event log table exists.
import { simulationSession } from '../execution/simulation/calendar.js'
import { riskDayFromFills } from './ledger.js'
import { loadRiskProfile } from './settings.js'

const iso = (d) => (d ? new Date(d).toISOString() : null)
const byTime = (a, b) => new Date(a.filledAt) - new Date(b.filledAt)

/** Pure: walk fills in time order and emit lock / unlock / reason-change events. */
export function lockChangesFromFills(fills, profile) {
  const ordered = [...fills].sort(byTime)
  const events = []
  let prevLocked = false
  let prevReason = null
  const prefix = []
  for (const fill of ordered) {
    prefix.push(fill)
    const day = riskDayFromFills(prefix, profile)
    const locked = Boolean(day.lockedAt)
    const reason = day.lockReason ?? null
    if (locked === prevLocked && reason === prevReason) continue
    events.push({
      kind: locked ? 'lock' : 'unlock',
      at: iso(locked ? day.lockedAt : fill.filledAt),
      locked,
      lockReason: reason,
    })
    prevLocked = locked
    prevReason = reason
  }
  return events
}

function inSession(at, session) {
  const cal = simulationSession(session)
  if (!at || !cal) return false
  const t = new Date(at).getTime()
  return t >= Date.parse(cal.openAt) && t < Date.parse(cal.closeAt) + 4 * 60 * 60_000
}

/** Chronological lock / mental-stop / unplanned_broker events for one user session. */
export async function loadLockEvents(prisma, { userId, session, now = new Date() }) {
  const [fills, profile, day, positions, unplanned] = await Promise.all([
    prisma.tradeFill.findMany({ where: { userId, session, supersededById: null } }),
    loadRiskProfile(prisma, userId, now),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
    prisma.brokerPosition?.findMany ? prisma.brokerPosition.findMany({ where: { userId } }) : [],
    prisma.calendarEvent.findMany({ where: { userId, session, origin: 'unplanned_broker' } }),
  ])
  const events = lockChangesFromFills(fills, profile)
  if (day?.lockReason === 'manual' && day.lockedAt && !events.some((e) => e.kind === 'lock' && e.lockReason === 'manual')) {
    events.push({ kind: 'lock', at: iso(day.lockedAt), locked: true, lockReason: 'manual' })
  }
  for (const p of positions ?? []) {
    if (p.mentalStopAt && inSession(p.mentalStopAt, session)) {
      events.push({ kind: 'mental_stop', at: iso(p.mentalStopAt), symbol: p.symbol })
    }
  }
  for (const e of unplanned) {
    events.push({ kind: 'unplanned_broker', at: iso(e.createdAt), symbol: e.symbol ?? null })
  }
  return events.sort((a, b) => new Date(a.at) - new Date(b.at))
}
