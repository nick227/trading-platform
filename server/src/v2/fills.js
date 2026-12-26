// "I got in at…" / "I got out at…" (B3). TradeLoom only alerts, so the user's broker is the truth: these
// reported fills are what make the day's P&L, trade count, loss limit, losing streak and step-back real.
// Every change here writes its rows and then calls the ledger's settle() (ledger.js), which brings the block's
// state, the session's RiskDayState and its metric facts in line with the fills.
import { EventError } from './events.js'
import { positionOf, trackedFills } from './position.js'
import { settle, settleBlocks, settleSession } from './ledger.js'
import { groupBy } from './group.js'
import { serializedBy } from './serial.js'

export const CHECK_INS = new Set(['followed', 'late', 'moved_stop', 'other'])
const MAX_PRICE_DRIFT = 0.25 // a price more than 25% from the plan's buy price is almost certainly a typo

const cents = (dollars) => Math.round(dollars * 100)
const dollars = (c) => `$${(Math.abs(c) / 100).toFixed(2)}`

const byTime = (a, b) => new Date(a.filledAt) - new Date(b.filledAt)


/**
 * One trade per idea, average cost (position.js): closed once every share is sold, otherwise open with the
 * shares still held and what the partial sales have realized so far. Pure.
 */
export function tradesFromFills(fills) {
  const closed = []
  const open = []
  for (const [eventId, list] of groupBy(trackedFills(fills).sort(byTime), 'eventId')) {
    const pos = positionOf(list)
    if (!pos) continue
    if (pos.closed) {
      closed.push({ eventId, qty: pos.qty, buy: pos.buy, sell: pos.sell, boughtAt: pos.boughtAt, soldAt: pos.soldAt, pnlCents: pos.pnlCents, sales: pos.sells.length })
    } else if (pos.openQty > 0) {
      open.push({ eventId, qty: pos.openQty, boughtQty: pos.qty, soldQty: pos.soldQty, buy: pos.buy, boughtAt: pos.boughtAt, realizedCents: pos.realizedCents })
    }
  }
  closed.sort((a, b) => new Date(a.soldAt) - new Date(b.soldAt))
  return { closed, open }
}

/** A broker fill (still counting) on this side of the block: the broker is the record, so manual entry stops. */
const brokerSide = (fills, side) => fills.some((f) => f.source === 'broker' && !f.supersededById && f.side === side)

