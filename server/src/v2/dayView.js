// Read models for the v2 calendar: one trading day, one month. Pure over an injected prisma client.
// Nothing here invents data: absent rows are reported as absent (empty lists, nulls, explicit flags).
import { simulationSession, simulationSessionDateAt, isSimulationTradingDay } from '../execution/simulation/calendar.js'
import { classifyFeed, overallFeedState, UNIVERSE } from './feedState.js'
import { RISK_DEFAULTS, effectiveRiskProfile, computeRiskBudget, closeOutTimer } from './risk.js'
import { resolveOrb } from './orbLevels.js'
import { previousSession } from './chart.js'
import { universeEarnings } from './marketContext.js'
import { tradesFromFills } from './fills.js'
import { positionOf } from './position.js'
import { stateAfterFills } from './blockState.js'
import { LIFECYCLE, classifyTrade } from './tradeClassification.js'
import { macroFor } from './macro.js'
import { practiceByEvent, practiceView, practiceEnabled } from './practice.js'
import { facetsOf } from './scheduleItem.js'
import { loadRiskProfile, loadWatchlist } from './settings.js'
import { capabilities } from './symbols.js'
import { processMonth } from './processMonth.js'
import { draftAge, ARCHIVE_DEFAULT } from './drafts.js'
import { GUARD, guardBanner } from './brokers/guard.js'
import { isSchwabEnabledForUser, SCHWAB_TERMINAL_REFRESH_ERRORS } from './brokers/schwabOAuth.js'
import { LEGACY_SYNC_STATUS, PENDING_ACCOUNT_SYNC_STATUS } from './brokers/adapter.js'
import { paperIsolationFromConnections } from './brokers/registry.js'
import { isPaperIsolatedFill } from './ledger.js'
import { executionMode } from './execution/ExecutionAdapter.js'
import { paperOrderView } from './execution/paper.js'
import { stripLiveIexFromDay } from './sharedIex.js'
import { groupBy, indexBy } from './group.js'

export { RISK_DEFAULTS }

const SESSION_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/

export function todaySession(now = new Date()) { return simulationSessionDateAt(now) }

export function parseSession(value, now = new Date()) {
  if (value == null || value === '') return todaySession(now)
  if (!SESSION_RE.test(value)) throw Object.assign(new Error('session must be YYYY-MM-DD'), { statusCode: 400 })
  const y = Number(value.slice(0, 4))
  if (y < 2020 || y > 2028) throw Object.assign(new Error('session is outside the 2020–2028 calendar'), { statusCode: 400 })
  return value
}

/** Risk budget left for a session, from the effective profile and that session's state (or none yet). */
export function riskBudget(profile, day) {
  const p = effectiveRiskProfile(profile)
  const realized = day?.realizedPnlCents ?? 0
  const tradesTaken = day?.tradesTaken ?? 0
  return {
    riskPerTradeCents: p.riskPerTradeCents, dailyLossLimitCents: p.dailyLossLimitCents, maxTradesPerDay: p.maxTradesPerDay,
    maxConsecutiveLosses: p.maxConsecutiveLosses, autoFlattenAtCt: p.autoFlattenAtCt,
    cooldownMinutes: p.cooldownMinutes, closeOutMinutesBeforeClose: p.closeOutMinutesBeforeClose,
    pendingEffectiveSession: p.pendingEffectiveSession ?? null,
    realizedPnlCents: realized, lossBudgetLeftCents: computeRiskBudget({ profile: p, day }).remainingLossBudgetCents,
    tradesTaken, tradesLeft: Math.max(0, p.maxTradesPerDay - tradesTaken),
    consecutiveLosses: day?.consecutiveLosses ?? 0, locked: Boolean(day?.lockedAt), lockReason: day?.lockReason ?? null,
    cooldownUntil: day?.cooldownUntil ?? null,
    usingDefaults: p.usingDefaults,
  }
}

const UNIVERSE_SET = new Set(UNIVERSE)

/** Resolves each due Morning Breakout idea's levels from live bars, in parallel; sets p.resolved in place. */
async function resolveOrbLevels(prisma, { predictions, session, openAt, now }) {
  const due = predictions.filter((p) => p.setupId === 'orb' && p.rules?.entry == null && now >= new Date(p.windowStartAt))
  await Promise.all(due.map(async (p) => {
    const lv = await resolveOrb(prisma, { symbol: p.symbol, session, openAt, now })
    if (lv.entry != null) p.resolved = lv
  }))
}

