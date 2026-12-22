// Read models for the v2 calendar: one trading day, one month. Pure over an injected prisma client.
// Nothing here invents data: absent rows are reported as absent (empty lists, nulls, explicit flags).
import { simulationSession, simulationSessionDateAt, isSimulationTradingDay } from '../execution/simulation/calendar.js'
import { classifyFeed, overallFeedState, UNIVERSE } from './feedState.js'
import { RISK_DEFAULTS } from './risk.js'
import { resolveOrb } from './orbLevels.js'
import { previousSession } from './chart.js'
import { universeEarnings } from './marketContext.js'
import { tradesFromFills } from './fills.js'
import { macroFor } from './macro.js'
import { loadRiskProfile, loadWatchlist } from './settings.js'
import { capabilities } from './symbols.js'
import { processMonth } from './processMonth.js'
import { computeRiskBudget, closeOutTimer } from './risk.js'
import { sweepStaleDrafts, draftAge, ARCHIVE_DEFAULT } from './drafts.js'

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

/** Risk budget left for a session, from the profile (or defaults) and that session's state (or none yet). */
export function riskBudget(profile, day) {
  const p = { ...RISK_DEFAULTS, ...(profile ?? {}) }
  const realized = day?.realizedPnlCents ?? 0
  const lossUsed = Math.max(0, -realized)
  const tradesTaken = day?.tradesTaken ?? 0
  return {
    riskPerTradeCents: p.riskPerTradeCents, dailyLossLimitCents: p.dailyLossLimitCents, maxTradesPerDay: p.maxTradesPerDay,
    maxConsecutiveLosses: p.maxConsecutiveLosses, autoFlattenAtCt: p.autoFlattenAtCt,
    cooldownMinutes: p.cooldownMinutes, closeOutMinutesBeforeClose: p.closeOutMinutesBeforeClose,
    pendingEffectiveSession: profile?.pendingEffectiveSession ?? null,
    realizedPnlCents: realized, lossBudgetLeftCents: Math.max(0, p.dailyLossLimitCents - lossUsed),
    tradesTaken, tradesLeft: Math.max(0, p.maxTradesPerDay - tradesTaken),
    consecutiveLosses: day?.consecutiveLosses ?? 0, locked: Boolean(day?.lockedAt), lockReason: day?.lockReason ?? null,
    cooldownUntil: day?.cooldownUntil ?? null,
    usingDefaults: !profile,
  }
}

