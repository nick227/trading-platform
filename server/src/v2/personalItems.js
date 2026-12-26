// Personal schedule items that need no Alpha Engine, no AI and no broker (Morning Plan): a reminder at a time, and a
// price alert on a stock. They are calendar blocks like any other (kind 'reminder' | 'alert'), share the block
// lifecycle (watching → done, or cancelled) and are run by the worker's alert loop, which pushes them like any alert.
//
//   Reminder:    fires once at its time ("9:25 · Check the jobs number"). Any time on a trading day, pre-market too.
//   Price alert: fires once when a LIVE trade crosses the price in the chosen direction, between now and the close.
//                Delayed prices never fire it. If the close comes first it ends quietly as "didn't happen".
import { EventError } from './events.js'
import { knownSymbol } from './symbols.js'
import { simulationSession, isSimulationTradingDay, simulationSessionDateAt } from '../execution/simulation/calendar.js'

const TITLE_MAX = 80
const DIRECTIONS = new Set(['above', 'below'])
const REMINDER_CARD_MIN = 15 // how tall a reminder sits on the grid; it fires at the start

function cleanText(v, max, label) {
  if (v == null) return null
  const t = String(v).trim().replace(/\s+/g, ' ')
  if (t.length > max) throw new EventError(`${label} can be at most ${max} characters`, 'TOO_LONG')
  return t || null
}

function tradingDay(session) {
  try { if (isSimulationTradingDay(session)) return simulationSession(session) } catch { /* outside the calendar */ }
  throw new EventError('The market isn’t open that day', 'MARKET_CLOSED')
}

/** Did this live trade cross the alert's price? Pure. */
export function crossed(direction, level, px) {
  if (px == null || level == null) return false
  return direction === 'below' ? px <= level : px >= level
}

async function createItem(prisma, { userId, session, symbol, kind, title, thesis = null, version }) {
  const event = await prisma.calendarEvent.create({
    data: { userId, session, symbol, kind, predictionId: null, state: 'watching', title, thesis, lastTouchedSession: session,
      versions: { create: [{ version: 1, author: 'user', ...version }] } },
    include: { versions: true },
  })
  const v = event.versions[0]
  await prisma.calendarEvent.update({ where: { id: event.id }, data: { currentVersionId: v.id } })
  await prisma.alertFire.create({ data: { eventId: event.id, versionId: v.id, kind: 'created', feed: 'user' } })
  return { event: { ...event, currentVersionId: v.id }, current: v }
}

/** A reminder's fields from { at (ISO), title, symbol? }. The session is the trading day of `at` (ET). */
async function reminderFields(prisma, body, now) {
  const at = new Date(body.at)
  if (!Number.isFinite(at.getTime())) throw new EventError('Pick a time', 'TIME_REQUIRED')
  if (at <= now) throw new EventError('Pick a time later than now', 'PAST_TIME')
  const session = simulationSessionDateAt(at.toISOString())
  tradingDay(session)
  const title = cleanText(body.title, TITLE_MAX, 'The reminder')
  if (!title) throw new EventError('Say what to remind you about', 'TITLE_REQUIRED')
  let symbol = null
  if (body.symbol) {
    symbol = String(body.symbol).trim().toUpperCase()
    if (!(await knownSymbol(prisma, symbol))) throw new EventError(`${symbol} isn’t a stock the desk knows`, 'BAD_SYMBOL')
  }
  return { session, symbol, title, version: { windowStartAt: at, windowEndAt: new Date(at.getTime() + REMINDER_CARD_MIN * 60_000) } }
}

/** A reminder: { at (ISO), title, symbol? }. */
export async function createReminder(prisma, { userId, body = {}, now = new Date() }) {
  return createItem(prisma, { userId, kind: 'reminder', ...(await reminderFields(prisma, body, now)) })
}

/** A price alert's fields from { symbol, price, direction: 'above' | 'below', session?, title? }. Active from now (or the open) to the close. */
async function alertFields(prisma, body, now) {
  const symbol = String(body.symbol ?? '').trim().toUpperCase()
  if (!(await knownSymbol(prisma, symbol))) throw new EventError(`${symbol || 'That'} isn’t a stock the desk knows`, 'BAD_SYMBOL')
  const level = Number(body.price)
  if (!(level > 0) || level > 1_000_000) throw new EventError('Enter a price above $0', 'BAD_PRICE')
  const direction = body.direction ?? 'above'
  if (!DIRECTIONS.has(direction)) throw new EventError('Pick above or below', 'BAD_DIRECTION')
  const session = body.session ?? simulationSessionDateAt(now.toISOString())
  const cal = tradingDay(session)
  const close = new Date(cal.closeAt)
  if (close <= now) throw new EventError('That day’s session is over', 'PAST_SESSION')
  const open = new Date(cal.openAt)
  return { session, symbol, title: cleanText(body.title, TITLE_MAX, 'The note'), version: {
    side: direction, entryPrice: Math.round(level * 10_000) / 10_000,
    windowStartAt: now > open ? now : open, windowEndAt: close,
  } }
}

/** A price alert: { symbol, price, direction, session?, title? }. */
export async function createPriceAlert(prisma, { userId, body = {}, now = new Date() }) {
  return createItem(prisma, { userId, kind: 'alert', ...(await alertFields(prisma, body, now)) })
}

async function ownedItem(prisma, userId, eventId) {
  const e = await prisma.calendarEvent.findUnique({ where: { id: eventId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
  if (!e || e.userId !== userId) throw new EventError('Not found', 'NOT_FOUND', 404)
  if (!['reminder', 'alert'].includes(e.kind)) throw new EventError('Only a reminder or price alert can be changed here', 'BAD_KIND', 409)
  if (e.state !== 'watching') throw new EventError('It has already gone off', 'ALREADY_DONE', 409)
  return e
}

/** Change a reminder or price alert before it fires. Same rules as creating one; the edit is a new version. */
export async function updateItem(prisma, { userId, eventId, body = {}, now = new Date() }) {
  const e = await ownedItem(prisma, userId, eventId)
  const f = e.kind === 'alert' ? await alertFields(prisma, body, now) : await reminderFields(prisma, body, now)
  const v = await prisma.calendarEventVersion.create({ data: { eventId, version: (e.versions[0]?.version ?? 0) + 1, author: 'user', ...f.version } })
  const event = await prisma.calendarEvent.update({ where: { id: eventId }, data: {
    currentVersionId: v.id, session: f.session, symbol: f.symbol, title: f.title, lastTouchedSession: f.session,
  } })
  return { event, current: v }
}

/** Remove a reminder or price alert before it fires. */
export async function cancelItem(prisma, { userId, eventId }) {
  await ownedItem(prisma, userId, eventId)
  return prisma.calendarEvent.update({ where: { id: eventId }, data: { state: 'cancelled' } })
}