export async function loadDay(prisma, { userId, session, now = new Date(), loadEarnings = universeEarnings, sharedIex = true }) {
  const cal = simulationSession(session)
  const t = now.getTime()
  const marketOpen = Boolean(cal && t >= Date.parse(cal.openAt) && t < Date.parse(cal.closeAt))
  const watchlist = await loadWatchlist(prisma, userId)
  const nonUniverse = watchlist.filter((s) => !UNIVERSE_SET.has(s))
  // Everything that needs only the user, session and watchlist goes in one round trip.
  const [feedRows, backfills, predictions, events, profile, day, ritual, prefs, archivedCount, earnings, journal, opens, loggedTrades, connections] = await Promise.all([
    prisma.marketFeedState.findMany({ where: { symbol: { in: watchlist } } }),
    prisma.symbolBackfillStatus.findMany({ where: { symbol: { in: nonUniverse } } }),
    prisma.setupPrediction.findMany({ where: { session }, orderBy: [{ windowStartAt: 'asc' }, { symbol: 'asc' }] }),
    // Personal unscheduled ideas remain visible on today and future sessions (never auto-expired on load).
    prisma.calendarEvent.findMany({
      where: { userId, state: { notIn: ['cancelled', 'archived'] }, OR: [{ session }, ...(session >= todaySession(now) ? [{ state: 'unscheduled' }] : [])] },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: { createdAt: 'asc' } }),
    loadRiskProfile(prisma, userId, now),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
    prisma.sessionRitual?.findUnique ? prisma.sessionRitual.findUnique({ where: { userId_session: { userId, session } } }) : null,
    prisma.userPreference?.findUnique ? prisma.userPreference.findUnique({ where: { userId } }) : null,
    prisma.calendarEvent.count({ where: { userId, state: 'archived' } }),
    loadEarnings({ now }),
    loadJournal(prisma, { userId, now }),
    cal && t >= Date.parse(cal.openAt) ? loadOpens(prisma, { session, openAt: cal.openAt }) : {},
    prisma.tradeFill.count({ where: { userId, side: 'sell', supersededById: null } }), // all-time closed trades: the guide strip's default
    // One read of the user's connections serves both the broker panel (loadBroker) and Paper isolation.
    prisma.brokerConnection?.findMany ? prisma.brokerConnection.findMany({ where: { userId }, select: BROKER_CONNECTION_SELECT }) : null,
  ])
  const eventIds = events.map((e) => e.id)
  const [fired, fills, broker, , practiceRows] = await Promise.all([
    eventIds.length
      ? prisma.alertFire.findMany({ where: { eventId: { in: eventIds }, feed: { not: 'user' } },
        select: { eventId: true, kind: true, price: true, firedAt: true }, orderBy: { firedAt: 'asc' } })
      : [],
    // Manual fills the broker superseded are kept for the record but are no longer this day's fills.
    eventIds.length
      ? prisma.tradeFill.findMany({ where: { eventId: { in: eventIds }, supersededById: null }, orderBy: { filledAt: 'asc' } })
      : [],
    loadBroker(prisma, { userId, now, events, connections }),
    // Morning Breakout ideas: show the 8:35 levels measured from live bars (the published idea stays frozen).
    cal ? resolveOrbLevels(prisma, { predictions, session, openAt: cal.openAt, now }) : null,
    // Practice (MP2): the simulator's records, separate from fills by construction.
    practiceByEvent(prisma, eventIds),
  ])
  const providerByConnId = new Map((connections ?? []).map((c) => [c.id, c.provider]))
  const isolation = paperIsolationFromConnections(connections ?? [])
  const brokerWithIsolation = { ...broker, paperRiskIsolated: Boolean(isolation.hasLiveBroker && broker.alpaca?.connected) }
  const bySymbol = new Map(feedRows.map((r) => [r.symbol, r]))
  // The user's watchlist decides which tickers the desk shows, and in what order (L5); L7 adds any listed stock.
  const byBackfill = new Map(backfills.map((r) => [r.symbol, r]))
  const symbols = watchlist.map((symbol, i) => {
    const row = bySymbol.get(symbol) ?? null
    const { state, ageMs } = classifyFeed(row, t)
    const caps = capabilities(symbol, { row: byBackfill.get(symbol) ?? null, feedRow: row, watchIndex: i })
    return { symbol, state, ageMs, lastPrice: row?.lastPrice != null ? Number(row.lastPrice) : null,
      lastObservedAt: row?.lastObservedAt ?? null, tier: caps.tier, slot: caps.liveFeedSlot, radar: caps.radar,
      pastDays: caps.pastDaysStatus, backfill: caps.backfill, earningsChecked: caps.earningsChecked }
  })
  const alertsByEvent = groupBy(fired, 'eventId')
  const fillsByEvent = groupBy(fills, 'eventId')
  const positionByEvent = indexBy(broker.positions, 'eventId')
  const shape = ({ versions, ...e }) => {
    const own = fillsByEvent.get(e.id) ?? []
    return {
      // Fills are the source of truth for a trade that has them: show the state they imply even if a write that
      // should have stored it failed part-way.
      ...e, state: own.length ? stateAfterFills(e, own) : e.state, current: versions[0] ?? null,
      alerts: (alertsByEvent.get(e.id) ?? []).map((a) => ({ kind: a.kind, price: a.price == null ? null : Number(a.price), firedAt: a.firedAt })),
      fills: own.map((f) => ({
        id: f.id, side: f.side, price: Number(f.price), qty: Number(f.qty), filledAt: f.filledAt,
        source: f.source ?? 'manual', matchStatus: f.matchStatus ?? null,
        brokerProvider: f.source === 'broker' ? (providerByConnId.get(f.brokerConnectionId) ?? broker.provider ?? 'alpaca') : null,
        paperIsolated: isPaperIsolatedFill(f, isolation),
      })),
      // Slice 1: a broker short the long-only desk can't track (counted toward trades; its P&L is invisible to the lock).
      shortUntracked: own.some((f) => f.matchStatus === 'short_untracked'),
      brokerPosition: positionByEvent.get(e.id) ?? null,
    }
  }
  // Type, source, status and environment, side by side (scheduleItem.js), plus the simulator's record if any.
  const withFacets = (row) => {
    const practice = practiceView(practiceRows?.get(row.id) ?? null)
    return { ...row, practice, facets: facetsOf(row, { fills: row.fills, practice }) }
  }
  const shaped = events.filter((e) => e.state !== 'unscheduled').map(shape).map(withFacets)
  const archiveAfter = prefs?.draftArchiveAfterSessions ?? ARCHIVE_DEFAULT
  const risk = riskBudget(profile, day)
  if (ritual?.riskOverrideCents != null && ritual.riskOverrideCents < risk.riskPerTradeCents) {
    risk.profileRiskPerTradeCents = risk.riskPerTradeCents
    risk.riskPerTradeCents = ritual.riskOverrideCents
  }
  const streamed = symbols.filter((s) => s.slot !== 'polling')
  const watched = new Set(watchlist)
  const dayView = {
    session, now: now.toISOString(), today: todaySession(now), previousSession: previousSession(session),
    calendar: cal ? { openAt: cal.openAt, closeAt: cal.closeAt, earlyClose: cal.earlyClose } : null,
    marketOpen,
    // The header badge reads the streamed symbols; polled (radar / overflow) ones carry their own DELAYED label.
    feed: { overall: overallFeedState((streamed.length ? streamed : symbols).map((s) => s.state)), symbols },
    plan: { published: predictions.length > 0, predictions: predictions.filter((p) => watched.has(p.symbol)) },
    watchlist,
    earnings, journal, opens, loggedTrades,
    events: shaped,
    broker: brokerWithIsolation,
    // Oldest day first, so ideas carried over from earlier days lead the tray.
    unscheduled: events.filter((e) => e.state === 'unscheduled').sort((a, b) => a.session.localeCompare(b.session))
      .map((e) => ({ ...shape(e), carried: e.session < session,
        ...(e.predictionId == null ? { age: draftAge(e, { today: session, after: archiveAfter }) } : {}) })),
    archivedCount,
    macro: macroFor(session),
    hours: prefs?.tradingHours ?? 'all', // MP5: which suggestions are offered (suggestions.js inTradingHours)
    practiceEnabled: practiceEnabled(), // the simulator ships off until a live-session check passes
    risk,
    // L9: the budget bar's four buckets, the close-out countdown and the day's ritual state.
    riskBudget: computeRiskBudget({
      profile,
      day,
      events: isolation.hasLiveBroker ? shaped.map((e) => ({ ...e, fills: e.fills.filter((f) => !f.paperIsolated) })) : shaped,
      limitsConfirmed: Boolean(ritual?.limitsConfirmedAt),
    }),
    closeOutTimer: closeOutTimer({ closeAt: cal?.closeAt ?? null, closeOutMinutes: profile.closeOutMinutesBeforeClose,
      events: shaped,
    broker: brokerWithIsolation, now }),
    ritual: ritual ? { morningCompletedAt: ritual.morningCompletedAt, morningSkippedAt: ritual.morningSkippedAt, limitsConfirmedAt: ritual.limitsConfirmedAt,
      sitOutBandsPlaced: ritual.sitOutBandsPlaced, readiness: ritual.readiness, riskOverrideCents: ritual.riskOverrideCents,
      eveningCompletedAt: ritual.eveningCompletedAt, eveningSkippedAt: ritual.eveningSkippedAt ?? null } : null,
  }
  return sharedIex ? dayView : stripLiveIexFromDay(dayView)
}

