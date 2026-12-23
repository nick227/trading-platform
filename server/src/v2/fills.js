// "I got in at…" / "I got out at…" (B3). TradeLoom only alerts, so the user's broker is the truth: these
// reported fills are what make the day's P&L, trade count, loss limit, losing streak and step-back real.
// RiskDayState is rebuilt from all of the session's fills on every change, so an undo is exact.
import { EventError } from './events.js'
import { loadRiskProfile } from './settings.js'
import { RISK_DEFAULTS } from './risk.js'
import { positionOf, trackedFills } from './position.js'
import { rollupSessions } from './tradeMetricRollup.js'

// Post-write: refresh the session's per-trade metric facts, as broker sync does. rollupSessions never throws.
const refreshMetrics = (prisma, userId, session) => rollupSessions(prisma, { userId, sessions: [session] })

export const COOLDOWN_MS = 10 * 60_000 // step back 10 minutes after a losing exit before arming another block
export const CHECK_INS = new Set(['followed', 'late', 'moved_stop', 'other'])
const MAX_PRICE_DRIFT = 0.25 // a price more than 25% from the plan's buy price is almost certainly a typo

const cents = (dollars) => Math.round(dollars * 100)
const dollars = (c) => `$${(Math.abs(c) / 100).toFixed(2)}`

const byTime = (a, b) => new Date(a.filledAt) - new Date(b.filledAt)

function groupByEvent(fills) {
  const byEvent = new Map()
  for (const f of trackedFills(fills).sort(byTime)) {
    const list = byEvent.get(f.eventId) ?? []
    list.push(f)
    byEvent.set(f.eventId, list)
  }
  return byEvent
}

/**
 * One trade per idea, average cost (position.js): closed once every share is sold, otherwise open with the
 * shares still held and what the partial sales have realized so far. Pure.
 */
