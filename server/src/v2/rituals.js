// L9 daily rituals: the optional Pre-Market Check-In and Close-Out Ritual. About 90 seconds each, dismissable,
// no streaks and no penalties. Facts only; nothing here gives advice.
import { simulationSession, isSimulationTradingDay } from '../execution/simulation/calendar.js'
import { RISK_DEFAULTS } from './risk.js'
import { macroFor } from './macro.js'
import { processMonth } from './processMonth.js'
import { loadRiskProfile, loadWatchlist } from './settings.js'
import { carryDrafts, draftAge, ARCHIVE_DEFAULT } from './drafts.js'
import { tradeDigest } from './review.js'
import { sessionBars } from './chart.js'
import { eveningReconciliation } from './eveningReconciliation.js'
import { loadLockEvents } from './lockEvents.js'
import { aeContextFor, buildRegimeTag } from './marketContext.js'

export class RitualError extends Error {
  constructor(message, code = 'BAD_REQUEST', statusCode = 400) { super(message); this.code = code; this.statusCode = statusCode }
}

export const READINESS = Object.freeze(['rested', 'steady', 'rushed', 'tired', 'distracted'])
/** Tags that offer "Cut risk per trade in half today". */
export const LOW_READINESS = Object.freeze(['rushed', 'tired', 'distracted'])
export const NOTE_MAX = 280

const SESSION_RE = /^\d{4}-\d{2}-\d{2}$/
function check(session) {
  if (!SESSION_RE.test(session ?? '') || !isSimulationTradingDay(session)) throw new RitualError('Pick a trading day', 'BAD_SESSION')
}

export async function loadRitual(prisma, { userId, session }) {
  return prisma.sessionRitual.findUnique({ where: { userId_session: { userId, session } } })
}

function upsert(prisma, userId, session, data) {
  return prisma.sessionRitual.upsert({ where: { userId_session: { userId, session } }, create: { userId, session, ...data }, update: data })
}

/**
 * The session's trades, one digest each: planned vs actual, slippage, MFE / MAE, the check-in and what the price did
 * after the sale. Uses stored minute bars only (no fetching); without bars the excursion facts are simply absent.
 */
