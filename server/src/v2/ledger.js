// The trade ledger: what a user's fills imply, kept in one place.
//
// Every path that changes a block's fills (recordFill, undoLastFill, importFill, reassignBrokerFill) or the
// numbers its metrics are measured against (moveStop, checkIn) writes its rows, then calls settle(). settle()
// makes three things agree with the fills: each block's state (blockState.js), the session's RiskDayState, and
// the session's TradeMetricFacts. RiskDayState is rebuilt from every fill of the session, so an undo is exact.
import { loadRiskProfile } from './settings.js'
import { effectiveRiskProfile, computeRiskBudget } from './risk.js'
import { positionOf, trackedFills } from './position.js'
import { rollupSessions } from './tradeMetricRollup.js'
import { stateAfterFills, assertBlockTransition } from './blockState.js'
import { loadPaperIsolation } from './brokers/registry.js'
import { groupBy } from './group.js'

export const COOLDOWN_MS = 10 * 60_000 // step back 10 minutes after a losing exit before arming another block

const time = (f) => new Date(f.filledAt).getTime()

/** True when an Alpaca Paper fill must be excluded from live RiskDayState and exposure budgets. Pure. */
export function isPaperIsolatedFill(fill, isolation) {
  return Boolean(
    isolation?.hasLiveBroker
    && fill?.source === 'broker'
    && fill?.brokerConnectionId
    && isolation?.paperConnectionIds?.has(fill.brokerConnectionId),
  )
}

/** Filters out paper-isolated broker fills whenever the user has an active live broker connection. Pure. */
export function filterRiskFills(fills, isolation) {
  if (!isolation?.hasLiveBroker || !isolation?.paperConnectionIds?.size) return fills
  return fills.filter((f) => !isPaperIsolatedFill(f, isolation))
}

/**
 * Every sale across the day in time order, from each block's own average cost (positionOf): what it realized,
 * and on the block's last share, the whole trade's result. Pure.
 * @returns {{ eventId, at, realizedCents, closes, tradePnlCents }[]}
 */
export function salesFromFills(fills) {
  const ordered = trackedFills(fills).sort((a, b) => time(a) - time(b))
  const rank = new Map(ordered.map((f, i) => [f.id, i]))
  const sales = []
  for (const [eventId, list] of groupBy(ordered, 'eventId')) {
    for (const s of positionOf(list)?.sells ?? []) {
      sales.push({ eventId, at: s.filledAt, realizedCents: s.realizedCents, closes: s.closes, tradePnlCents: s.tradePnlCents, rank: rank.get(s.fillId) })
    }
  }
  // Same-instant sales keep the order the fills came in.
  sales.sort((a, b) => new Date(a.at) - new Date(b.at) || (a.rank ?? 0) - (b.rank ?? 0))
  return sales.map(({ rank: _rank, ...s }) => s)
}

/**
 * The risk day implied by the fills. A manual lock is kept; every other lock is derived. Pure.
 * Trades taken counts ideas bought into (a split fill is still one trade). Every sale counts toward the day's P&L
 * and the daily loss limit as it happens; the losing streak and the step-back are judged on the final sale.
 */
