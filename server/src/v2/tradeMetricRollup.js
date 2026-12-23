// Per-trade metric facts for CadenceDesk (v2), pre-aggregated from TradeFill so Review and (later) public profiles
// read one row per trade instead of re-deriving every fill.
//
// One TradeMetricFact row per trade block (CalendarEvent, kind 'trade') that has at least one tracked buy:
//   eventType 'v2_trade', sourceType 'V2_TRADE', sourceId = the block id, sourceExecutionId = 'v2:<block id>' (the
//   upsert key). Legacy readers all filter eventType 'fill', so these rows never reach the legacy metrics routes.
//
// Which fills count: the same ones the desk counts (position.js isTrackedFill): never a manual fill superseded by
// the broker's record, never a broker short or untracked exit. `fillSource` says where the trade's fills came from,
// broker over paper over manual, so readers can keep to broker/paper-backed trades.
//
// Idempotent: every value is recomputed from the fills; re-running a session upserts the same rows and removes the
// facts of blocks that no longer have a tracked buy (a fill reassigned away).
import { positionOf, trackedFills } from './position.js'
import { groupBy } from './group.js'

export const V2_EVENT_TYPE = 'v2_trade'
export const V2_SOURCE_TYPE = 'V2_TRADE'
export const factKey = (eventId) => `v2:${eventId}`

const num = (v) => (v == null ? null : Number(v))
const round = (v, dp) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** dp) / 10 ** dp)
const minutesBetween = (a, b) => Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000))

/** broker over paper over manual, among the fills that count. */
export function fillSourceOf(fills) {
  const sources = new Set(fills.map((f) => f.source ?? 'manual'))
  return sources.has('broker') ? 'broker' : sources.has('paper') ? 'paper' : 'manual'
}

/**
 * The user's own check-in, folded to three values, so adherence can be crossed with outcome:
 * followed · broke (late, moved stop, other) · unrated (no check-in yet). A block the broker created for a trade
 * with no plan is 'unplanned': there was nothing to follow.
 */
export function adherenceOf(event) {
  if (event?.origin === 'unplanned_broker') return 'unplanned'
  if (!event?.checkIn) return 'unrated'
  return event.checkIn === 'followed' ? 'followed' : 'broke'
}

/** win · loss · scratch once every share is sold; open until then. */
export function outcomeOf(pos) {
  if (!pos.closed) return 'open'
  return pos.realizedCents > 0 ? 'win' : pos.realizedCents < 0 ? 'loss' : 'scratch'
}

/**
 * Entry slippage: the weighted-average buy against the plan's buy price. Positive = paid more than planned (the
 * Review drawer's sign). Null without a planned price.
 */
export function entrySlippageOf({ plannedEntry, avgBuy, qty }) {
  if (plannedEntry == null || !(plannedEntry > 0) || avgBuy == null) return { plannedEntryCents: null, entrySlippageCents: null, entrySlippageBps: null }
  return {
    plannedEntryCents: Math.round(plannedEntry * 100),
    entrySlippageCents: Math.round((avgBuy - plannedEntry) * qty * 100),
    entrySlippageBps: round(((avgBuy - plannedEntry) / plannedEntry) * 10_000, 2),
  }
}

/**
 * The metric fact for one block, or null when it has no tracked buy. Pure.
 * event: { id, userId, session, symbol, origin, checkIn, current: { entryPrice, stopPrice, sizingInputs } | null }
 */
export function tradeMetricOf(event, fills, { now = new Date() } = {}) {
  const tracked = trackedFills(fills)
  const v = event?.current ?? null
  const plannedEntry = num(v?.entryPrice)
  const stop = num(v?.stopPrice)
  // R is measured against the stop the size was computed from, as on the Review drawer.
  const riskStop = v?.sizingInputs?.riskStop != null ? Number(v.sizingInputs.riskStop) : stop
  const pos = positionOf(tracked, plannedEntry, riskStop)
  if (!pos) return null
  const costOfSold = pos.buy * pos.soldQty
  const pnl = pos.realizedCents / 100
  const lastExit = pos.lastSoldAt
  return {
    sourceExecutionId: factKey(event.id),
    eventType: V2_EVENT_TYPE,
    sourceType: V2_SOURCE_TYPE,
    sourceId: event.id,
    userId: event.userId,
    date: new Date(`${event.session}T00:00:00.000Z`),
    botId: null,
    templateId: null,
    ticker: event.symbol ?? '',
    direction: 'buy', // long-only desk
    quantity: pos.qty,
    soldQty: pos.soldQty,
    entryPrice: round(pos.buy, 4),
    exitPrice: round(pos.avgSell ?? 0, 4), // 0 until a share is sold; `closed` says whether it is final
    pnl: round(pnl, 2),
    returnPct: costOfSold > 0 ? round((pnl / costOfSold) * 100, 4) : 0,
    isWin: pos.closed && pos.realizedCents > 0,
    capitalUsed: round(pos.buy * pos.qty, 2),
    allocatedCapital: round(pos.buy * pos.qty, 2),
    dailyEquityReturn: 0,
    holdingMinutes: lastExit ? minutesBetween(pos.boughtAt, lastExit) : 0,
    processed: true,
    closed: pos.closed,
    realizedR: round(pos.realizedR, 4),
    ...entrySlippageOf({ plannedEntry, avgBuy: pos.buy, qty: pos.qty }),
    checkIn: event.checkIn ?? null,
    adherence: adherenceOf(event),
    outcome: outcomeOf(pos),
    fillSource: fillSourceOf(tracked),
    fillCount: tracked.length,
    rolledUpAt: now,
  }
}