export async function sessionTrades(prisma, { userId, session, barsFor = (symbol) => sessionBars(prisma, symbol, session) }) {
  const fills = await prisma.tradeFill.findMany({ where: { userId, session, supersededById: null }, orderBy: { filledAt: 'asc' } })
  if (!fills.length) return []
  const ids = [...new Set(fills.map((f) => f.eventId))]
  const events = await prisma.calendarEvent.findMany({ where: { id: { in: ids }, userId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
  const bars = new Map()
  for (const symbol of new Set(events.map((e) => e.symbol))) bars.set(symbol, await barsFor(symbol).catch(() => null))
  return events
    .map((e) => tradeDigest({ ...e, current: e.versions?.[0] ?? null,
      fills: fills.filter((f) => f.eventId === e.id).map((f) => ({ side: f.side, price: Number(f.price), qty: Number(f.qty), filledAt: f.filledAt, matchStatus: f.matchStatus ?? null })) },
    { bars: bars.get(e.symbol)?.length ? bars.get(e.symbol) : null }))
    .filter(Boolean)
    .sort((a, b) => String(a.symbol).localeCompare(String(b.symbol)))
}

/** The previous traded day's recap: P&L, one fact line per trade, and the note left that evening. No score. */
async function carryover(prisma, { userId, session }) {
  const prev = await prisma.riskDayState.findFirst({ where: { userId, session: { lt: session }, tradesTaken: { gt: 0 } }, orderBy: { session: 'desc' } })
  if (!prev) return null
  const [trades, ritual] = await Promise.all([
    sessionTrades(prisma, { userId, session: prev.session }),
    loadRitual(prisma, { userId, session: prev.session }),
  ])
  return { session: prev.session, realizedPnlCents: prev.realizedPnlCents ?? 0, tradesTaken: prev.tradesTaken,
    trades: trades.map((t) => t.line), note: ritual?.sessionNote ?? null }
}

/** Everything the Pre-Market Check-In shows. */
export async function morningView(prisma, { userId, session, now = new Date(), earnings = null }) {
  check(session)
  const [profile, ritual, watchlist] = await Promise.all([loadRiskProfile(prisma, userId, now), loadRitual(prisma, { userId, session }), loadWatchlist(prisma, userId)])
  const p = { ...RISK_DEFAULTS, ...(profile ?? {}) }
  const cal = simulationSession(session)
  const macro = macroFor(session)
  return {
    session, ritual,
    releases: macro.items.map((m) => ({ id: m.id, label: m.label, at: m.at ?? null, allDay: Boolean(m.allDay), sitOutMin: m.sitOutMin ?? null, source: m.source, sourceUrl: m.sourceUrl ?? null })),
    earnings: (earnings?.items ?? []).filter((e) => e.date === session && watchlist.includes(e.symbol)).map((e) => ({ symbol: e.symbol, when: e.when ?? null })),
    earningsChecked: Boolean(earnings),
    halfDay: cal?.earlyClose ? { closeAt: cal.closeAt } : null,
    limits: { riskPerTradeCents: p.riskPerTradeCents, dailyLossLimitCents: p.dailyLossLimitCents, maxTradesPerDay: p.maxTradesPerDay,
      maxConsecutiveLosses: p.maxConsecutiveLosses, closeOutMinutesBeforeClose: p.closeOutMinutesBeforeClose,
      closeOutAt: cal ? new Date(Date.parse(cal.closeAt) - p.closeOutMinutesBeforeClose * 60_000).toISOString() : null,
      pendingEffectiveSession: profile?.pendingEffectiveSession ?? null },
    carryover: await carryover(prisma, { userId, session }),
  }
}

/**
 * Record the Pre-Market Check-In. body: { placeSitOutBands?, confirmLimits?, readiness?, halfRisk?, complete?, skip? }.
 * halfRisk sets a today-only override of half the risk per trade (whole dollars); halfRisk: false clears it.
 */
export async function saveMorning(prisma, { userId, session, body = {}, now = new Date() }) {
  check(session)
  const data = {}
  if (body.placeSitOutBands === true) data.sitOutBandsPlaced = true
  if (body.confirmLimits === true) data.limitsConfirmedAt = now
  if (body.readiness !== undefined) {
    if (body.readiness !== null && !READINESS.includes(body.readiness)) throw new RitualError('Pick one of the readiness tags', 'BAD_READINESS')
    data.readiness = body.readiness
  }
  if (body.halfRisk !== undefined) {
    if (body.halfRisk) {
      const profile = await loadRiskProfile(prisma, userId, now)
      const per = (profile ?? RISK_DEFAULTS).riskPerTradeCents
      data.riskOverrideCents = Math.max(100, Math.floor(per / 2 / 100) * 100)
    } else data.riskOverrideCents = null
  }
  if (body.complete === true) data.morningCompletedAt = now
  if (body.skip === true) data.morningSkippedAt = now
  return upsert(prisma, userId, session, data)
}

/** What the Close-Out Ritual shows: open items, the day's process dot and money facts, and the drafts' ages. */
export async function eveningView(prisma, { userId, session, now = new Date(), loadAeContext = null }) {
  check(session)
  const [profile, ritual, events, prefs] = await Promise.all([
    loadRiskProfile(prisma, userId, now), loadRitual(prisma, { userId, session }),
    prisma.calendarEvent.findMany({ where: { userId, kind: 'trade', OR: [{ session }, { state: 'unscheduled', session: { lte: session } }] },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } } }),
    prisma.userPreference.findUnique({ where: { userId } }),
  ])
  const day = (await processMonth(prisma, { userId, first: session, last: session, today: session, now, profile }))[session] ?? null
  const state = await prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } })
  const trades = await sessionTrades(prisma, { userId, session })
  const tradedSymbols = [...new Set(trades.map((t) => t.symbol))]
  const backdropSymbol = tradedSymbols.length === 1 ? tradedSymbols[0] : 'SPY'
  const ae = await (loadAeContext ?? aeContextFor)(backdropSymbol, { session, now }).catch(() => null)
  const regimeBackdrop = {
    symbol: backdropSymbol,
    ...(ae?.regimeTag ?? buildRegimeTag({ status: 'unavailable' })),
  }
  const after = prefs?.draftArchiveAfterSessions ?? ARCHIVE_DEFAULT
  const today = session
  return {
    session, ritual,
    openTrades: events.filter((e) => e.session === session && e.state === 'in_trade').map((e) => ({ id: e.id, symbol: e.symbol })),
    missingCheckIns: events.filter((e) => e.session === session && e.state === 'done' && !e.checkIn
      && e.versions.length).map((e) => ({ id: e.id, symbol: e.symbol })),
    process: day ? { state: day.processState, reasons: day.processReasons ?? [], line: day.tooltipProcess ?? null,
      tiltTaxCents: day.tiltTaxCents ?? 0, unpaidRiskCents: day.unpaidRiskCents ?? 0 } : null,
    realizedPnlCents: state?.realizedPnlCents ?? 0, tradesTaken: state?.tradesTaken ?? 0,
    trades,
    regimeBackdrop,
    drafts: events.filter((e) => e.state === 'unscheduled' && e.predictionId == null).map((e) => ({
      id: e.id, symbol: e.symbol, title: e.title ?? null, ...draftAge(e, { today, after }),
    })),
    reconciliation: await eveningReconciliation(prisma, { userId, session }),
    lockEvents: await loadLockEvents(prisma, { userId, session, now }),
  }
}

/** Finish the Close-Out Ritual: optional note, drafts to carry to the next session, then "Desk closed". */
export async function saveEvening(prisma, { userId, session, body = {}, now = new Date() }) {
  check(session)
  const data = {}
  if (body.note !== undefined) {
    const text = body.note == null ? null : String(body.note).replace(/\s+/g, ' ').trim()
    if (text && text.length > NOTE_MAX) throw new RitualError(`Keep the note under ${NOTE_MAX} characters`, 'NOTE_TOO_LONG')
    data.sessionNote = text || null
  }
  let carried = null
  if (Array.isArray(body.carry) && body.carry.length) carried = await carryDrafts(prisma, { userId, eventIds: body.carry.map(String), session })
  if (body.complete === true) data.eveningCompletedAt = now
  if (body.skip === true) data.eveningSkippedAt = now
  const ritual = await upsert(prisma, userId, session, data)
  return { ritual, carried }
}
