// Practice: the isolated paper simulator (Morning Plan MP2). A practice block is a normal calendar block whose
// current version has mode 'practice'. The worker's price checker (alerts.js) decides WHEN something happens; this
// module decides WHAT the simulator records, in PracticeTrade only — never TradeFill — so simulated results can't
// reach any real ledger (risk, portfolio, trade metrics, public profiles, broker sync).
//
// Fill assumptions, stated on every record and shown to the user:
//   - Entry: the first live trade that crossed the buy price, plus FRICTION_PER_SIDE. Never the planned level.
//   - Stop / sell-by: the live trade that hit it (or the last live trade before sell-by), minus FRICTION_PER_SIDE.
//   - Target: the target price minus FRICTION_PER_SIDE (a resting limit order fills at its price).
//   - Friction is Alpha Engine's backtest assumption: $0.02 a share round trip (spread + slippage), split per side.
//   - Delayed or stale prices never fill anything; a sell-by exit says how old its price was.
import { EventError, MOVING_LEVEL_SETUPS } from './events.js'
import { serializedBy } from './serial.js'

/**
 * The simulator is off unless V2_PRACTICE_ENABLED=true (fails closed). It ships switched off in production until
 * it has been checked against a live market session; while off the API refuses Practice, the worker never runs
 * the simulator and the app hides the button.
 */
export function practiceEnabled(env = process.env) {
  return env.V2_PRACTICE_ENABLED === 'true'
}

export const FRICTION_PER_SIDE = 0.01
const r4 = (v) => Math.round(v * 10_000) / 10_000
const n = (v) => (v == null || v === '' ? null : Number(v))

/** Shares for a practice entry: the plan's sized quantity, else the version's risk at the actual entry. Pure. */
export function practiceQty(version, entryPrice) {
  if (version?.sizedQty) return version.sizedQty
  const riskCents = n(version?.sizingInputs?.riskCents)
  const stop = n(version?.stopPrice)
  if (!riskCents || stop == null || !(entryPrice > stop)) return null
  const q = Math.floor(riskCents / 100 / (entryPrice - stop))
  return q > 0 ? q : null
}

/** The simulated entry for a trigger observed at `observed`. Pure. */
export function simEntry(observed) {
  return r4(observed + FRICTION_PER_SIDE)
}

/** The simulated exit: reason 'goal' fills at the target, 'stop' and 'sell_by' at the observed trade. Pure. */
export function simExit(reason, { observed, goal }) {
  const ref = reason === 'goal' && goal != null ? goal : observed
  return r4(ref - FRICTION_PER_SIDE)
}

export function pnlCents(entry, exit, qty) {
  return Math.round((exit - entry) * qty * 100)
}

const assumptions = (extra = {}) => ({ frictionPerShare: FRICTION_PER_SIDE * 2, feed: 'iex', ...extra })

// ── Worker side: the alert loop hands every checker event of a practice block here ────────────────────────────

/** A practice block's checker fired `ev` (trigger | stop | goal | window_close). Idempotent per version. */
export async function onPracticeEvent(prisma, block, ev) {
  const existing = await prisma.practiceTrade.findFirst({ where: { versionId: block.versionId } })
  if (ev.kind === 'trigger') {
    if (existing) return existing
    const entryPrice = simEntry(Number(ev.price))
    const qty = practiceQty(block.version, entryPrice)
    return prisma.practiceTrade.create({ data: {
      userId: block.userId, eventId: block.id, versionId: block.versionId, session: block.session, symbol: block.symbol,
      status: qty ? 'open' : 'expired', qty, entryAt: ev.at, entryPrice: qty ? entryPrice : null,
      exitReason: qty ? null : 'unsized', assumptions: assumptions({ entryRef: Number(ev.price) }),
    } })
  }
  if (ev.kind === 'window_close') {
    if (existing) return existing
    const row = await prisma.practiceTrade.create({ data: {
      userId: block.userId, eventId: block.id, versionId: block.versionId, session: block.session, symbol: block.symbol,
      status: 'expired', exitAt: ev.at, exitReason: 'window_closed', assumptions: assumptions(),
    } })
    await prisma.calendarEvent.updateMany({ where: { id: block.id, state: 'watching' }, data: { state: 'done' } })
    return row
  }
  if ((ev.kind === 'stop' || ev.kind === 'goal') && existing?.status === 'open') {
    return closePractice(prisma, block, existing, ev.kind, { observed: Number(ev.price), at: ev.at })
  }
  return existing ?? null
}

/** Sell-by: close an open practice trade at the last live price seen (alerts-only blocks just get the reminder). */
export async function closeAtSellBy(prisma, block, { lastPrice, lastAt, at }) {
  const open = await prisma.practiceTrade.findFirst({ where: { versionId: block.versionId, status: 'open' } })
  if (!open) return null
  if (lastPrice == null) {
    // No live price since the entry: close it with no exit price and no result rather than invent one.
    const row = await prisma.practiceTrade.update({ where: { id: open.id }, data: {
      status: 'closed', exitAt: at, exitPrice: null, exitReason: 'sell_by', pnlCents: null,
      assumptions: { ...(open.assumptions ?? {}), noLivePrice: true },
    } })
    await prisma.calendarEvent.updateMany({ where: { id: block.id, state: 'watching' }, data: { state: 'done' } })
    return row
  }
  const ageMs = lastAt ? Math.max(0, new Date(at).getTime() - new Date(lastAt).getTime()) : null
  return closePractice(prisma, block, open, 'sell_by', { observed: lastPrice, at, extra: { exitQuoteAgeMs: ageMs } })
}

