// Unified read models for Portfolio, Trade History, and Trade Detail (MR 3 + integration audit).
// Strictly user-scoped, pure over injected prisma, zero schema changes.
//
// Core invariants:
// - Reminders (0 tracked buy fills) never appear in Portfolio or Trade History or affect P&L.
// - Live and paper results are never silently aggregated into combined balances or performance totals.
// - Broker positions take precedence over matching open desk events scoped by brokerConnectionId
//   so multiple brokerage accounts holding the same symbol stay distinct and never double-count.
// - Only actual broker execution fills (source === 'broker') confirm a trade; orders never do.
// - Trade History summary metrics are always computed over the complete filtered dataset, never one page.
// - Lifecycle, verification, and environment remain strictly independent axes.
import { DeskError } from './deskError.js'
import { isSyncConnection, syncEligibility } from './brokers/registry.js'
import { positionOf, trackedFills } from './position.js'
import {
  ENVIRONMENT,
  LIFECYCLE,
  VERIFICATION,
  classifyTrade,
  normalizeBrokerEnvironment,
} from './tradeClassification.js'

export class PortfolioError extends DeskError {
  constructor(message, code, statusCode = 400) {
    super(message, code, statusCode)
    this.name = 'PortfolioError'
  }
}

export const STALE_SYNC_MS = 15 * 60_000

const VALID_ENVIRONMENTS = new Set(['all', ENVIRONMENT.LIVE, ENVIRONMENT.PAPER, ENVIRONMENT.UNSPECIFIED])
const VALID_VERIFICATIONS = new Set(['all', VERIFICATION.CONFIRMED, VERIFICATION.PARTIALLY_CONFIRMED, VERIFICATION.SELF_LOGGED])
const ENV_ORDER = [ENVIRONMENT.LIVE, ENVIRONMENT.PAPER, ENVIRONMENT.UNSPECIFIED]
const SESSION_RE = /^\d{4}-\d{2}-\d{2}$/

const num = (v) => (v == null || v === '' ? null : Number(v))
const r2 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100)
const r4 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10_000) / 10_000)
const minutesBetween = (a, b) => Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000))

function isActiveSyncConnection(c) {
  return isSyncConnection(c) && !c.revokedAt && !c.disconnectedAt
}

function normalizeFilterEnv(raw) {
  if (raw == null || raw === '') return 'all'
  const v = String(raw).trim().toLowerCase()
  if (!VALID_ENVIRONMENTS.has(v)) {
    throw new PortfolioError('environment must be all, live, paper, or unspecified', 'BAD_ENVIRONMENT', 400)
  }
  return v
}

function normalizeFilterVerification(raw) {
  if (raw == null || raw === '') return 'all'
  const v = String(raw).trim().toLowerCase()
  if (!VALID_VERIFICATIONS.has(v)) {
    throw new PortfolioError('verification must be all, confirmed, partially_confirmed, or self_logged', 'BAD_VERIFICATION', 400)
  }
  return v
}

function normalizeDateFilter(raw, name) {
  if (raw == null || raw === '') return null
  const v = String(raw).trim()
  if (!SESSION_RE.test(v)) {
    throw new PortfolioError(`${name} must be YYYY-MM-DD`, 'BAD_DATE', 400)
  }
  return v
}

function accountFromConnection(conn, now = new Date(), env = process.env) {
  const snap = conn.accountSnapshot && typeof conn.accountSnapshot === 'object' ? conn.accountSnapshot : null
  const environment = normalizeBrokerEnvironment(conn.environment)
  const eligibility = syncEligibility(conn, { now, env })
  const reconnectRequired = eligibility.reason === 'reconnect_required'
  const lastSyncedMs = conn.lastSyncedAt ? new Date(conn.lastSyncedAt).getTime() : null
  let syncHealth = 'ok'
  if (conn.syncStatus === 'error' || reconnectRequired) syncHealth = 'error'
  else if (!lastSyncedMs || !Number.isFinite(lastSyncedMs)) syncHealth = 'never_synced'
  else if (now.getTime() - lastSyncedMs > STALE_SYNC_MS || conn.syncStatus === 'idle') syncHealth = 'stale'

  return {
    connectionId: conn.id,
    provider: conn.provider ?? 'alpaca',
    environment,
    rawEnvironment: conn.environment ?? null,
    accountLabel: snap?.accountLabel ?? snap?.accountNumberMasked ?? null,
    syncStatus: conn.syncStatus ?? 'idle',
    syncHealth,
    reconnectRequired,
    lastSyncedAt: conn.lastSyncedAt ?? null,
    lastError: conn.lastError ?? null,
    equity: snap?.equity != null ? Number(snap.equity) : null,
    cash: snap?.cash != null ? Number(snap.cash) : null,
    buyingPower: snap?.buyingPower != null ? Number(snap.buyingPower) : null,
    currency: snap?.currency ?? 'USD',
  }
}

