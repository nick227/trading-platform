// L8: the month's process dots. Gathers each day's facts from the database, derives cooldown / lock windows
// from the fills (P&L is used here, never inside the classifier), classifies, and words the tooltips.
import { classifyProcessDay, formatCalendarTooltip, widenFigures, reasonPhrases, LIMITS } from './discipline.js'
import { tradesFromFills } from './fills.js'
import { riskDayFromFills } from './ledger.js'
import { effectiveRiskProfile } from './risk.js'
import { macroFor } from './macro.js'
import { simulationSession, isSimulationTradingDay } from '../execution/simulation/calendar.js'
import { groupBy, indexBy } from './group.js'

const n = (v) => (v == null ? null : Number(v))
// Today stays "Scheduled" until something is armed or the session ends; only then is it judged.
const sessionOver = (session, now) => { const c = simulationSession(session)?.closeAt; return c ? now >= new Date(c) : true }

/** The version in force at a moment: the latest created at or before it (else the first). */
function versionAt(versions, at) {
  const t = new Date(at).getTime()
  for (let i = versions.length - 1; i >= 0; i--) if (new Date(versions[i].createdAt).getTime() <= t) return versions[i]
  return versions[0] ?? null
}

/** Did the price jump through the get-out (a gap or halt), rather than trade at it? Needs stored minute bars. */
async function gapThrough(prisma, { symbol, from, to, stop, floor }) {
  const bars = await prisma.intradayBar.findMany({ where: { symbol, ts: { gte: new Date(from), lte: new Date(to) } }, orderBy: { ts: 'asc' } })
  const hit = bars.find((b) => Number(b.low) <= stop)
  return Boolean(hit && Number(hit.open) < floor)
}