export async function loadMonth(prisma, { userId, month, now = new Date(), loadEarnings = universeEarnings }) {
  if (!MONTH_RE.test(month ?? '')) throw Object.assign(new Error('month must be YYYY-MM'), { statusCode: 400 })
  const [y, m] = month.split('-').map(Number)
  if (y < 2020 || y > 2028 || m < 1 || m > 12) throw Object.assign(new Error('month is outside the 2020–2028 calendar'), { statusCode: 400 })
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const first = `${month}-01`
  const last = `${month}-${String(days).padStart(2, '0')}`
  const [events, states, predictions] = await Promise.all([
    prisma.calendarEvent.groupBy({ by: ['session', 'kind'], where: { userId, session: { gte: first, lte: last }, state: { notIn: ['unscheduled', 'cancelled', 'archived'] } }, _count: { _all: true } }),
    prisma.riskDayState.findMany({ where: { userId, session: { gte: first, lte: last } } }),
    prisma.setupPrediction.groupBy({ by: ['session'], where: { session: { gte: first, lte: last } }, _count: { _all: true } }),
  ])
  const today = todaySession(now)
  // L8: process dots (rules followed, independent of P&L) with one-line tooltips for both calendar modes.
  const [profile, watchlist, earnings] = await Promise.all([loadRiskProfile(prisma, userId, now), loadWatchlist(prisma, userId), loadEarnings({ now })])
  const process = await processMonth(prisma, { userId, first, last, today, now, profile, earnings, watchlist })
  const stateBy = indexBy(states, 'session')
  const ideasBy = new Map(predictions.map((p) => [p.session, p._count._all]))
  const tradesBy = new Map()
  for (const e of events) if (e.kind === 'trade') tradesBy.set(e.session, (tradesBy.get(e.session) ?? 0) + e._count._all)
  const out = []
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    const st = stateBy.get(date)
    out.push({
      date, isSession: isSimulationTradingDay(date), earlyClose: Boolean(simulationSession(date)?.earlyClose),
      isToday: date === today, isPast: date < today,
      ideas: ideasBy.get(date) ?? 0,
      trades: tradesBy.get(date) ?? 0,
      realizedPnlCents: st ? st.realizedPnlCents : null, locked: Boolean(st?.lockedAt),
      ...(process[date] ?? { processState: null }),
    })
  }
  return { month, today, days: out }
}