/**
 * Combines account snapshots strictly within a single environment (live OR paper).
 * Never aggregates live + paper or mixed currencies.
 */
function aggregateSameEnvAccounts(list) {
  if (!list.length) return null
  if (list.length === 1) return { ...list[0], connectionCount: 1 }
  const first = list[0]
  const currencies = new Set(list.map((a) => a.currency ?? 'USD'))
  const sameCurrency = currencies.size === 1
  const sumOrNull = (key) => {
    if (!sameCurrency) return null
    const vals = list.map((a) => a[key]).filter((v) => v != null && Number.isFinite(v))
    return vals.length > 0 ? vals.reduce((acc, v) => acc + v, 0) : null
  }
  const healthRank = { error: 0, never_synced: 1, stale: 2, ok: 3 }
  const worst = [...list].sort((a, b) => (healthRank[a.syncHealth] ?? 9) - (healthRank[b.syncHealth] ?? 9))[0]
  const syncedTimes = list.map((a) => (a.lastSyncedAt ? new Date(a.lastSyncedAt).getTime() : 0)).filter(Boolean)
  const oldestSynced = syncedTimes.length === list.length ? new Date(Math.min(...syncedTimes)).toISOString() : null
  return {
    connectionId: first.connectionId,
    provider: first.provider,
    environment: first.environment,
    rawEnvironment: first.rawEnvironment,
    accountLabel: `${list.length} connected accounts`,
    syncStatus: worst.syncStatus,
    syncHealth: worst.syncHealth,
    reconnectRequired: list.some((a) => a.reconnectRequired),
    lastSyncedAt: oldestSynced ?? first.lastSyncedAt,
    lastError: worst.lastError,
    equity: sumOrNull('equity'),
    cash: sumOrNull('cash'),
    buyingPower: sumOrNull('buyingPower'),
    currency: sameCurrency ? [...currencies][0] : null,
    connectionCount: list.length,
  }
}

function summarizePositions(rows) {
  let pricedPositions = 0
  let openPnlCents = 0
  let marketValueCents = 0
  for (const r of rows) {
    if (r.unrealizedPnlCents != null) {
      pricedPositions += 1
      openPnlCents += r.unrealizedPnlCents
    }
    if (r.marketValueCents != null) {
      marketValueCents += r.marketValueCents
    }
  }
  return {
    openPositions: rows.length,
    pricedPositions,
    openPnlCents: pricedPositions > 0 ? openPnlCents : null,
    marketValueCents: pricedPositions > 0 ? marketValueCents : null,
  }
}

function summarizeClosedTrades(rows) {
  const wins = rows.filter((t) => t.outcome === 'win').length
  const losses = rows.filter((t) => t.outcome === 'loss').length
  const scratches = rows.filter((t) => t.outcome === 'scratch').length
  const rs = rows.map((t) => t.r).filter((v) => v != null && Number.isFinite(v))
  const pnlCents = rows.reduce((sum, t) => sum + (t.pnlCents ?? 0), 0)
  return {
    closedTrades: rows.length,
    wins,
    losses,
    scratches,
    realizedPnlCents: rows.length > 0 ? pnlCents : 0,
    winRatePct: rows.length > 0 ? Math.round((wins / rows.length) * 1000) / 10 : null,
    avgR: rs.length > 0 ? r2(rs.reduce((a, b) => a + b, 0) / rs.length) : null,
    totalR: rs.length > 0 ? r2(rs.reduce((a, b) => a + b, 0)) : null,
    // Discipline vs outcome (restores the weekly review's scorecard): trades checked in as "followed the plan"
    // against every other check-in, with the profit or loss of each group. Unrated trades count in neither.
    adherence: adherenceOf(rows),
  }
}