export async function loadDay(prisma, { userId, session, now = new Date(), loadEarnings = universeEarnings }) {
  const cal = simulationSession(session)
  const t = now.getTime()
  const marketOpen = Boolean(cal && t >= Date.parse(cal.openAt) && t < Date.parse(cal.closeAt))
  const watchlist = await loadWatchlist(prisma, userId)
  // L9 fallback for a missed nightly sweep: archive this user's stale drafts on the first read of a new day.
  if (session === todaySession(now)) await sweepStaleDrafts(prisma, { userId, now }).catch(() => null)
  const [feedRows, backfills, predictions, events, profile, day] = await Promise.all([
    prisma.marketFeedState.findMany({ where: { symbol: { in: watchlist } } }),
    prisma.symbolBackfillStatus.findMany({ where: { symbol: { in: watchlist.filter((s) => !UNIVERSE.includes(s)) } } }),
    prisma.setupPrediction.findMany({ where: { session }, orderBy: [{ windowStartAt: 'asc' }, { symbol: 'asc' }] }),
    // Today's tray also carries unscheduled blocks saved on earlier days ("Past days").
    prisma.calendarEvent.findMany({
      where: { userId, state: { notIn: ['cancelled', 'archived'] }, OR: [{ session }, ...(session === todaySession(now) ? [{ session: { lt: session }, state: 'unscheduled' }] : [])] },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: { createdAt: 'asc' } }),
    loadRiskProfile(prisma, userId, now),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
  ])
  const [ritual, prefs, archivedCount] = await Promise.all([
    prisma.sessionRitual?.findUnique ? prisma.sessionRitual.findUnique({ where: { userId_session: { userId, session } } }) : null,
    prisma.userPreference?.findUnique ? prisma.userPreference.findUnique({ where: { userId } }) : null,
    prisma.calendarEvent.count({ where: { userId, state: 'archived' } }),
  ])
  const fired = events.length
    ? await prisma.alertFire.findMany({ where: { eventId: { in: events.map((e) => e.id) }, feed: { not: 'user' } },
      select: { eventId: true, kind: true, price: true, firedAt: true }, orderBy: { firedAt: 'asc' } })
    : []
  // Morning Breakout ideas: show the 8:35 levels measured from live bars (the published idea stays frozen).
  if (cal) {
    for (const p of predictions) {
      if (p.setupId === 'orb' && p.rules?.entry == null && now >= new Date(p.windowStartAt)) {
        const lv = await resolveOrb(prisma, { symbol: p.symbol, session, openAt: cal.openAt })
        if (lv.entry != null) p.resolved = lv
      }
    }
  }
  const fills = events.length
    ? await prisma.tradeFill.findMany({ where: { eventId: { in: events.map((e) => e.id) } }, orderBy: { filledAt: 'asc' } })
    : []
  const [earnings, journal, opens, loggedTrades] = await Promise.all([
    loadEarnings({ now }),
    loadJournal(prisma, { userId, now }),
    cal && t >= Date.parse(cal.openAt) ? loadOpens(prisma, { session, openAt: cal.openAt }) : {},
    prisma.tradeFill.count({ where: { userId, side: 'sell' } }), // all-time closed trades: the guide strip's default
  ])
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
  const shape = ({ versions, ...e }) => ({
    ...e, current: versions[0] ?? null,
    alerts: fired.filter((a) => a.eventId === e.id).map((a) => ({ kind: a.kind, price: a.price == null ? null : Number(a.price), firedAt: a.firedAt })),
    fills: fills.filter((f) => f.eventId === e.id).map((f) => ({ id: f.id, side: f.side, price: Number(f.price), qty: f.qty, filledAt: f.filledAt })),
  })
  const shaped = events.filter((e) => e.state !== 'unscheduled').map(shape)
  const archiveAfter = prefs?.draftArchiveAfterSessions ?? ARCHIVE_DEFAULT
  const risk = riskBudget(profile, day)
  if (ritual?.riskOverrideCents != null && ritual.riskOverrideCents < risk.riskPerTradeCents) {
    risk.profileRiskPerTradeCents = risk.riskPerTradeCents
    risk.riskPerTradeCents = ritual.riskOverrideCents
  }
  return {
    session, now: now.toISOString(), today: todaySession(now), previousSession: previousSession(session),
    calendar: cal ? { openAt: cal.openAt, closeAt: cal.closeAt, earlyClose: cal.earlyClose } : null,
    marketOpen,
    // The header badge reads the streamed symbols; polled (radar / overflow) ones carry their own DELAYED label.
    feed: { overall: overallFeedState((symbols.some((s) => s.slot !== 'polling') ? symbols.filter((s) => s.slot !== 'polling') : symbols).map((s) => s.state)), symbols },
    plan: { published: predictions.length > 0, predictions: predictions.filter((p) => watchlist.includes(p.symbol)) },
    watchlist,
    earnings, journal, opens, loggedTrades,
    events: shaped,
    // Oldest day first, so ideas carried over from earlier days lead the tray.
    unscheduled: events.filter((e) => e.state === 'unscheduled').sort((a, b) => a.session.localeCompare(b.session))
      .map((e) => ({ ...shape(e), carried: e.session < session,
        ...(e.predictionId == null ? { age: draftAge(e, { today: session, after: archiveAfter }) } : {}) })),
    archivedCount,
    macro: macroFor(session),
    risk,
    // L9: the budget bar's four buckets, the close-out countdown and the day's ritual state.
    riskBudget: computeRiskBudget({ profile, day, events: shaped, limitsConfirmed: Boolean(ritual?.limitsConfirmedAt) }),
    closeOutTimer: closeOutTimer({ closeAt: cal?.closeAt ?? null, closeOutMinutes: profile?.closeOutMinutesBeforeClose ?? RISK_DEFAULTS.closeOutMinutesBeforeClose,
      events: shaped, now }),
    ritual: ritual ? { morningCompletedAt: ritual.morningCompletedAt, morningSkippedAt: ritual.morningSkippedAt, limitsConfirmedAt: ritual.limitsConfirmedAt,
      sitOutBandsPlaced: ritual.sitOutBandsPlaced, readiness: ritual.readiness, riskOverrideCents: ritual.riskOverrideCents,
      eveningCompletedAt: ritual.eveningCompletedAt, eveningSkippedAt: ritual.eveningSkippedAt ?? null } : null,
  }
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
  const out = []
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`
    const st = states.find((s) => s.session === date)
    out.push({
      date, isSession: isSimulationTradingDay(date), earlyClose: Boolean(simulationSession(date)?.earlyClose),
      isToday: date === today, isPast: date < today,
      ideas: predictions.find((p) => p.session === date)?._count._all ?? 0,
      trades: events.filter((e) => e.session === date && e.kind === 'trade').reduce((n, e) => n + e._count._all, 0),
      realizedPnlCents: st ? st.realizedPnlCents : null, locked: Boolean(st?.lockedAt),
      ...(process[date] ?? { processState: null }),
    })
  }
  return { month, today, days: out }
}

const JOURNAL_DAYS = 45

/** Your closed trades over the last 45 days, oldest first: what the Case against reads as "your record". */
export async function loadJournal(prisma, { userId, now = new Date() }) {
  const fills = await prisma.tradeFill.findMany({ where: { userId, filledAt: { gte: new Date(now.getTime() - JOURNAL_DAYS * 86_400_000) } }, orderBy: { filledAt: 'asc' } })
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
