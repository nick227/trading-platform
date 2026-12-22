// L9 auto-archive: manual drafts left untouched in the Unscheduled Ideas tray move to an Archive drawer after
// N completed XNYS trading sessions (3–5, default 3). Never deleted: Restore brings one back to today's tray.
//
// Age counts trading sessions, not calendar days, with the day it was last touched as day 1. A draft touched on
// Friday is "Day 1 of 3" on Friday, "Day 2" on Monday and "Day 3 of 3 — archives tonight" on Tuesday; it moves
// after Tuesday's close. Weekends and NYSE holidays never count.
import { isSimulationTradingDay, simulationSession, simulationSessionDateAt } from '../execution/simulation/calendar.js'
import { EventError } from './events.js'

export const ARCHIVE_DEFAULT = 3
export const ARCHIVE_RANGE = Object.freeze({ min: 3, max: 5 })

const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** Trading sessions in [from, to], both included. 0 when to < from. */
export function tradingSessionsElapsed(from, to) {
  if (!from || !to || to < from) return 0
  let n = 0
  for (let d = from; d <= to; d = addDays(d, 1)) if (isSimulationTradingDay(d)) n += 1
  return n
}

/** The latest session whose regular hours are over at `now`. */
export function lastCompletedSession(now = new Date()) {
  const today = simulationSessionDateAt(now)
  const cal = simulationSession(today)
  if (cal && now >= new Date(cal.closeAt)) return today
  let d = addDays(today, -1)
  while (!isSimulationTradingDay(d)) d = addDays(d, -1)
  return d
}

const touched = (e) => e.lastTouchedSession ?? e.session

/** A draft's age today: { day, of, archivesTonight }. */
export function draftAge(e, { today, after = ARCHIVE_DEFAULT }) {
  const day = tradingSessionsElapsed(touched(e), today)
  return { day, of: after, archivesTonight: isSimulationTradingDay(today) && day >= after }
}

function qualifies(e, fillCount, { completed, after }) {
  return e.state === 'unscheduled' && e.predictionId == null && fillCount === 0
    && tradingSessionsElapsed(touched(e), completed) >= after
}

/**
 * Archive stale drafts. Idempotent: archived rows are no longer 'unscheduled', so a second run finds nothing.
 * userId limits the sweep to one user (the GET /day fallback); without it, every user (the nightly job).
 */
export async function sweepStaleDrafts(prisma, { userId = null, now = new Date() } = {}) {
  const completed = lastCompletedSession(now)
  const candidates = await prisma.calendarEvent.findMany({
    where: { ...(userId ? { userId } : {}), state: 'unscheduled', predictionId: null },
    select: { id: true, userId: true, session: true, state: true, predictionId: true, lastTouchedSession: true },
  })
  if (!candidates.length) return { archived: [] }
  const users = [...new Set(candidates.map((c) => c.userId))]
  const prefs = await prisma.userPreference.findMany({ where: { userId: { in: users } }, select: { userId: true, draftArchiveAfterSessions: true } })
  const afterFor = (u) => prefs.find((p) => p.userId === u)?.draftArchiveAfterSessions ?? ARCHIVE_DEFAULT
  const archived = []
  for (const e of candidates) {
    if (tradingSessionsElapsed(touched(e), completed) < afterFor(e.userId)) continue
    const fills = await prisma.tradeFill.count({ where: { eventId: e.id } })
    if (!qualifies(e, fills, { completed, after: afterFor(e.userId) })) continue
    // Conditional update: a draft edited or placed between the read and the write is left alone.
    const r = await prisma.calendarEvent.updateMany({ where: { id: e.id, state: 'unscheduled' }, data: { state: 'archived', archivedAt: now, archiveReason: 'stale_draft' } })
    if (r.count) archived.push(e.id)
  }
  return { archived }
}

/** The Archive drawer: newest first, with each row's current version. */
export async function listArchived(prisma, { userId, limit = 50 }) {
  const [items, total] = await Promise.all([
    prisma.calendarEvent.findMany({ where: { userId, state: 'archived' }, orderBy: { archivedAt: 'desc' }, take: limit,
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } } }),
    prisma.calendarEvent.count({ where: { userId, state: 'archived' } }),
  ])
  return { items: items.map(({ versions, ...e }) => ({ ...e, current: versions[0] ?? null })), total }
}

/** Restore to today's tray: keeps title, note and levels; the age counter starts again. */
export async function restoreDraft(prisma, { userId, eventId, now = new Date() }) {
  const e = await prisma.calendarEvent.findUnique({ where: { id: eventId } })
  if (!e || e.userId !== userId) throw new EventError('Block not found', 'NOT_FOUND', 404)
  const fills = await prisma.tradeFill.count({ where: { eventId } })
  if (e.state !== 'archived' || fills > 0) throw new EventError('Only an archived draft can be restored', 'BAD_TRANSITION', 409)
  const today = simulationSessionDateAt(now)
  return prisma.calendarEvent.update({ where: { id: eventId }, data: { state: 'unscheduled', session: today, lastTouchedSession: today, archivedAt: null, archiveReason: null } })
}

/** Carry selected drafts to the next trading session (Close-Out Ritual): resets their age. */
export async function carryDrafts(prisma, { userId, eventIds = [], session }) {
  let next = addDays(session, 1)
  while (!isSimulationTradingDay(next)) next = addDays(next, 1)
  const r = await prisma.calendarEvent.updateMany({ where: { id: { in: eventIds }, userId, state: 'unscheduled' }, data: { lastTouchedSession: next } })
  return { carried: r.count, to: next }
}