function adherenceOf(rows) {
  const rated = rows.filter((t) => t.checkIn)
  const followed = rated.filter((t) => t.checkIn === 'followed')
  const broke = rated.filter((t) => t.checkIn !== 'followed')
  const sum = (xs) => xs.reduce((a, t) => a + (t.pnlCents ?? 0), 0)
  return {
    rated: rated.length,
    followed: followed.length,
    followedPnlCents: followed.length ? sum(followed) : null,
    brokePnlCents: broke.length ? sum(broke) : null,
  }
}

function groupFillsByEvent(fills) {
  const map = new Map()
  for (const f of fills) {
    if (f.supersededById != null) continue
    const list = map.get(f.eventId) ?? []
    list.push(f)
    map.set(f.eventId, list)
  }
  return map
}

function sortOrderEnv(envs) {
  const set = new Set(envs)
  return ENV_ORDER.filter((e) => set.has(e))
}

function buildVersionLevels(version) {
  const entry = num(version?.entryPrice)
  const stop = num(version?.stopPrice)
  const goal = num(version?.goalPrice)
  const riskStop = version?.sizingInputs?.riskStop != null ? Number(version.sizingInputs.riskStop) : stop
  return { entry, stop, goal, riskStop }
}

function syntheticEventFromFills(eventId, fills) {
  const first = fills[0] ?? null
  return {
    id: eventId,
    session: first?.session ?? null,
    symbol: first?.symbol ? String(first.symbol).toUpperCase() : 'UNKNOWN',
    kind: 'trade',
    state: positionOf(fills)?.closed ? 'done' : 'in_trade',
    origin: 'unplanned_broker',
    title: null,
    thesis: null,
    checkIn: null,
    checkInNote: null,
    predictionId: null,
    current: null,
    versions: [],
  }
}

/**
 * Current holdings & open positions, strictly separated by environment and deduplicated
 * against linked/matching broker positions scoped by brokerConnectionId.
 */