/** Facts and dots for every day of a month: { [date]: { processState, processReasons, ..., tooltipProcess, tooltipPnl } }. */
export async function processMonth(prisma, { userId, first, last, today, now = new Date(), profile = null, earnings = null, watchlist = [] }) {
  const p = effectiveRiskProfile(profile)
  const events = await prisma.calendarEvent.findMany({
    where: { userId, kind: 'trade', session: { gte: first, lte: last }, state: { notIn: ['unscheduled', 'cancelled', 'archived'] } },
    include: { versions: { orderBy: { version: 'asc' } } },
  })
  const ids = events.map((e) => e.id)
  const [fills, alerts, riskDays] = await Promise.all([
    ids.length ? prisma.tradeFill.findMany({ where: { eventId: { in: ids }, supersededById: null }, orderBy: { filledAt: 'asc' } }) : [],
    ids.length ? prisma.alertFire.findMany({ where: { eventId: { in: ids }, feed: { not: 'practice' }, kind: { in: ['trigger', 'stop_widened', 'mental_stop'] } } }) : [],
    prisma.riskDayState.findMany({ where: { userId, session: { gte: first, lte: last } } }),
  ])
  // Index once: every lookup below is by session or event id.
  for (const e of events) if (e.versions?.length) e.versions.sort((x, y) => x.version - y.version)
  const eventsBySession = groupBy(events, 'session')
  const eventById = indexBy(events, 'id')
  const riskDayBySession = indexBy(riskDays, 'session')
  const alertsByEvent = groupBy(alerts, 'eventId')
  const fired = new Set(alerts.filter((a) => a.kind === 'trigger').map((a) => a.eventId))
  const out = {}
  for (const [session, dayEvents] of eventsBySession) {
    const dayIds = new Set(dayEvents.map((e) => e.id))
    const dayFills = fills.filter((f) => f.session === session || dayIds.has(f.eventId))
    const { closed, open } = tradesFromFills(dayFills)
    // Cooldown and lock windows, as the risk rules saw them during the day.
    const cooldowns = closed.filter((t) => t.pnlCents < 0)
      .map((t) => ({ from: t.soldAt, to: new Date(new Date(t.soldAt).getTime() + p.cooldownMinutes * 60_000) }))
    const rd = riskDayFromFills(dayFills, p, riskDayBySession.get(session) ?? null)
    const cal = simulationSession(session)
    const trades = []
    const money = []
    for (const t of [...closed, ...open.map((o) => ({ ...o, sell: null, soldAt: null, pnlCents: null }))]) {
      const e = dayIds.has(t.eventId) ? eventById.get(t.eventId) : null
      if (!e?.versions?.length) continue
      const eventAlerts = alertsByEvent.get(e.id) ?? []
      const v = versionAt(e.versions, t.boughtAt)
      const riskStop = n(v.sizingInputs?.riskStop ?? e.versions[0].stopPrice)
      // An unplanned broker trade has no planned get-out: no chase / size / exit checks without one.
      const plannedEntry = riskStop == null ? null : n(v.entryPrice)
      const widens = eventAlerts.filter((a) => a.kind === 'stop_widened')
      const sd = plannedEntry - riskStop
      const floor = riskStop - Math.max(LIMITS.chaseMinDollars, LIMITS.exitSlack * sd)
      const gap = t.sell != null && t.sell < floor
        ? await gapThrough(prisma, { symbol: e.symbol, from: t.boughtAt, to: t.soldAt, stop: riskStop, floor })
        : false
      trades.push({
        plannedEntry, riskStop, riskCents: n(v.sizingInputs?.riskCents) ?? p.riskPerTradeCents,
        windowStartAt: v.windowStartAt, windowEndAt: v.windowEndAt, holdThroughClose: Boolean(v.holdThroughClose),
        firstVersionAt: e.versions[0].createdAt,
        buy: { price: t.buy, qty: t.qty, at: t.boughtAt }, sell: t.sell == null ? null : { price: t.sell, at: t.soldAt },
        widened: widens.length > 0, mentalStop: eventAlerts.some((a) => a.kind === 'mental_stop'),
        checkIn: e.checkIn ?? null, gapThroughStop: gap,
      })
      money.push(widenFigures({ buy: { price: t.buy, qty: t.qty }, riskStop, widestStop: widens.length ? Math.min(...widens.map((w) => Number(w.price))) : null, pnlCents: t.pnlCents }))
    }
    const traded = new Set()
    for (const f of dayFills) if (f.side === 'buy') traded.add(f.eventId)
    const missed = dayEvents.filter((e) => fired.has(e.id) && !traded.has(e.id) && !e.skipReason).length
    // A synthetic block for an untracked broker short / exit was never armed by the user.
    const armed = dayEvents.filter((e) => (e.origin !== 'unplanned_broker' || traded.has(e.id))
      && (['watching', 'in_trade', 'done'].includes(e.state) || fired.has(e.id) || (e.state === 'skipped' && e.skipReason))).length
    const { state, reasons } = classifyProcessDay({
      trades, armedCount: armed, missedSignalCount: missed, isFuture: session > today || (session === today && !armed && !missed && !sessionOver(session, now)), scheduledCount: dayEvents.length,
      closeAt: cal?.closeAt ?? null, closeOutMin: p.closeOutMinutesBeforeClose, cooldowns, lockedAt: rd.lockedAt,
    })
    out[session] = { state, reasons, tradeCount: trades.length, armedCount: armed, missedSignalCount: missed, plannedCount: dayEvents.length,
      realizedPnlCents: closed.length ? closed.reduce((a, t) => a + t.pnlCents, 0) : (trades.length ? 0 : null),
      tiltTaxCents: money.reduce((a, m) => a + m.tiltTaxCents, 0), unpaidRiskCents: money.reduce((a, m) => a + m.unpaidRiskCents, 0) }
  }

  // Every day of the month, including quiet and future ones.
  const watched = new Set(watchlist)
  const earningsByDate = groupBy((earnings?.items ?? []).filter((e) => watched.has(e.symbol)), 'date')
  const days = {}
  for (let t = Date.parse(`${first}T12:00:00Z`); t <= Date.parse(`${last}T12:00:00Z`); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10)
    if (!isSimulationTradingDay(date)) continue
    let f = out[date]
    if (!f) {
      const isFuture = date > today
      const scheduled = isFuture ? [
        ...macroFor(date).items.filter((m) => m.at).map((m) => m.label),
        ...(earningsByDate.get(date) ?? []).map((e) => `${e.symbol} earnings`),
      ] : []
      const { state } = classifyProcessDay({ trades: [], isFuture, scheduledCount: scheduled.length })
      f = { state, reasons: [], tradeCount: 0, armedCount: 0, missedSignalCount: 0, plannedCount: 0, realizedPnlCents: null, tiltTaxCents: 0, unpaidRiskCents: 0, scheduled }
    } else if (f.state === 'future_planned') {
      f.scheduled = [`${f.plannedCount} block${f.plannedCount === 1 ? '' : 's'} planned`, ...macroFor(date).items.filter((m) => m.at).map((m) => m.label)]
    }
    if (!f.state) { days[date] = { processState: null }; continue }
    const tips = formatCalendarTooltip({ session: date, ...f })
    days[date] = {
      processState: f.state, processReasons: reasonPhrases(f.reasons, f), tradeCount: f.tradeCount, armedCount: f.armedCount, missedSignalCount: f.missedSignalCount,
      tiltTaxCents: f.tiltTaxCents, unpaidRiskCents: f.unpaidRiskCents, ...tips,
    }
  }
  return days
}