async function ownedEvent(prisma, userId, eventId) {
  const e = await prisma.calendarEvent.findUnique({ where: { id: eventId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
  if (!e || e.userId !== userId) throw new EventError('Block not found', 'NOT_FOUND', 404)
  // A practice block's trades are simulated (practice.js); a real fill would mix two records of one plan.
  if (e.versions[0]?.mode === 'practice') throw new EventError('This is a practice plan: the simulator records its trades. Stop practicing it before recording a real one.', 'PRACTICE_BLOCK', 409)
  return { event: e, current: e.versions[0] ?? null }
}

/**
 * Record a fill from the user's broker. A buy is recorded even when the day is locked or in its step-back:
 * the trade happened, and hiding it would make every limit wrong. The limits gate Start watching instead.
 */
async function recordFillNow(prisma, { userId, eventId, side, price, qty = null, at = null, now = new Date() }) {
  const { event, current } = await ownedEvent(prisma, userId, eventId)
  if (event.kind !== 'trade' || !current) throw new EventError('Only a planned trade can have fills', 'NOT_A_TRADE', 409)
  if (!['buy', 'sell'].includes(side)) throw new EventError('Say whether you bought or sold', 'BAD_SIDE')
  const p = Number(price)
  if (!Number.isFinite(p) || p <= 0) throw new EventError('Enter the price you got', 'BAD_PRICE')
  const ref = Number(current.entryPrice)
  if (ref > 0 && Math.abs(p - ref) / ref > MAX_PRICE_DRIFT) {
    throw new EventError(`$${p.toFixed(2)} is far from the plan’s $${ref.toFixed(2)} — check the price`, 'PRICE_FAR_FROM_PLAN')
  }
  const filledAt = at ? new Date(at) : now
  if (Number.isNaN(filledAt.getTime()) || filledAt > new Date(now.getTime() + 60_000)) throw new EventError('That time is in the future', 'BAD_TIME')
  const fills = await prisma.tradeFill.findMany({ where: { eventId, supersededById: null } })
  if (brokerSide(fills, side)) {
    throw new EventError(`Your broker already reported this ${side === 'buy' ? 'buy' : 'sale'} — it syncs automatically`, 'BROKER_SYNCED', 409)
  }
  const pos = positionOf(fills)
  let q
  if (side === 'buy') {
    // A broker can fill one order in pieces: more buy fills are fine while holding, up to the planned shares.
    if (pos?.soldQty > 0) throw new EventError('You’ve started selling this trade — record sales only', 'ONE_TRADE_PER_BLOCK', 409)
    if (pos) {
      if (event.state !== 'in_trade') throw new EventError('This block can’t take a buy now', 'BAD_TRANSITION', 409)
    } else if (!['planned', 'watching', 'done'].includes(event.state)) throw new EventError('This block can’t take a buy now', 'BAD_TRANSITION', 409)
    q = qty == null ? (pos ? Math.max(0, (current.sizedQty ?? 0) - pos.qty) : current.sizedQty) : Number(qty)
    // A repeated "I bought" (double click, retried request) for a buy already recorded in full.
    if (pos && qty == null && q === 0) throw new EventError('This buy is already recorded', 'ALREADY_RECORDED', 409)
    if (pos && Number.isInteger(q) && pos.qty + q > (current.sizedQty ?? 0)) {
      const riskCents = Number(current.sizingInputs?.riskCents ?? 0)
      throw new EventError(`That would make ${pos.qty + q} shares — more than the plan’s ${current.sizedQty}${riskCents ? ` (${dollars(riskCents)} risk)` : ''}`, 'OVER_PLAN', 409)
    }
  } else {
    if (!pos || pos.openQty <= 0) throw new EventError('Record the buy first', 'NOT_IN', 409)
    q = qty == null ? pos.openQty : Number(qty)
    if (Number.isInteger(q) && q > pos.openQty) throw new EventError(`You hold ${pos.openQty} shares — you can’t sell ${q}`, 'OVER_SELL')
    if (filledAt < new Date(pos.boughtAt)) throw new EventError('The sale can’t be before the buy', 'BAD_TIME')
  }
  if (!Number.isInteger(q) || q <= 0) throw new EventError('Enter how many shares', 'BAD_QTY')
  const fill = await prisma.tradeFill.create({ data: { userId, eventId, session: event.session, side, price: p, qty: q, filledAt } })
  // The block's state follows its fills first, so nothing after this (the activity log, the day's totals) can leave a
  // bought trade looking like it is still waiting to buy.
  // The fill is saved; everything below is derived. If a step fails the request still succeeds (a retry would be
  // refused as a repeat), the day view derives the state from fills anyway, and the next settle catches up.
  const bestEffort = async (label, fn) => {
    try { return await fn() } catch (err) { console.warn?.({ eventId, err: String(err?.message ?? err) }, label); return null }
  }
  const states = await bestEffort('v2_fill_settle_failed', () => settleBlocks(prisma, userId, [eventId]))
  await bestEffort('v2_fill_log_failed', () => prisma.alertFire.create({ data: { eventId, versionId: current.id, kind: side === 'buy' ? 'filled_buy' : 'filled_sell', price: p, feed: 'user', firedAt: filledAt } }))
  const settled = await bestEffort('v2_fill_session_settle_failed', () => settleSession(prisma, { userId, session: event.session }))
  return { fill, state: states?.[eventId] ?? null, day: settled?.day ?? null }
}

/** Removes the block's latest fill (a typo) and rebuilds the day. */
async function undoLastFillNow(prisma, { userId, eventId }) {
  const { event } = await ownedEvent(prisma, userId, eventId)
  const fills = await prisma.tradeFill.findMany({ where: { eventId, supersededById: null }, orderBy: { filledAt: 'desc' } })
  const last = fills[0]
  if (!last) throw new EventError('Nothing to undo', 'NO_FILLS', 409)
  if (last.source === 'broker') throw new EventError('That fill came from your broker — reassign it instead of undoing it', 'BROKER_FILL', 409)
  await prisma.tradeFill.delete({ where: { id: last.id } })
  // Undoing a sale reopens the trade, so its check-in (answered after the last sale) no longer applies.
  if (last.side === 'sell') await prisma.calendarEvent.update({ where: { id: eventId }, data: { checkIn: null, checkInAt: null } })
  const { states, day } = await settle(prisma, { userId, session: event.session, eventIds: [eventId] })
  return { removed: last.id, state: states[eventId], day }
}


/**
 * Move the get-out while holding the trade (L1). Shares never change: the position is already open.
 * Tightening (up to break-even or above) is immediate. Widening must be confirmed by the client (after its calm
 * pause) and can't put more at stake than the day's loss budget has left. R keeps the risk planned at the buy
 * (`sizingInputs.riskStop`), so a moved stop never rewrites how big the trade was meant to be.
 */
async function moveStopNow(prisma, { userId, eventId, stopPrice, confirmWiden = false }) {
  const { event, current } = await ownedEvent(prisma, userId, eventId)
  if (event.state !== 'in_trade' || !current) throw new EventError('The stop can only be moved while you hold the trade', 'NOT_IN_TRADE', 409)
  const stop = Math.round(Number(stopPrice) * 100) / 100
  if (!Number.isFinite(stop) || stop <= 0) throw new EventError('Enter a stop price', 'BAD_STOP')
  const goal = current.goalPrice == null ? null : Number(current.goalPrice)
  if (goal != null && stop >= goal) throw new EventError('The stop has to stay below the target', 'BAD_STOP')
  // An unplanned broker trade starts with no get-out: the first one set is its planned risk.
  const was = current.stopPrice == null ? null : Number(current.stopPrice)
  if (stop === was) throw new EventError('That’s already your stop', 'NO_CHANGE')
  const { open } = tradesFromFills(await prisma.tradeFill.findMany({ where: { eventId, supersededById: null } }))
  if (!open.length) throw new EventError('Record the buy first', 'NOT_IN', 409)
  const lossCents = Math.max(0, cents((open[0].buy - stop) * open[0].qty))
  const widening = was != null && stop < was
  if (widening) {
    if (!confirmWiden) throw new EventError(`Widening puts ${dollars(lossCents)} at stake. Confirm to continue`, 'CONFIRM_WIDEN', 409)
    // Since the cockpit lift the daily budget never blocks the user's own stop; the confirmation above is enough.
  }
  const riskStop = Number(current.sizingInputs?.riskStop ?? was ?? stop)
  const next = await prisma.calendarEventVersion.create({
    data: {
      eventId, version: current.version + 1, author: 'user', mode: current.mode, side: current.side ?? 'long', triggerMode: current.triggerMode,
      entryRule: current.entryRule ?? undefined, windowStartAt: current.windowStartAt, windowEndAt: current.windowEndAt,
      startBufferAt: current.startBufferAt ?? null, holdThroughClose: current.holdThroughClose ?? false,
      entryPrice: current.entryPrice, stopPrice: stop, goalPrice: current.goalPrice, sizedQty: current.sizedQty,
      sizingInputs: { ...(current.sizingInputs ?? {}), riskStop, note: widening ? 'widened_stop' : 'moved_stop' },
    },
  })
  await prisma.calendarEvent.update({ where: { id: eventId }, data: { currentVersionId: next.id } })
  await prisma.alertFire.create({ data: { eventId, versionId: next.id, kind: widening ? 'stop_widened' : 'stop_moved', price: stop, feed: 'user' } })
  // The first get-out on an unplanned broker trade becomes its risk stop, so its R changes.
  await settle(prisma, { userId, session: event.session, eventIds: [eventId] })
  return { current: next, widened: widening, lossCents }
}

/** "Was the plan followed?" after the exit. */
export const NOTE_MAX = 140

/** "Was the plan followed?" after the exit, with an optional one-line note. Answering again replaces it. */
async function checkInNow(prisma, { userId, eventId, answer, note = null, now = new Date() }) {
  const { event } = await ownedEvent(prisma, userId, eventId)
  if (!CHECK_INS.has(answer)) throw new EventError('Pick an answer', 'BAD_ANSWER')
  const text = note == null ? null : String(note).replace(/\s+/g, ' ').trim()
  if (text && text.length > NOTE_MAX) throw new EventError(`Keep the note to one line (${NOTE_MAX} characters)`, 'NOTE_TOO_LONG')
  const pos = positionOf(await prisma.tradeFill.findMany({ where: { eventId, supersededById: null } }))
  if (!pos?.soldQty) throw new EventError('Check in after you sell', 'NOT_SOLD', 409)
  if (!pos.closed) throw new EventError(`Check in after you sell the last ${pos.openQty} shares`, 'NOT_SOLD', 409)
  const updated = await prisma.calendarEvent.update({ where: { id: event.id }, data: { checkIn: answer, checkInAt: now, checkInNote: text || null } })
  await settle(prisma, { userId, session: event.session, eventIds: [event.id] }) // adherence
  return updated
}
export const recordFill = serializedBy(({ eventId }) => `event:${eventId}`, recordFillNow)
export const undoLastFill = serializedBy(({ eventId }) => `event:${eventId}`, undoLastFillNow)
export const moveStop = serializedBy(({ eventId }) => `event:${eventId}`, moveStopNow)
export const checkIn = serializedBy(({ eventId }) => `event:${eventId}`, checkInNow)