export async function loadPortfolio(prisma, {
  userId,
  environment = null,
  verification = null,
  now = new Date(),
  env = process.env,
}) {
  const envFilter = normalizeFilterEnv(environment)
  const verifyFilter = normalizeFilterVerification(verification)

  const [connections, events, allFills, brokerPositions] = await Promise.all([
    prisma.brokerConnection?.findMany ? prisma.brokerConnection.findMany({ where: { userId } }) : [],
    prisma.calendarEvent.findMany({
      where: { userId, kind: 'trade', state: { notIn: ['cancelled', 'archived'] } },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    }),
    prisma.tradeFill?.findMany ? prisma.tradeFill.findMany({ where: { userId, supersededById: null } }) : [],
    prisma.brokerPosition?.findMany ? prisma.brokerPosition.findMany({ where: { userId } }) : [],
  ])

  const connById = new Map(connections.map((c) => [c.id, c]))
  const activeConnections = [...connections]
    .filter(isActiveSyncConnection)
    .sort((a, b) => new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime())
  const activeConnIds = new Set(activeConnections.map((c) => c.id))
  const accounts = activeConnections.map((c) => accountFromConnection(c, now, env))

  const liveAccounts = accounts.filter((a) => a.environment === ENVIRONMENT.LIVE)
  const paperAccounts = accounts.filter((a) => a.environment === ENVIRONMENT.PAPER)
  const accountsByEnvironment = {
    live: aggregateSameEnvAccounts(liveAccounts),
    paper: aggregateSameEnvAccounts(paperAccounts),
  }

  const activeBrokerPositions = brokerPositions.filter(
    (bp) => activeConnIds.has(bp.brokerConnectionId) && Number(bp.qty) !== 0,
  )
  const fillsByEvent = groupFillsByEvent(allFills)
  const eventById = new Map(events.map((e) => [e.id, e]))

  // Identify open tracked desk events (reminders and closed trades excluded).
  const openItems = []
  for (const e of events) {
    const eventFills = fillsByEvent.get(e.id) ?? []
    const cls = classifyTrade(e, eventFills, { connById })
    if (cls.lifecycle !== LIFECYCLE.OPEN) continue
    const v = e.versions?.[0] ?? null
    const levels = buildVersionLevels(v)
    const pos = positionOf(eventFills, levels.entry, levels.riskStop)
    if (!pos || !(pos.openQty > 0)) continue
    openItems.push({ event: e, version: v, levels, fills: eventFills, tracked: trackedFills(eventFills), pos, cls, hasCalendarEvent: e.origin !== 'unplanned_broker' })
  }

  // Also include broker-imported open fills that have no CalendarEvent row at all.
  for (const [eventId, eventFills] of fillsByEvent) {
    if (eventById.has(eventId)) continue
    const synth = syntheticEventFromFills(eventId, eventFills)
    const cls = classifyTrade(synth, eventFills, { connById })
    if (cls.lifecycle !== LIFECYCLE.OPEN) continue
    const pos = positionOf(eventFills)
    if (!pos || !(pos.openQty > 0)) continue
    openItems.push({ event: synth, version: null, levels: { entry: null, stop: null, goal: null, riskStop: null }, fills: eventFills, tracked: trackedFills(eventFills), pos, cls, hasCalendarEvent: false })
  }

  // Load latest observed prices for every symbol present in positions.
  const symbols = [...new Set([
    ...activeBrokerPositions.map((bp) => String(bp.symbol).toUpperCase()),
    ...openItems.map((x) => String(x.event.symbol ?? '').toUpperCase()).filter(Boolean),
  ])]
  const feedRows = symbols.length && prisma.marketFeedState?.findMany
    ? await prisma.marketFeedState.findMany({ where: { symbol: { in: symbols } } })
    : []
  const priceBySymbol = new Map(
    feedRows
      .filter((r) => r.lastPrice != null && Number.isFinite(Number(r.lastPrice)))
      .map((r) => [String(r.symbol).toUpperCase(), Number(r.lastPrice)]),
  )

  const consumedEventIds = new Set()
  const brokerSymbolsByConn = new Map()
  const allPositions = []

  // 1. Broker-reported open positions take precedence and consume matching desk events
  // scoped strictly by brokerConnectionId (so two accounts holding the same symbol stay distinct).
  for (const bp of activeBrokerPositions) {
    const symbol = String(bp.symbol).toUpperCase()
    const conn = connById.get(bp.brokerConnectionId)
    const bpSnap = conn?.accountSnapshot && typeof conn.accountSnapshot === 'object' ? conn.accountSnapshot : null
    const bpEnv = normalizeBrokerEnvironment(conn?.environment)
    const qty = Number(bp.qty)
    const absQty = Math.abs(qty)

    const symSet = brokerSymbolsByConn.get(bp.brokerConnectionId) ?? new Set()
    symSet.add(symbol)
    brokerSymbolsByConn.set(bp.brokerConnectionId, symSet)

    const matchingOpen = openItems.filter((item) => {
      if (bp.eventId && item.event.id === bp.eventId) return true
      if (String(item.event.symbol ?? '').toUpperCase() !== symbol) return false
      if (item.tracked.some((f) => f.brokerConnectionId === bp.brokerConnectionId)) return true
      // Legacy fallback only when broker fills have no brokerConnectionId set.
      if (
        item.cls.verification !== VERIFICATION.SELF_LOGGED
        && item.tracked.every((f) => !f.brokerConnectionId)
        && item.cls.environment === bpEnv
      ) return true
      return false
    })
    for (const m of matchingOpen) consumedEventIds.add(m.event.id)

    const linkedEvent = bp.eventId ? eventById.get(bp.eventId) ?? null : null
    const linked = linkedEvent
      ? (matchingOpen.find((m) => m.event.id === bp.eventId) ?? { event: linkedEvent, levels: buildVersionLevels(linkedEvent.versions?.[0]), hasCalendarEvent: linkedEvent.origin !== 'unplanned_broker' })
      : (matchingOpen.find((m) => m.hasCalendarEvent) ?? matchingOpen[0] ?? null)

    const avgEntryPrice = bp.avgEntryPrice != null
      ? Number(bp.avgEntryPrice)
      : (linked?.pos?.buy ?? null)
    const currentPrice = priceBySymbol.get(symbol) ?? null
    const unrealizedPnlCents = avgEntryPrice != null && currentPrice != null
      ? Math.round((currentPrice - avgEntryPrice) * qty * 100)
      : null
    const marketValueCents = currentPrice != null
      ? Math.round(currentPrice * absQty * 100)
      : null

    const resolvedEventId = linked?.event && eventById.has(linked.event.id)
      ? linked.event.id
      : (bp.eventId && eventById.has(bp.eventId) ? bp.eventId : null)

    allPositions.push({
      id: `bp:${bp.id}`,
      sourceKind: 'broker_position',
      brokerConnectionId: bp.brokerConnectionId,
      provider: conn?.provider ?? 'alpaca',
      accountLabel: bpSnap?.accountLabel ?? bpSnap?.accountNumberMasked ?? null,
      symbol,
      qty: absQty,
      side: qty < 0 ? 'short' : 'long',
      avgEntryPrice: r4(avgEntryPrice),
      currentPrice: r4(currentPrice),
      unrealizedPnlCents,
      marketValueCents,
      lifecycle: LIFECYCLE.OPEN,
      verification: VERIFICATION.CONFIRMED,
      environment: bpEnv,
      eventId: resolvedEventId,
      hasCalendarEvent: Boolean(resolvedEventId && (eventById.get(resolvedEventId)?.origin !== 'unplanned_broker')),
      session: linked?.event?.session ?? null,
      protection: bp.protection ?? null,
      stopPrice: bp.stopPrice != null ? Number(bp.stopPrice) : (linked?.levels?.stop ?? null),
      goalPrice: linked?.levels?.goal ?? null,
    })
  }

  // 2. Remaining unconsumed open items (self-logged, partial, disconnected/unsynced, or orphan).
  for (const item of openItems) {
    if (consumedEventIds.has(item.event.id)) continue
    const symbol = String(item.event.symbol ?? '').toUpperCase()

    // Stale-broker guard: ONLY when a confirmed trade's active broker connection synced cleanly
    // (syncStatus === 'ok' and not reconnectRequired) AFTER the trade's latest fill and now reports
    // NO open position for this symbol does the broker's flat snapshot suppress the desk block.
    if (item.cls.verification === VERIFICATION.CONFIRMED) {
      const connIds = [...new Set(item.tracked.map((f) => f.brokerConnectionId).filter(Boolean))]
      const latestFillMs = Math.max(0, ...item.tracked.map((f) => new Date(f.filledAt).getTime()))
      const supersededByFlatBroker = connIds.some((cid) => {
        const conn = connById.get(cid)
        if (!conn || !isActiveSyncConnection(conn) || conn.syncStatus !== 'ok' || !conn.lastSyncedAt) return false
        if (syncEligibility(conn, { now, env }).reason === 'reconnect_required') return false
        const syncedMs = new Date(conn.lastSyncedAt).getTime()
        const held = brokerSymbolsByConn.get(cid)
        return syncedMs > latestFillMs && !(held?.has(symbol))
      })
      if (supersededByFlatBroker) continue
    }

    const avgEntryPrice = item.pos.buy
    const currentPrice = priceBySymbol.get(symbol) ?? null
    const unrealizedPnlCents = currentPrice != null
      ? Math.round((currentPrice - avgEntryPrice) * item.pos.openQty * 100)
      : null
    const marketValueCents = currentPrice != null
      ? Math.round(currentPrice * item.pos.openQty * 100)
      : null
    const firstConnId = item.tracked.find((f) => f.brokerConnectionId)?.brokerConnectionId ?? null
    const conn = firstConnId ? connById.get(firstConnId) : null

    allPositions.push({
      id: eventById.has(item.event.id) ? `event:${item.event.id}` : `orphan:${item.event.id}`,
      sourceKind: eventById.has(item.event.id) ? 'desk_event' : 'orphan_fill',
      brokerConnectionId: firstConnId,
      provider: conn?.provider ?? null,
      accountLabel: conn?.accountSnapshot?.accountLabel ?? conn?.accountSnapshot?.accountNumberMasked ?? null,
      symbol,
      qty: item.pos.openQty,
      side: 'long',
      avgEntryPrice: r4(avgEntryPrice),
      currentPrice: r4(currentPrice),
      unrealizedPnlCents,
      marketValueCents,
      lifecycle: LIFECYCLE.OPEN,
      verification: item.cls.verification,
      environment: item.cls.environment,
      eventId: eventById.has(item.event.id) ? item.event.id : null,
      hasCalendarEvent: item.hasCalendarEvent,
      session: item.event.session,
      protection: null,
      stopPrice: item.levels.stop,
      goalPrice: item.levels.goal,
    })
  }

  const verifyRank = { [VERIFICATION.CONFIRMED]: 0, [VERIFICATION.PARTIALLY_CONFIRMED]: 1, [VERIFICATION.SELF_LOGGED]: 2 }
  allPositions.sort((a, b) => (
    (verifyRank[a.verification] ?? 9) - (verifyRank[b.verification] ?? 9)
    || a.symbol.localeCompare(b.symbol)
    || String(a.provider ?? '').localeCompare(String(b.provider ?? ''))
    || String(a.brokerConnectionId ?? '').localeCompare(String(b.brokerConnectionId ?? ''))
  ))

  const availableEnvironments = sortOrderEnv([
    ...(accountsByEnvironment.live ? [ENVIRONMENT.LIVE] : []),
    ...(accountsByEnvironment.paper ? [ENVIRONMENT.PAPER] : []),
    ...allPositions.map((p) => p.environment),
  ])

  const envScopedPositions = envFilter === 'all'
    ? allPositions
    : allPositions.filter((p) => p.environment === envFilter)

  const countsByVerification = {
    all: envScopedPositions.length,
    confirmed: envScopedPositions.filter((p) => p.verification === VERIFICATION.CONFIRMED).length,
    partially_confirmed: envScopedPositions.filter((p) => p.verification === VERIFICATION.PARTIALLY_CONFIRMED).length,
    self_logged: envScopedPositions.filter((p) => p.verification === VERIFICATION.SELF_LOGGED).length,
  }

  const positions = verifyFilter === 'all'
    ? envScopedPositions
    : envScopedPositions.filter((p) => p.verification === verifyFilter)

  const summaryByEnvironment = {
    live: summarizePositions(positions.filter((p) => p.environment === ENVIRONMENT.LIVE)),
    paper: summarizePositions(positions.filter((p) => p.environment === ENVIRONMENT.PAPER)),
    unspecified: summarizePositions(positions.filter((p) => p.environment === ENVIRONMENT.UNSPECIFIED)),
  }

  const hasLive = positions.some((p) => p.environment === ENVIRONMENT.LIVE)
  const hasPaper = positions.some((p) => p.environment === ENVIRONMENT.PAPER)
  const mixedLiveAndPaper = hasLive && hasPaper
  const baseSummary = summarizePositions(positions)
  const summary = {
    ...baseSummary,
    mixedLiveAndPaper,
    ...(mixedLiveAndPaper ? { openPnlCents: null, marketValueCents: null } : {}),
  }

  const brokerConnected = activeConnections.length > 0
  let account = null
  if (brokerConnected) {
    if (envFilter === ENVIRONMENT.LIVE) account = accountsByEnvironment.live
    else if (envFilter === ENVIRONMENT.PAPER) account = accountsByEnvironment.paper
    else if (envFilter === ENVIRONMENT.UNSPECIFIED) account = null
    else if (accountsByEnvironment.live && accountsByEnvironment.paper) account = null
    else account = accountsByEnvironment.live ?? accountsByEnvironment.paper ?? null
  }

  return {
    now: now.toISOString(),
    brokerConnected,
    environment: envFilter,
    verification: verifyFilter,
    availableEnvironments,
    countsByVerification,
    account,
    accounts,
    accountsByEnvironment,
    summary,
    summaryByEnvironment,
    positions,
  }
}