async function closePractice(prisma, block, open, reason, { observed, at, extra = {} }) {
  const exitPrice = simExit(reason, { observed, goal: n(block.goal) })
  const entry = Number(open.entryPrice)
  const row = await prisma.practiceTrade.update({ where: { id: open.id }, data: {
    status: 'closed', exitAt: at, exitPrice, exitReason: reason, pnlCents: pnlCents(entry, exitPrice, open.qty),
    assumptions: { ...(open.assumptions ?? {}), exitRef: reason === 'goal' ? n(block.goal) : observed, ...extra },
  } })
  await prisma.calendarEvent.updateMany({ where: { id: block.id, state: 'watching' }, data: { state: 'done' } })
  return row
}

// ── API side: turning practice on and off ─────────────────────────────────────────────────────────────────────

async function loadOwnedTrade(prisma, userId, eventId) {
  const e = await prisma.calendarEvent.findUnique({ where: { id: eventId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
  if (!e || e.userId !== userId) throw new EventError('Block not found', 'NOT_FOUND', 404)
  if (e.kind !== 'trade') throw new EventError('Only a trade can be practiced', 'NOT_A_TRADE', 409)
  return { event: e, current: e.versions[0] ?? null }
}

/**
 * Practice this: the block's next version is mode 'practice' and it starts watching. Refused once anything real or
 * simulated has happened, for a moving-level setup, or after the window. Undo (`on: false`) only before the entry.
 */
async function setPracticeNow(prisma, { userId, eventId, on = true, now = new Date(), env = process.env }) {
  if (on && !practiceEnabled(env)) throw new EventError('Practice isn’t available yet', 'PRACTICE_OFF', 403)
  const { event, current } = await loadOwnedTrade(prisma, userId, eventId)
  if (!current) throw new EventError('Block has no content yet', 'NO_VERSION', 409)
  const already = current.mode === 'practice'
  if (on === already) return { event, current }
  const fills = await prisma.tradeFill.count({ where: { eventId } })
  if (fills > 0) throw new EventError('You recorded a real trade on this plan, so it can’t be practiced', 'HAS_FILLS', 409)
  const sim = await prisma.practiceTrade.findFirst({ where: { eventId } })
  if (sim) throw new EventError(on ? 'This plan was already practiced' : 'The practice trade has started; it runs to its plan', 'PRACTICE_STARTED', 409)
  if (on) {
    if (!['planned', 'watching'].includes(event.state)) throw new EventError('Only a scheduled plan can be practiced', 'BAD_TRANSITION', 409)
    if (current.windowEndAt && now >= new Date(current.windowEndAt)) throw new EventError('This window has already closed', 'WINDOW_CLOSED', 409)
    const setupId = event.predictionId ? (await prisma.setupPrediction.findUnique({ where: { id: event.predictionId } }))?.setupId : null
    if (MOVING_LEVEL_SETUPS.has(setupId)) throw new EventError('This price moves during the day, so it can’t be practiced yet', 'MOVING_LEVEL', 409)
    const awaitingOrb = setupId === 'orb' && current.entryPrice == null
    if (current.entryPrice == null && !awaitingOrb) throw new EventError('Set a buy price first', 'NO_LEVELS', 409)
  }
  const { id: _id, createdAt: _c, version, ...rest } = current
  for (const k of ['entryRule', 'sizingInputs']) if (rest[k] == null) delete rest[k] // Prisma refuses a bare null Json
  const next = await prisma.calendarEventVersion.create({ data: { ...rest, eventId, version: version + 1, author: 'user', mode: on ? 'practice' : 'watching' } })
  const state = on ? 'watching' : 'planned'
  const updated = await prisma.calendarEvent.update({ where: { id: eventId }, data: { currentVersionId: next.id, state } })
  await prisma.alertFire.create({ data: { eventId, versionId: next.id, kind: on ? 'practice_on' : 'practice_off', feed: 'user' } })
  return { event: updated, current: next }
}
export const setPractice = serializedBy(({ eventId }) => `event:${eventId}`, setPracticeNow)

/** PracticeTrade rows for a set of blocks, keyed by eventId (the latest version's row wins). */
export async function practiceByEvent(prisma, eventIds) {
  if (!eventIds.length || !prisma.practiceTrade?.findMany) return new Map()
  const rows = await prisma.practiceTrade.findMany({ where: { eventId: { in: eventIds } }, orderBy: { createdAt: 'asc' } })
  return new Map(rows.map((r) => [r.eventId, r]))
}

/** The public shape of a practice record (numbers, never Decimals). */
export function practiceView(row) {
  if (!row) return null
  return {
    status: row.status, qty: row.qty, entryAt: row.entryAt, entryPrice: n(row.entryPrice), exitAt: row.exitAt,
    exitPrice: n(row.exitPrice), exitReason: row.exitReason, pnlCents: row.pnlCents, assumptions: row.assumptions ?? {},
  }
}