export function tradesFromFills(fills) {
  const closed = []
  const open = []
  for (const [eventId, list] of groupByEvent(fills)) {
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

/** Every sale across the day in time order: what it realized, and (on the last share) the whole trade's result. */
export function salesFromFills(fills) {
  const held = new Map() // eventId -> { qty, cost, realized }
  const out = []
  for (const f of trackedFills(fills).sort(byTime)) {
    const h = held.get(f.eventId) ?? { qty: 0, cost: 0, realized: 0 }
    const p = Number(f.price); const q = Number(f.qty)
    if (f.side === 'buy') {
      h.cost = (h.cost * h.qty + p * q) / (h.qty + q)
      h.qty += q
    } else if (f.side === 'sell' && h.qty > 0) {
      const s = Math.min(q, h.qty)
      const realizedCents = cents((p - h.cost) * s)
      h.realized += (p - h.cost) * s
      h.qty -= s
      out.push({ eventId: f.eventId, at: f.filledAt, realizedCents, closes: h.qty === 0, tradePnlCents: h.qty === 0 ? cents(h.realized) : null })
      if (h.qty === 0) h.realized = 0
    }
    held.set(f.eventId, h)
  }
  return out
}

/**
 * The risk day implied by the fills. A manual lock is kept; every other lock is derived. Pure.
 * Trades taken counts ideas bought into (a split fill is still one trade). Every sale counts toward the day's P&L
 * and the daily loss limit as it happens; the losing streak and the step-back are judged on the final sale.
 */
export function riskDayFromFills(fills, profile, previous = null) {
  const p = { ...RISK_DEFAULTS, ...(profile ?? {}) }
  // A short the desk can't track still counts toward the trade limit (its P&L can't be seen: see brokers/sync.js).
  const tradesTaken = new Set([
    ...trackedFills(fills).filter((f) => f.side === 'buy').map((f) => f.eventId),
    ...fills.filter((f) => !f.supersededById && f.matchStatus === 'short_untracked').map((f) => f.eventId),
  ]).size
  let realized = 0
  let streak = 0
  let lockedAt = null
  let lockReason = null
  let cooldownUntil = null
  for (const s of salesFromFills(fills)) {
    realized += s.realizedCents
    if (s.closes) {
      streak = s.tradePnlCents < 0 ? streak + 1 : 0
      if (s.tradePnlCents < 0) cooldownUntil = new Date(new Date(s.at).getTime() + (p.cooldownMinutes != null ? p.cooldownMinutes * 60_000 : COOLDOWN_MS))
    }
    if (!lockedAt && realized <= -p.dailyLossLimitCents) { lockedAt = new Date(s.at); lockReason = 'daily_loss' }
    if (!lockedAt && s.closes && streak >= p.maxConsecutiveLosses) { lockedAt = new Date(s.at); lockReason = 'consecutive_losses' }
  }
  if (previous?.lockReason === 'manual') { lockedAt = previous.lockedAt; lockReason = 'manual' }
  return { realizedPnlCents: realized, tradesTaken, consecutiveLosses: streak, lockedAt, lockReason, cooldownUntil }
}

/** The block state its fills imply: nothing yet → planned, shares still held → in_trade, all sold → done. */
export function stateFromFills(fills) {
  const pos = positionOf(fills)
  if (!pos) return 'planned'
  return pos.openQty > 0 ? 'in_trade' : 'done'
}

/**
 * Rebuilds the session's RiskDayState from every fill that still counts (superseded manual fills never do).
 * `onLockChange(previous, next)` is told when the lock appears, clears or changes reason (broker sync logs it).
 */
export async function rebuildDay(prisma, userId, session, { onLockChange = null } = {}) {
  const [fills, profile, previous] = await Promise.all([
    prisma.tradeFill.findMany({ where: { userId, session, supersededById: null } }),
    loadRiskProfile(prisma, userId),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
  ])
  const data = riskDayFromFills(fills, profile, previous)
  const was = { locked: Boolean(previous?.lockedAt), lockReason: previous?.lockReason ?? null }
  const now = { locked: Boolean(data.lockedAt), lockReason: data.lockReason ?? null }
  if (onLockChange && (was.locked !== now.locked || was.lockReason !== now.lockReason)) onLockChange(was, now)
  return prisma.riskDayState.upsert({ where: { userId_session: { userId, session } }, create: { userId, session, ...data }, update: data })
}

/** A broker fill (still counting) on this side of the block: the broker is the record, so manual entry stops. */
const brokerSide = (fills, side) => fills.some((f) => f.source === 'broker' && !f.supersededById && f.side === side)

async function ownedEvent(prisma, userId, eventId) {
  const e = await prisma.calendarEvent.findUnique({ where: { id: eventId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
  if (!e || e.userId !== userId) throw new EventError('Block not found', 'NOT_FOUND', 404)
  return { event: e, current: e.versions[0] ?? null }
}

/**
 * Record a fill from the user's broker. A buy is recorded even when the day is locked or in its step-back:
 * the trade happened, and hiding it would make every limit wrong. The limits gate Start watching instead.
 */
export async function recordFill(prisma, { userId, eventId, side, price, qty = null, at = null, now = new Date() }) {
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
  const state = stateFromFills([...fills, fill])
  await prisma.calendarEvent.update({ where: { id: eventId }, data: { state } })
  await prisma.alertFire.create({ data: { eventId, versionId: current.id, kind: side === 'buy' ? 'filled_buy' : 'filled_sell', price: p, feed: 'user', firedAt: filledAt } })
  const day = await rebuildDay(prisma, userId, event.session)
  await refreshMetrics(prisma, userId, event.session)
  return { fill, state, day }
}

/** Removes the block's latest fill (a typo) and rebuilds the day. */
export async function undoLastFill(prisma, { userId, eventId }) {
  const { event } = await ownedEvent(prisma, userId, eventId)
  const fills = await prisma.tradeFill.findMany({ where: { eventId, supersededById: null }, orderBy: { filledAt: 'desc' } })
  const last = fills[0]
  if (!last) throw new EventError('Nothing to undo', 'NO_FILLS', 409)
  if (last.source === 'broker') throw new EventError('That fill came from your broker — reassign it instead of undoing it', 'BROKER_FILL', 409)
  await prisma.tradeFill.delete({ where: { id: last.id } })
  const state = stateFromFills(fills.slice(1))
  // Undoing a sale reopens the trade, so its check-in (answered after the last sale) no longer applies.
  await prisma.calendarEvent.update({ where: { id: eventId }, data: { state, ...(last.side === 'sell' ? { checkIn: null, checkInAt: null } : {}) } })
  const day = await rebuildDay(prisma, userId, event.session)
  await refreshMetrics(prisma, userId, event.session)
  return { removed: last.id, state, day }
}


/**
 * Move the get-out while holding the trade (L1). Shares never change: the position is already open.
 * Tightening (up to break-even or above) is immediate. Widening must be confirmed by the client (after its calm
 * pause) and can't put more at stake than the day's loss budget has left. R keeps the risk planned at the buy
 * (`sizingInputs.riskStop`), so a moved stop never rewrites how big the trade was meant to be.
 */
export async function moveStop(prisma, { userId, eventId, stopPrice, confirmWiden = false }) {
  const { event, current } = await ownedEvent(prisma, userId, eventId)
  if (event.state !== 'in_trade' || !current) throw new EventError('The get-out can only be moved while you hold the trade', 'NOT_IN_TRADE', 409)
  const stop = Math.round(Number(stopPrice) * 100) / 100
  if (!Number.isFinite(stop) || stop <= 0) throw new EventError('Enter a get-out price', 'BAD_STOP')
  const goal = current.goalPrice == null ? null : Number(current.goalPrice)
  if (goal != null && stop >= goal) throw new EventError('The get-out has to stay below the goal', 'BAD_STOP')
  // An unplanned broker trade starts with no get-out: the first one set is its planned risk.
  const was = current.stopPrice == null ? null : Number(current.stopPrice)
  if (stop === was) throw new EventError('That’s already your get-out', 'NO_CHANGE')
  const { open } = tradesFromFills(await prisma.tradeFill.findMany({ where: { eventId, supersededById: null } }))
  if (!open.length) throw new EventError('Record the buy first', 'NOT_IN', 409)
  const lossCents = Math.max(0, cents((open[0].buy - stop) * open[0].qty))
  const widening = was != null && stop < was
  if (widening) {
    if (!confirmWiden) throw new EventError(`Widening puts ${dollars(lossCents)} at stake. Confirm to continue`, 'CONFIRM_WIDEN', 409)
    const [profile, dayState] = await Promise.all([
      loadRiskProfile(prisma, userId),
      prisma.riskDayState.findUnique({ where: { userId_session: { userId, session: event.session } } }),
    ])
    const p = { ...RISK_DEFAULTS, ...(profile ?? {}) }
    const left = Math.max(0, p.dailyLossLimitCents + Math.min(0, dayState?.realizedPnlCents ?? 0))
    if (lossCents > left) throw new EventError(`That would put ${dollars(lossCents)} at stake, more than the ${dollars(left)} left in today’s loss budget`, 'OVER_BUDGET', 409)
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
  await refreshMetrics(prisma, userId, event.session)
  return { current: next, widened: widening, lossCents }
}

/** "Was the plan followed?" after the exit. */
export const NOTE_MAX = 140

/** "Was the plan followed?" after the exit, with an optional one-line note. Answering again replaces it. */
export async function checkIn(prisma, { userId, eventId, answer, note = null, now = new Date() }) {
  const { event } = await ownedEvent(prisma, userId, eventId)
  if (!CHECK_INS.has(answer)) throw new EventError('Pick an answer', 'BAD_ANSWER')
  const text = note == null ? null : String(note).replace(/\s+/g, ' ').trim()
  if (text && text.length > NOTE_MAX) throw new EventError(`Keep the note to one line (${NOTE_MAX} characters)`, 'NOTE_TOO_LONG')
  const pos = positionOf(await prisma.tradeFill.findMany({ where: { eventId, supersededById: null } }))
  if (!pos?.soldQty) throw new EventError('Check in after you sell', 'NOT_SOLD', 409)
  if (!pos.closed) throw new EventError(`Check in after you sell the last ${pos.openQty} shares`, 'NOT_SOLD', 409)
  const updated = await prisma.calendarEvent.update({ where: { id: event.id }, data: { checkIn: answer, checkInAt: now, checkInNote: text || null } })
  await refreshMetrics(prisma, userId, event.session) // adherence
  return updated
}