/**
 * Chronological record of completed (closed) trades only, independent of the scheduling calendar.
 * Summary metrics always reflect the COMPLETE filtered dataset independently of pagination.
 */
export async function loadTradeHistory(prisma, {
  userId,
  verification = 'all',
  environment = 'all',
  symbol = null,
  from = null,
  to = null,
  page = 1,
  pageSize = 25,
}) {
  const verifyFilter = normalizeFilterVerification(verification)
  const envFilter = normalizeFilterEnv(environment)
  const fromDate = normalizeDateFilter(from, 'from')
  const toDate = normalizeDateFilter(to, 'to')
  const symFilter = symbol ? String(symbol).trim().toUpperCase() : null
  const pageNum = Math.max(1, Math.floor(Number(page) || 1))
  const sizeNum = Math.min(100, Math.max(1, Math.floor(Number(pageSize) || 25)))

  const [connections, events, allFills] = await Promise.all([
    prisma.brokerConnection?.findMany ? prisma.brokerConnection.findMany({ where: { userId }, select: { id: true, environment: true } }) : [],
    prisma.calendarEvent.findMany({
      where: { userId, kind: 'trade', state: { notIn: ['cancelled', 'archived'] } },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    }),
    prisma.tradeFill?.findMany ? prisma.tradeFill.findMany({ where: { userId, supersededById: null } }) : [],
  ])

  const connById = new Map(connections.map((c) => [c.id, c]))
  const fillsByEvent = groupFillsByEvent(allFills)
  const eventById = new Map(events.map((e) => [e.id, e]))

  const candidates = events.map((e) => ({ e, v: e.versions?.[0] ?? null, fills: fillsByEvent.get(e.id) ?? [], hasCalendarEvent: e.origin !== 'unplanned_broker' }))
  // Also surface broker-imported closed trades that have no CalendarEvent row at all.
  for (const [eventId, eventFills] of fillsByEvent) {
    if (eventById.has(eventId)) continue
    candidates.push({ e: syntheticEventFromFills(eventId, eventFills), v: null, fills: eventFills, hasCalendarEvent: false })
  }

  const closedTrades = []
  for (const { e, v, fills: eventFills, hasCalendarEvent } of candidates) {
    const cls = classifyTrade(e, eventFills, { connById })
    if (cls.lifecycle !== LIFECYCLE.CLOSED) continue
    const levels = buildVersionLevels(v)
    const tracked = trackedFills(eventFills)
    const pos = positionOf(tracked, levels.entry, levels.riskStop)
    if (!pos?.closed) continue
    const brokerFillsCount = tracked.filter((f) => f.source === 'broker').length
    const manualFillsCount = tracked.filter((f) => (f.source ?? 'manual') === 'manual').length
    const outcome = pos.pnlCents > 0 ? 'win' : pos.pnlCents < 0 ? 'loss' : 'scratch'
    closedTrades.push({
      id: e.id,
      session: e.session,
      symbol: e.symbol,
      title: e.title ?? null,
      origin: e.origin ?? 'planned',
      hasCalendarEvent,
      lifecycle: LIFECYCLE.CLOSED,
      verification: cls.verification,
      environment: cls.environment,
      qty: pos.qty,
      avgEntryPrice: r4(pos.buy),
      avgExitPrice: r4(pos.sell),
      boughtAt: pos.boughtAt,
      soldAt: pos.soldAt,
      holdingMinutes: pos.boughtAt && pos.soldAt ? minutesBetween(pos.boughtAt, pos.soldAt) : 0,
      pnlCents: pos.pnlCents,
      r: pos.r != null ? r2(pos.r) : null,
      outcome,
      checkIn: e.checkIn ?? null,
      checkInNote: e.checkInNote ?? null,
      planned: { entry: levels.entry, stop: levels.stop, goal: levels.goal },
      predictionId: e.predictionId ?? null,
      fillsCount: tracked.length,
      brokerFillsCount,
      manualFillsCount,
    })
  }

  closedTrades.sort((a, b) => (
    Date.parse(b.soldAt) - Date.parse(a.soldAt)
    || String(b.session ?? '').localeCompare(String(a.session ?? ''))
    || b.id.localeCompare(a.id)
  ))

  const availableEnvironments = sortOrderEnv(closedTrades.map((t) => t.environment))
  const symbols = [...new Set(closedTrades.map((t) => t.symbol).filter(Boolean))].sort()

  const preVerify = closedTrades.filter((t) => {
    if (symFilter && t.symbol !== symFilter) return false
    if (fromDate && (t.session ?? '') < fromDate) return false
    if (toDate && (t.session ?? '') > toDate) return false
    if (envFilter !== 'all' && t.environment !== envFilter) return false
    return true
  })

  const countsByVerification = {
    all: preVerify.length,
    confirmed: preVerify.filter((t) => t.verification === VERIFICATION.CONFIRMED).length,
    partially_confirmed: preVerify.filter((t) => t.verification === VERIFICATION.PARTIALLY_CONFIRMED).length,
    self_logged: preVerify.filter((t) => t.verification === VERIFICATION.SELF_LOGGED).length,
  }

  const filtered = verifyFilter === 'all'
    ? preVerify
    : preVerify.filter((t) => t.verification === verifyFilter)

  // Summary metrics are computed on the COMPLETE filtered dataset before pagination.
  const summaryByEnvironment = {
    live: summarizeClosedTrades(filtered.filter((t) => t.environment === ENVIRONMENT.LIVE)),
    paper: summarizeClosedTrades(filtered.filter((t) => t.environment === ENVIRONMENT.PAPER)),
    unspecified: summarizeClosedTrades(filtered.filter((t) => t.environment === ENVIRONMENT.UNSPECIFIED)),
  }

  const hasLive = filtered.some((t) => t.environment === ENVIRONMENT.LIVE)
  const hasPaper = filtered.some((t) => t.environment === ENVIRONMENT.PAPER)
  const mixedLiveAndPaper = hasLive && hasPaper
  const baseSummary = summarizeClosedTrades(filtered)
  const summary = {
    ...baseSummary,
    mixedLiveAndPaper,
    ...(mixedLiveAndPaper ? { realizedPnlCents: null, winRatePct: null, avgR: null, totalR: null, adherence: { ...baseSummary.adherence, followedPnlCents: null, brokePnlCents: null } } : {}),
  }

  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / sizeNum))
  const safePage = Math.min(pageNum, totalPages)
  const offset = (safePage - 1) * sizeNum
  const items = filtered.slice(offset, offset + sizeNum)

  return {
    filters: {
      verification: verifyFilter,
      environment: envFilter,
      symbol: symFilter,
      from: fromDate,
      to: toDate,
    },
    availableEnvironments,
    symbols,
    countsByVerification,
    summary,
    summaryByEnvironment,
    pagination: {
      page: safePage,
      pageSize: sizeNum,
      total,
      totalPages,
    },
    items,
  }
}