const RECONNECT_WARNING_MS = 48 * 60 * 60 * 1000
const RECONNECT_URGENT_MS = 24 * 60 * 60 * 1000

const snapAccount = (snap) => (snap && (snap.equity != null || snap.cash != null || snap.buyingPower != null)
  ? {
      equity: snap.equity == null ? null : Number(snap.equity),
      cash: snap.cash == null ? null : Number(snap.cash),
      buyingPower: snap.buyingPower == null ? null : Number(snap.buyingPower),
      currency: snap.currency ?? 'USD',
    }
  : null)

const BROKER_CONNECTION_SELECT = Object.freeze({
  id: true, provider: true, authMode: true, environment: true, status: true, syncStatus: true,
  lastSyncedAt: true, lastError: true, refreshExpiresAt: true, accountSnapshot: true, createdAt: true,
})

/** The newest active, non-legacy connection of one provider: what the desk shows (pending_account included). */
const displayConnection = (rows, provider, authMode) => rows
  .filter((r) => r.status === 'active' && r.provider === provider && r.authMode === authMode && r.syncStatus !== LEGACY_SYNC_STATUS)
  .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] ?? null

/**
 * Read-only broker sync state for the desk: connection status, account figures and each broker position with its
 * missing-stop banner (shown once the 90 s grace has passed). { connected: false } without an active sync connection.
 * `connections` is every BrokerConnection row of the user with
 * BROKER_CONNECTION_SELECT, when the caller already has them (loadDay); otherwise they are read here.
 */