export function riskDayFromFills(fills, profile, previous = null) {
  const p = effectiveRiskProfile(profile)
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

/**
 * Rebuilds the session's RiskDayState from every fill that still counts (superseded manual fills never do).
 * `onLockChange(previous, next)` is told when the lock appears, clears or changes reason (broker sync logs it).
 * Read-only callers (the execution gates) also use it to get the day as the fills have it. Pass `profile` /
 * `isolation` when the caller already loaded them (loadExposure does).
 */
export async function rebuildDay(prisma, userId, session, { onLockChange = null, profile: knownProfile = null, isolation: knownIsolation = null } = {}) {
  const [fills, profile, previous, isolation] = await Promise.all([
    prisma.tradeFill.findMany({ where: { userId, session, supersededById: null } }),
    knownProfile ?? loadRiskProfile(prisma, userId),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
    knownIsolation ?? loadPaperIsolation(prisma, userId),
  ])
  const data = riskDayFromFills(filterRiskFills(fills, isolation), profile, previous)
  const was = { locked: Boolean(previous?.lockedAt), lockReason: previous?.lockReason ?? null }
  const now = { locked: Boolean(data.lockedAt), lockReason: data.lockReason ?? null }
  if (onLockChange && (was.locked !== now.locked || was.lockReason !== now.lockReason)) onLockChange(was, now)
  return prisma.riskDayState.upsert({ where: { userId_session: { userId, session } }, create: { userId, session, ...data }, update: data })
}

/**
 * The session's loss budget as the database has it, for "can I add X cents of exposure?" (risk.canAddExposure):
 * the effective profile, the day rebuilt from its fills, the session's trade blocks with their fills, and the
 * execution reservations not yet released. moveStop and both execution paths ask it; pass `profile` when it is
 * already loaded. Works inside a transaction (`db` may be a tx client).
 * @returns {Promise<{ profile, day, events, budget }>}
 */
export async function loadExposure(db, { userId, session, profile = null }) {
  const [p, isolation] = await Promise.all([
    profile ? effectiveRiskProfile(profile) : loadRiskProfile(db, userId),
    loadPaperIsolation(db, userId),
  ])
  const [day, rows, held] = await Promise.all([
    rebuildDay(db, userId, session, { profile: p, isolation }),
    db.calendarEvent.findMany({ where: { userId, session, kind: 'trade', state: { notIn: ['cancelled', 'archived'] } }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } }),
    db.brokerOrder.findMany({ where: { userId, session, leg: 'entry', reservationReleasedAt: null } }),
  ])
  const rawFills = rows.length ? await db.tradeFill.findMany({ where: { eventId: { in: rows.map((e) => e.id) }, supersededById: null }, orderBy: { filledAt: 'asc' } }) : []
  const fills = filterRiskFills(rawFills, isolation)
  const byEvent = groupBy(fills, 'eventId')
  const events = rows.map((e) => ({ ...e, current: e.versions?.[0] ?? null, fills: (byEvent.get(e.id) ?? []).map((f) => ({ ...f, price: Number(f.price), qty: Number(f.qty) })) }))
  const activeHeld = isolation.hasLiveBroker ? held.filter((r) => r.mode !== 'paper') : held
  const reservedCents = activeHeld.reduce((a, r) => a + (r.reservedRiskCents ?? 0), 0)
  return { profile: p, day, events, budget: computeRiskBudget({ profile: p, day, events, reservedCents }) }
}

/** Writes the state the block's fills imply, if it changed. Returns it, or null for a block that isn't the user's. */
async function settleBlock(prisma, userId, eventId) {
  const event = await prisma.calendarEvent.findUnique({ where: { id: eventId } })
  if (!event || event.userId !== userId) return null
  const fills = await prisma.tradeFill.findMany({ where: { eventId, supersededById: null } })
  const next = stateAfterFills(event, fills)
  if (next !== event.state) {
    assertBlockTransition(event.state, next)
    await prisma.calendarEvent.update({ where: { id: eventId }, data: { state: next } })
  }
  return next
}

/**
 * After a fill change: each named block's state, then the session's RiskDayState, then its TradeMetricFacts.
 * The metric rollup never throws (a failure is logged and reported in `metrics`), so it can't undo the change.
 * @returns {Promise<{ states: Record<string, string>, day: object, metrics: { session, upserted?, removed?, error? } }>}
 */
export async function settle(prisma, { userId, session, eventIds = [], now = new Date(), log = console, onLockChange = null }) {
  const states = await settleBlocks(prisma, userId, eventIds)
  const { day, metrics } = await settleSession(prisma, { userId, session, now, log, onLockChange })
  return { states, day, metrics }
}

/** settle()'s first half: each named block's state from its fills. @returns {Promise<Record<string, string>>} */
export async function settleBlocks(prisma, userId, eventIds = []) {
  const states = {}
  for (const id of new Set(eventIds.filter(Boolean))) {
    const state = await settleBlock(prisma, userId, id)
    if (state) states[id] = state
  }
  return states
}

/**
 * settle()'s second half: the session's RiskDayState and TradeMetricFacts. A batch of fill changes (a broker sync)
 * settles its blocks as it goes and calls this once per session at the end, so `onLockChange` sees the batch's
 * net lock transition, not every intermediate fill's.
 */
export async function settleSession(prisma, { userId, session, now = new Date(), log = console, onLockChange = null }) {
  const day = await rebuildDay(prisma, userId, session, { onLockChange })
  const [metrics] = await rollupSessions(prisma, { userId, sessions: [session], now, log })
  return { day, metrics }
}