/**
 * Full trade detail payload for the Trade screen and Trade history.
 * Supports CalendarEvent-backed trades as well as broker-imported fills with no CalendarEvent.
 */
export async function loadTradeDetail(prisma, { userId, eventId }) {
  const id = String(eventId)
  const e = await prisma.calendarEvent.findUnique({
    where: { id },
    include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
  })
  if (e && e.userId !== userId) {
    throw new PortfolioError('Trade not found', 'NOT_FOUND', 404)
  }

  const [fills, alerts, prediction, brokerPositions, connections] = await Promise.all([
    prisma.tradeFill?.findMany
      ? prisma.tradeFill.findMany({ where: { userId, eventId: id, supersededById: null }, orderBy: { filledAt: 'asc' } })
      : [],
    e && prisma.alertFire?.findMany
      ? prisma.alertFire.findMany({ where: { eventId: id }, orderBy: { firedAt: 'asc' } })
      : [],
    e?.predictionId && prisma.setupPrediction?.findUnique
      ? prisma.setupPrediction.findUnique({ where: { id: e.predictionId } })
      : null,
    e && prisma.brokerPosition?.findMany
      ? prisma.brokerPosition.findMany({ where: { userId, eventId: id } })
      : [],
    prisma.brokerConnection?.findMany
      ? prisma.brokerConnection.findMany({ where: { userId }, select: { id: true, environment: true } })
      : [],
  ])

  if (!e && !fills.length) {
    throw new PortfolioError('Trade not found', 'NOT_FOUND', 404)
  }

  const target = e ?? syntheticEventFromFills(id, fills)
  const hasCalendarEvent = Boolean(e && e.origin !== 'unplanned_broker')
  const connById = new Map(connections.map((c) => [c.id, c]))
  const classification = classifyTrade(target, fills, { connById })
  const { versions, ...rest } = target
  const bp = brokerPositions[0] ?? null
  const event = {
    ...rest,
    current: versions?.[0] ?? null,
    fills: fills.map((f) => ({
      id: f.id,
      side: f.side,
      price: Number(f.price),
      qty: Number(f.qty),
      filledAt: f.filledAt,
      source: f.source ?? 'manual',
      matchStatus: f.matchStatus ?? null,
      brokerConnectionId: f.brokerConnectionId ?? null,
    })),
    alerts: alerts.map((a) => ({
      kind: a.kind,
      price: a.price == null ? null : Number(a.price),
      firedAt: a.firedAt,
      feed: a.feed ?? null,
    })),
    shortUntracked: fills.some((f) => f.matchStatus === 'short_untracked'),
    brokerPosition: bp ? {
      id: bp.id,
      symbol: bp.symbol,
      qty: Number(bp.qty),
      short: Number(bp.qty) < 0,
      avgEntryPrice: bp.avgEntryPrice == null ? null : Number(bp.avgEntryPrice),
      eventId: bp.eventId ?? null,
      protection: bp.protection,
      stopPrice: bp.stopPrice == null ? null : Number(bp.stopPrice),
      coveredQty: Number(bp.coveredQty ?? 0),
      mentalStopAt: bp.mentalStopAt ?? null,
    } : null,
    classification,
    hasCalendarEvent,
  }
  return {
    event,
    prediction: prediction ?? null,
    classification,
    session: target.session,
    hasCalendarEvent,
  }
}