export async function loadBroker(prisma, { userId, now = new Date(), events = [], env = process.env, connections = null }) {
  const configured = isSchwabEnabledForUser(userId, env)
  if (!connections && !prisma.brokerConnection?.findMany) {
    return {
      connected: false,
      positions: [],
      alpaca: { connected: false },
      schwab: { connected: false, needsAccountSelection: false, configured },
      providers: { alpaca: { connected: false }, schwab: { connected: false, needsAccountSelection: false, configured } },
    }
  }
  // Display, not sync: pending_account rows are included so the desk can ask for the account (registry.js decides syncing).
  const rows = connections ?? await prisma.brokerConnection.findMany({ where: { userId }, select: BROKER_CONNECTION_SELECT })
  const alpacaConn = displayConnection(rows, 'alpaca', 'api_key')
  const schwabConn = displayConnection(rows, 'schwab', 'oauth2')
  const needsAccountSelection = Boolean(schwabConn && schwabConn.syncStatus === PENDING_ACCOUNT_SYNC_STATUS)
  const readySchwab = schwabConn && !needsAccountSelection ? schwabConn : null
  const msLeft = schwabConn?.refreshExpiresAt ? new Date(schwabConn.refreshExpiresAt).getTime() - now.getTime() : null
  const terminalErr = Boolean(schwabConn && SCHWAB_TERMINAL_REFRESH_ERRORS.includes(schwabConn.lastError))
  const schwab = schwabConn
    ? {
        connected: Boolean(readySchwab),
        needsAccountSelection,
        configured: true,
        accountLabel: schwabConn.accountSnapshot?.accountLabel ?? schwabConn.accountSnapshot?.accountNumberMasked ?? null,
        syncStatus: schwabConn.syncStatus ?? 'idle',
        lastSyncedAt: schwabConn.lastSyncedAt ?? null,
        lastError: schwabConn.lastError ?? null,
        refreshExpiresAt: schwabConn.refreshExpiresAt ?? null,
        reconnectWarning: terminalErr || (msLeft != null && msLeft <= RECONNECT_WARNING_MS),
        reconnectUrgent: terminalErr || (msLeft != null && msLeft <= RECONNECT_URGENT_MS),
        account: snapAccount(schwabConn.accountSnapshot),
      }
    : { connected: false, needsAccountSelection: false, configured }
  const alpaca = alpacaConn
    ? {
        connected: true,
        environment: alpacaConn.environment,
        syncStatus: alpacaConn.syncStatus ?? 'idle',
        lastSyncedAt: alpacaConn.lastSyncedAt ?? null,
        lastError: alpacaConn.lastError ?? null,
        account: snapAccount(alpacaConn.accountSnapshot),
      }
    : { connected: false }
  const providers = { alpaca, schwab }
  // Prefer ready Schwab as the primary desk broker so connecting Schwab alongside Alpaca Paper isn't shadowed.
  const conn = readySchwab ?? alpacaConn
  if (!conn) return { connected: false, positions: [], alpaca, schwab, providers }
  const activeIds = [alpacaConn?.id, readySchwab?.id].filter(Boolean)
  const providerByConnId = new Map()
  if (alpacaConn) providerByConnId.set(alpacaConn.id, 'alpaca')
  if (readySchwab) providerByConnId.set(readySchwab.id, 'schwab')
  const positionRows = await prisma.brokerPosition.findMany({
    where: activeIds.length === 1
      ? { userId, brokerConnectionId: activeIds[0] }
      : { userId, brokerConnectionId: { in: activeIds } },
  })
  const eventById = indexBy(events, 'id')
  const planStop = (eventId) => {
    const e = eventById.get(eventId)
    const v = e?.versions?.[0] ?? e?.current ?? null
    return v?.stopPrice == null ? null : Number(v.stopPrice)
  }
  const positions = positionRows.map((p) => {
    const qty = Number(p.qty)
    const unprotected = p.protection !== 'protected'
    const bannerDue = unprotected && p.unprotectedSince != null && now - new Date(p.unprotectedSince) >= GUARD.graceMs
    const plannedStop = planStop(p.eventId)
    const view = {
      id: p.id, symbol: p.symbol, qty, short: qty < 0,
      avgEntryPrice: p.avgEntryPrice == null ? null : Number(p.avgEntryPrice),
      eventId: p.eventId ?? null, protection: p.protection,
      stopPrice: p.stopPrice == null ? null : Number(p.stopPrice),
      planStop: plannedStop,
      coveredQty: Number(p.coveredQty ?? 0), mentalStopAt: p.mentalStopAt ?? null, bannerDue,
      provider: providerByConnId.get(p.brokerConnectionId) ?? conn.provider ?? 'alpaca',
    }
    return { ...view, banner: bannerDue ? guardBanner({ ...view, planStop: plannedStop }) : null }
  })
  const hasAlpacaPaper = Boolean(alpacaConn && alpacaConn.environment === 'alpaca_paper')
  const paperExecutionEnabled = hasAlpacaPaper && executionMode(env).mode === 'paper'
  const paperRows = prisma.brokerOrder?.findMany && hasAlpacaPaper
    ? await prisma.brokerOrder.findMany({
        where: { userId, session: todaySession(now), mode: 'paper', leg: 'entry' },
        orderBy: { createdAt: 'desc' },
        take: 25,
      })
    : []
  return {
    connected: true,
    provider: conn.provider ?? 'alpaca',
    environment: conn.environment,
    accountLabel: conn.accountSnapshot?.accountLabel ?? conn.accountSnapshot?.accountNumberMasked ?? null,
    syncStatus: conn.syncStatus ?? 'idle',
    lastSyncedAt: conn.lastSyncedAt ?? null,
    lastError: conn.lastError ?? null,
    paperExecutionEnabled,
    paperOrders: paperRows.map(paperOrderView),
    account: snapAccount(conn.accountSnapshot),
    positions,
    alpaca,
    schwab,
    providers,
  }
}

