// "I got in at…" / "I got out at…" (B3). TradeLoom only alerts, so the user's broker is the truth: these
// reported fills are what make the day's P&L, trade count, loss limit, losing streak and step-back real.
// RiskDayState is rebuilt from all of the session's fills on every change, so an undo is exact.
import { EventError } from './events.js'
import { loadRiskProfile } from './settings.js'
import { RISK_DEFAULTS } from './risk.js'

export const COOLDOWN_MS = 5 * 60_000 // step back 5 minutes after a losing exit before arming another block
export const CHECK_INS = new Set(['followed', 'late', 'moved_stop', 'other'])
const MAX_PRICE_DRIFT = 0.25 // a price more than 25% from the plan's buy price is almost certainly a typo

const cents = (dollars) => Math.round(dollars * 100)

/** Pairs buys and sells per block in time order → closed trades and what is still open. Pure. */
export function tradesFromFills(fills) {
  const byEvent = new Map()
  for (const f of [...fills].sort((a, b) => new Date(a.filledAt) - new Date(b.filledAt))) {
    const list = byEvent.get(f.eventId) ?? []
    list.push(f)
    byEvent.set(f.eventId, list)
  }
  const closed = []
  const open = []
  for (const [eventId, list] of byEvent) {
    let buy = null
    for (const f of list) {
      if (f.side === 'buy') buy = f
      else if (buy) {
        const pnlCents = cents((Number(f.price) - Number(buy.price)) * f.qty)
        closed.push({ eventId, qty: f.qty, buy: Number(buy.price), sell: Number(f.price), boughtAt: buy.filledAt, soldAt: f.filledAt, pnlCents })
        buy = null
      }
    }
    if (buy) open.push({ eventId, qty: buy.qty, buy: Number(buy.price), boughtAt: buy.filledAt })
  }
  closed.sort((a, b) => new Date(a.soldAt) - new Date(b.soldAt))
  return { closed, open }
}

/** The risk day implied by the fills. A manual lock is kept; every other lock is derived. Pure. */
export function riskDayFromFills(fills, profile, previous = null) {
  const p = { ...RISK_DEFAULTS, ...(profile ?? {}) }
  const { closed } = tradesFromFills(fills)
  const tradesTaken = fills.filter((f) => f.side === 'buy').length
  let realized = 0
  let streak = 0
  let lockedAt = null
  let lockReason = null
  let cooldownUntil = null
  for (const t of closed) {
    realized += t.pnlCents
    streak = t.pnlCents < 0 ? streak + 1 : 0
    if (t.pnlCents < 0) cooldownUntil = new Date(new Date(t.soldAt).getTime() + (p.cooldownMinutes != null ? p.cooldownMinutes * 60_000 : COOLDOWN_MS))
    if (!lockedAt && realized <= -p.dailyLossLimitCents) { lockedAt = new Date(t.soldAt); lockReason = 'daily_loss' }
    if (!lockedAt && streak >= p.maxConsecutiveLosses) { lockedAt = new Date(t.soldAt); lockReason = 'consecutive_losses' }
  }
  if (previous?.lockReason === 'manual') { lockedAt = previous.lockedAt; lockReason = 'manual' }
  return { realizedPnlCents: realized, tradesTaken, consecutiveLosses: streak, lockedAt, lockReason, cooldownUntil }
}

async function rebuildDay(prisma, userId, session) {
  const [fills, profile, previous] = await Promise.all([
    prisma.tradeFill.findMany({ where: { userId, session } }),
    loadRiskProfile(prisma, userId),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
  ])
  const data = riskDayFromFills(fills, profile, previous)
  return prisma.riskDayState.upsert({ where: { userId_session: { userId, session } }, create: { userId, session, ...data }, update: data })
}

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
  const fills = await prisma.tradeFill.findMany({ where: { eventId } })
  const { open } = tradesFromFills(fills)
  let q
  if (side === 'buy') {
    if (!['planned', 'watching', 'done'].includes(event.state)) throw new EventError('This block can’t take a buy now', 'BAD_TRANSITION', 409)
    if (open.length) throw new EventError('You already hold this trade — record the sale first', 'ALREADY_IN', 409)
    if (fills.some((f) => f.side === 'buy')) throw new EventError('This idea already had its trade today', 'ONE_TRADE_PER_BLOCK', 409)
    q = qty == null ? current.sizedQty : Number(qty)
  } else {
    if (!open.length) throw new EventError('Record the buy first', 'NOT_IN', 409)
    q = qty == null ? open[0].qty : Number(qty)
    if (q !== open[0].qty) throw new EventError(`Sell all ${open[0].qty} shares — partial exits aren’t supported yet`, 'PARTIAL_EXIT')
    if (filledAt < new Date(open[0].boughtAt)) throw new EventError('The sale can’t be before the buy', 'BAD_TIME')
  }
  if (!Number.isInteger(q) || q <= 0) throw new EventError('Enter how many shares', 'BAD_QTY')
  const fill = await prisma.tradeFill.create({ data: { userId, eventId, session: event.session, side, price: p, qty: q, filledAt } })
  const state = side === 'buy' ? 'in_trade' : 'done'
  await prisma.calendarEvent.update({ where: { id: eventId }, data: { state } })
  await prisma.alertFire.create({ data: { eventId, versionId: current.id, kind: side === 'buy' ? 'filled_buy' : 'filled_sell', price: p, feed: 'user', firedAt: filledAt } })
  const day = await rebuildDay(prisma, userId, event.session)
  return { fill, state, day }
}

/** Removes the block's latest fill (a typo) and rebuilds the day. */
export async function undoLastFill(prisma, { userId, eventId }) {
  const { event } = await ownedEvent(prisma, userId, eventId)
  const fills = await prisma.tradeFill.findMany({ where: { eventId }, orderBy: { filledAt: 'desc' } })
  const last = fills[0]
  if (!last) throw new EventError('Nothing to undo', 'NO_FILLS', 409)
  await prisma.tradeFill.delete({ where: { id: last.id } })
  const state = last.side === 'sell' ? 'in_trade' : 'planned'
  await prisma.calendarEvent.update({ where: { id: eventId }, data: { state, ...(last.side === 'sell' ? { checkIn: null, checkInAt: null } : {}) } })
  const day = await rebuildDay(prisma, userId, event.session)
  return { removed: last.id, state, day }
}

const dollars = (c) => `$${(Math.abs(c) / 100).toFixed(2)}`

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
  const was = Number(current.stopPrice)
  if (stop === was) throw new EventError('That’s already your get-out', 'NO_CHANGE')
  const { open } = tradesFromFills(await prisma.tradeFill.findMany({ where: { eventId } }))
  if (!open.length) throw new EventError('Record the buy first', 'NOT_IN', 409)
  const lossCents = Math.max(0, cents((open[0].buy - stop) * open[0].qty))
  const widening = stop < was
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
  const riskStop = Number(current.sizingInputs?.riskStop ?? was)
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
  const sold = await prisma.tradeFill.findFirst({ where: { eventId, side: 'sell' } })
  if (!sold) throw new EventError('Check in after you sell', 'NOT_SOLD', 409)
  return prisma.calendarEvent.update({ where: { id: event.id }, data: { checkIn: answer, checkInAt: now, checkInNote: text || null } })
}