const sessionDay = (session) => new Date(`${session}T00:00:00.000Z`)

/**
 * Rolls up one user's session: upserts a fact per trade block with fills, and drops the facts of that session's
 * blocks that no longer have a tracked buy. Returns { session, upserted, removed }.
 */
export async function rollupSession(prisma, { userId, session, now = new Date() }) {
  const fills = await prisma.tradeFill.findMany({ where: { userId, session } })
  const eventIds = [...new Set(fills.map((f) => f.eventId))]
  const events = eventIds.length
    ? await prisma.calendarEvent.findMany({ where: { id: { in: eventIds } }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
    : []
  const fillsByEvent = groupBy(fills, 'eventId')
  const facts = []
  for (const e of events) {
    if (e.userId !== userId || e.kind !== 'trade') continue
    const fact = tradeMetricOf({ ...e, session, current: e.versions?.[0] ?? null }, fillsByEvent.get(e.id) ?? [], { now })
    if (fact) facts.push(fact)
  }
  for (const fact of facts) {
    const { sourceExecutionId, ...update } = fact
    await prisma.tradeMetricFact.upsert({ where: { sourceExecutionId }, create: fact, update })
  }
  const day = sessionDay(session)
  const { count: removed } = await prisma.tradeMetricFact.deleteMany({
    where: { userId, eventType: V2_EVENT_TYPE, date: { gte: day, lte: day }, sourceId: { notIn: facts.map((f) => f.sourceId) } },
  })
  return { session, upserted: facts.length, removed }
}

/** Several sessions of one user. Never throws: a failure is logged and reported, so a sync is never undone by it. */
export async function rollupSessions(prisma, { userId, sessions, now = new Date(), log = console }) {
  const out = []
  for (const session of [...new Set(sessions)]) {
    try {
      out.push(await rollupSession(prisma, { userId, session, now }))
    } catch (err) {
      log.error?.({ userId, session, err: String(err?.message ?? err).slice(0, 200) }, 'v2_trade_metric_rollup_failed')
      out.push({ session, error: true })
    }
  }
  return out
}

/**
 * Ops backfill: every (user, session) that has a fill, optionally narrowed to one user and/or sessions from a date.
 * Returns { pairs, upserted, removed, failed }.
 */
export async function backfillTradeMetrics(prisma, { userId = null, fromSession = null, now = new Date(), log = console } = {}) {
  const where = {}
  if (userId) where.userId = userId
  if (fromSession) where.session = { gte: fromSession }
  const rows = await prisma.tradeFill.findMany({ where, select: { userId: true, session: true }, distinct: ['userId', 'session'] })
  const byUser = new Map()
  for (const r of rows) byUser.set(r.userId, (byUser.get(r.userId) ?? new Set()).add(r.session))
  const totals = { pairs: 0, upserted: 0, removed: 0, failed: 0 }
  for (const [uid, sessions] of byUser) {
    for (const r of await rollupSessions(prisma, { userId: uid, sessions: [...sessions].sort(), now, log })) {
      totals.pairs += 1
      if (r.error) totals.failed += 1
      else { totals.upserted += r.upserted; totals.removed += r.removed }
    }
  }
  return totals
}

/**
 * The read side: pre-aggregated stats over a set of facts (Review, future public profiles). Pure.
 * Averages skip trades without the input (no plan → no slippage; no stop → no R).
 */
export function summarizeTradeMetrics(facts) {
  const avg = (xs) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null)
  const closed = facts.filter((f) => f.closed)
  const rs = closed.map((f) => num(f.realizedR)).filter((x) => x != null)
  const slips = facts.map((f) => num(f.entrySlippageBps)).filter((x) => x != null)
  const slipCents = facts.map((f) => f.entrySlippageCents).filter((x) => x != null)
  const adherenceVsOutcome = {}
  for (const f of closed) {
    const row = (adherenceVsOutcome[f.adherence] ??= { win: 0, loss: 0, scratch: 0, pnlCents: 0, rSum: 0, rCount: 0 })
    row[f.outcome] += 1
    row.pnlCents += Math.round(num(f.pnl) * 100)
    if (f.realizedR != null) { row.rSum += num(f.realizedR); row.rCount += 1 }
  }
  for (const row of Object.values(adherenceVsOutcome)) {
    row.avgR = row.rCount ? round(row.rSum / row.rCount, 2) : null
    delete row.rSum; delete row.rCount
  }
  return {
    trades: facts.length,
    closed: closed.length,
    wins: closed.filter((f) => f.outcome === 'win').length,
    losses: closed.filter((f) => f.outcome === 'loss').length,
    pnlCents: closed.reduce((a, f) => a + Math.round(num(f.pnl) * 100), 0),
    avgR: round(avg(rs), 2),
    totalR: round(rs.reduce((a, x) => a + x, 0), 2),
    avgEntrySlippageBps: round(avg(slips), 2),
    totalEntrySlippageCents: slipCents.reduce((a, x) => a + x, 0),
    avgHoldMinutes: round(avg(closed.map((f) => f.holdingMinutes)), 1),
    adherenceVsOutcome,
  }
}

/** Reads one user's v2 facts (optionally a session range and fill sources) and summarizes them. */
export async function readTradeMetricSummary(prisma, { userId, from = null, to = null, sources = null }) {
  const where = { userId, eventType: V2_EVENT_TYPE }
  if (from || to) where.date = { ...(from ? { gte: sessionDay(from) } : {}), ...(to ? { lte: sessionDay(to) } : {}) }
  if (sources?.length) where.fillSource = { in: sources }
  const facts = await prisma.tradeMetricFact.findMany({ where })
  return summarizeTradeMetrics(facts)
}