const JOURNAL_DAYS = 45

/** Your closed trades over the last 45 days, oldest first: what the Case against reads as "your record". */
export async function loadJournal(prisma, { userId, now = new Date() }) {
  // A manual fill the broker replaced is not a trade: filtered in the query, not after loading it.
  const fills = await prisma.tradeFill.findMany({
    where: { userId, supersededById: null, filledAt: { gte: new Date(now.getTime() - JOURNAL_DAYS * 86_400_000) } }, orderBy: { filledAt: 'asc' } })
  if (!fills.length) return []
  const { closed } = tradesFromFills(fills)
  const ids = [...new Set(closed.map((c) => c.eventId))]
  const events = await prisma.calendarEvent.findMany({ where: { id: { in: ids } } })
  const predIds = events.map((e) => e.predictionId).filter(Boolean)
  const preds = predIds.length ? await prisma.setupPrediction.findMany({ where: { id: { in: predIds } } }) : []
  const evById = new Map(events.map((e) => [e.id, e]))
  const setupOf = new Map(preds.map((p) => [p.id, p.setupId]))
  return closed.map((c) => {
    const e = evById.get(c.eventId)
    return { session: e?.session ?? null, symbol: e?.symbol ?? null, setupId: e?.predictionId ? setupOf.get(e.predictionId) ?? null : null,
      pnlCents: c.pnlCents, checkIn: e?.checkIn ?? null, soldAt: c.soldAt }
  })
}

/** Today's opening price per stock, from the first IEX minute bar. */
async function loadOpens(prisma, { session, openAt }) {
  const t0 = new Date(openAt)
  const bars = await prisma.intradayBar.findMany({ where: { feed: 'iex', session, ts: { gte: t0, lt: new Date(t0.getTime() + 60_000) } } })
  return Object.fromEntries(bars.map((b) => [b.symbol, Number(b.open)]))
}

/** Multi-day trade agenda: upcoming scheduled trades and recent past executions (zero schema changes). */
const AGENDA_SIZE = 30
const AGENDA_VERSIONS = { versions: { orderBy: { version: 'desc' }, take: 1 } }

/**
 * The first `n` trade blocks in session order from `where` (dir 'asc' or 'desc'), plus every other block of the
 * last session reached: the agenda orders within a session by window start, which lives on the version, so a
 * session cut in half by `take` could keep the wrong blocks.
 */
async function agendaWindow(prisma, where, dir, n = AGENDA_SIZE) {
  const rows = await prisma.calendarEvent.findMany({ where, include: AGENDA_VERSIONS, orderBy: { session: dir }, take: n })
  if (rows.length < n) return rows
  const rest = await prisma.calendarEvent.findMany({
    where: { ...where, session: rows.at(-1).session, id: { notIn: rows.map((r) => r.id) } }, include: AGENDA_VERSIONS,
  })
  return [...rows, ...rest]
}

export async function loadAgenda(prisma, { userId, now = new Date() }) {
  const today = todaySession(now)
  // Bounded: the next 30 blocks, the last 30 and today's finished ones (each window completes its edge session).
  const base = { userId, kind: 'trade', state: { notIn: ['cancelled', 'archived', 'unscheduled'] } }
  const windows = await Promise.all([
    agendaWindow(prisma, { ...base, session: { gt: today } }, 'asc'),
    agendaWindow(prisma, { ...base, session: { lt: today } }, 'desc'),
    prisma.calendarEvent.findMany({ where: { ...base, session: today, state: 'done' }, include: AGENDA_VERSIONS }),
  ])
  const events = windows.flat()
  const ids = events.map((e) => e.id)
  const [allFills, connections] = await Promise.all([
    ids.length && prisma.tradeFill?.findMany
      ? prisma.tradeFill.findMany({ where: { eventId: { in: ids }, supersededById: null }, orderBy: { filledAt: 'asc' } })
      : [],
    prisma.brokerConnection?.findMany
      ? prisma.brokerConnection.findMany({ where: { userId }, select: { id: true, environment: true } })
      : [],
  ])
  const connById = new Map((connections ?? []).map((c) => [c.id, c]))
  const fillsByEvent = groupBy(allFills, 'eventId')
  const items = events.map((e) => {
    const v = e.versions?.[0] ?? null
    const fills = fillsByEvent.get(e.id) ?? []
    const entry = v?.entryPrice != null ? Number(v.entryPrice) : null
    const riskStop = v?.sizingInputs?.riskStop != null
      ? Number(v.sizingInputs.riskStop)
      : (v?.stopPrice != null ? Number(v.stopPrice) : null)
    const position = positionOf(fills, entry, riskStop)
    const cls = classifyTrade(e, fills, { connById })
    return {
      id: e.id,
      session: e.session,
      symbol: e.symbol,
      state: e.state,
      lifecycle: cls.lifecycle,
      verification: cls.verification,
      environment: cls.environment,
      title: e.title ?? null,
      checkIn: e.checkIn ?? null,
      entryPrice: entry,
      stopPrice: v?.stopPrice != null ? Number(v.stopPrice) : null,
      goalPrice: v?.goalPrice != null ? Number(v.goalPrice) : null,
      sizedQty: v?.sizedQty ?? null,
      windowStartAt: v?.windowStartAt ?? null,
      windowEndAt: v?.windowEndAt ?? null,
      fillsCount: fills.length,
      position,
    }
  })
  const upcoming = items
    .filter((i) => i.session > today && i.lifecycle === LIFECYCLE.PLANNED)
    .sort((a, b) => a.session.localeCompare(b.session) || (Date.parse(a.windowStartAt ?? 0) - Date.parse(b.windowStartAt ?? 0)))
    .slice(0, 30)
  const past = items
    .filter((i) => i.lifecycle === LIFECYCLE.CLOSED || (i.session < today && i.lifecycle === LIFECYCLE.OPEN))
    .sort((a, b) => b.session.localeCompare(a.session) || (Date.parse(b.windowStartAt ?? 0) - Date.parse(a.windowStartAt ?? 0)))
    .slice(0, 30)
  const pastReminders = items
    .filter((i) => i.session < today && !['open', 'closed'].includes(i.lifecycle))
    .sort((a, b) => b.session.localeCompare(a.session) || (Date.parse(b.windowStartAt ?? 0) - Date.parse(a.windowStartAt ?? 0)))
    .slice(0, 30)
  return { today, upcoming, past, pastReminders }
}
