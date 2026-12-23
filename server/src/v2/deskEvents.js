// The desk's event messages for the Partner feed: market open, missing stop, loss lock, Schwab sign-in, end of day.
// No new trigger: each one comes from state the desk already keeps, the same state the alerts and banners use.
//   stop_guard        BrokerPosition.alertedAt — set by the guard step (brokers/guard.js) that writes the push alert
//   loss_lock         RiskDayState.lockedAt / lockReason — written by the ledger
//   eod_summary       RiskDayState after the session's close
//   schwab_reconnect  BrokerConnection.refreshExpiresAt — the desk banner's 24-hour rule
//   market_open       the day's risk budget (risk.computeRiskBudget) and today's scheduled trades
// A message row is written once per dedupeKey when the feed is read; its text is rendered from live state each
// read (deskTemplates.js EVENT_RENDERERS), so numbers stay current and a resolved issue shrinks to one line.
import { simulationSession, simulationSessionDateAt } from '../execution/simulation/calendar.js'
import { computeRiskBudget } from './risk.js'
import { loadRiskProfile } from './settings.js'
import { stopOrderTicket } from './brokers/guard.js'
import { SCHWAB_TERMINAL_REFRESH_ERRORS } from './brokers/schwabOAuth.js'
import { EVENT_RENDERERS } from './deskTemplates.js'

export const SCHWAB_WARN_MS = 24 * 60 * 60 * 1000 // same as the desk banner's RECONNECT_URGENT_MS (dayView.js)
const WINDOW_STATES = ['planned', 'watching']
const ms = (d) => (d == null ? null : new Date(d).getTime())

/** Everything the event messages read, for one user and session. Null for a future session. */
export async function deskEventState(prisma, { userId, session, now = new Date() }) {
  const today = simulationSessionDateAt(now)
  if (session > today) return null
  const isToday = session === today
  const [day, profile, windows, positions, schwab] = await Promise.all([
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
    loadRiskProfile(prisma, userId, now),
    isToday ? prisma.calendarEvent.count({ where: { userId, session, kind: 'trade', state: { in: WINDOW_STATES } } }) : 0,
    isToday ? prisma.brokerPosition.findMany({ where: { userId } }) : [],
    prisma.brokerConnection.findMany({ where: { userId, provider: 'schwab', authMode: 'oauth2', status: 'active' } }),
  ])
  const eventIds = positions.map((p) => p.eventId).filter(Boolean)
  const versions = eventIds.length
    ? await prisma.calendarEventVersion.findMany({ where: { eventId: { in: eventIds } }, orderBy: { version: 'desc' } })
    : []
  const planStops = new Map()
  for (const v of versions) if (!planStops.has(v.eventId)) planStops.set(v.eventId, v.stopPrice == null ? null : Number(v.stopPrice))
  return { userId, session, today, isToday, now, calendar: simulationSession(session), day, profile, windows, positions, planStops, schwab }
}

const schwabState = (conn, now) => {
  const left = ms(conn?.refreshExpiresAt) == null ? null : ms(conn.refreshExpiresAt) - now.getTime()
  const terminal = SCHWAB_TERMINAL_REFRESH_ERRORS.includes(conn?.lastError)
  return { due: terminal || (left != null && left <= SCHWAB_WARN_MS), expired: terminal || (left != null && left <= 0) }
}

/** The messages that should exist now: [{ dedupeKey, templateKey, session, createdAt, params }]. Pure. */
export function deskEvents(state) {
  if (!state) return []
  const { session, isToday, now, calendar, day, positions, schwab } = state
  const out = []
  const closed = calendar ? now.getTime() >= ms(calendar.closeAt) : true
  if (isToday && calendar && !closed) {
    out.push({ dedupeKey: `market_open:${session}`, templateKey: 'market_open', session, createdAt: now, params: {} })
  }
  for (const p of positions) {
    if (!p.alertedAt || simulationSessionDateAt(new Date(p.alertedAt)) !== session) continue
    out.push({ dedupeKey: `stop_guard:${session}:${p.brokerConnectionId}:${p.symbol}`, templateKey: 'stop_guard', session, createdAt: new Date(p.alertedAt),
      params: { connectionId: p.brokerConnectionId, symbol: p.symbol } })
  }
  if (day?.lockedAt) {
    out.push({ dedupeKey: `loss_lock:${session}`, templateKey: 'loss_lock', session, createdAt: new Date(day.lockedAt), params: {} })
  }
  if (isToday) {
    for (const c of schwab) {
      if (!schwabState(c, now).due) continue
      const stamp = c.refreshExpiresAt ? new Date(c.refreshExpiresAt).toISOString() : 'ended'
      out.push({ dedupeKey: `schwab_reconnect:${c.id}:${stamp}`, templateKey: 'schwab_reconnect', session: null, createdAt: now,
        params: { connectionId: c.id, refreshExpiresAt: c.refreshExpiresAt ? stamp : null } })
    }
  }
  if (calendar && closed && day && (day.tradesTaken > 0 || day.realizedPnlCents !== 0)) {
    out.push({ dedupeKey: `eod_summary:${session}`, templateKey: 'eod_summary', session, createdAt: new Date(calendar.closeAt), params: {} })
  }
  return out
}

/** Writes the messages that don't exist yet. `rows` are the user's rows already read (no write on most reads). */
export async function emitDeskEvents(prisma, { userId, rows, events }) {
  const have = new Set(rows.map((r) => r.dedupeKey))
  for (const e of events) {
    if (have.has(e.dedupeKey)) continue
    try {
      rows.push(await prisma.deskMessage.create({ data: { userId, kind: 'event', templateKey: e.templateKey, dedupeKey: e.dedupeKey, session: e.session,
        body: '', actions: [], params: e.params, createdAt: e.createdAt } }))
    } catch (err) {
      if (err?.code !== 'P2002') throw err // two tabs at once: the other one wrote it
    }
    have.add(e.dedupeKey)
  }
  return rows
}

/** { title, body, actions } or { resolved, resolvedText } for one event row, from live state. Null hides the row. */
export function renderEvent(row, state) {
  const render = EVENT_RENDERERS[row.templateKey]
  if (!render || !state) return null
  const params = row.params ?? {}
  const { day, profile, now, calendar, isToday } = state
  switch (row.templateKey) {
    case 'market_open': {
      if (!isToday) return null
      const phase = !calendar ? 'closed' : now < new Date(calendar.openAt) ? 'pre' : now < new Date(calendar.closeAt) ? 'open' : 'closed'
      return render({ phase, lossBudgetLeftCents: computeRiskBudget({ profile, day }).remainingLossBudgetCents,
        tradesLeft: Math.max(0, profile.maxTradesPerDay - (day?.tradesTaken ?? 0)), maxTradesPerDay: profile.maxTradesPerDay,
        windows: state.windows, locked: Boolean(day?.lockedAt) })
    }
    case 'stop_guard': {
      if (!isToday) return { resolved: true, resolvedText: `The desk flagged a missing stop on your ${params.symbol} position that day.` }
      const p = state.positions.find((x) => x.brokerConnectionId === params.connectionId && x.symbol === params.symbol) ?? null
      const qty = p ? Number(p.qty) : 0
      const position = p ? { id: p.id, qty, short: qty < 0, protection: p.protection, coveredQty: Number(p.coveredQty ?? 0),
        stopPrice: p.stopPrice == null ? null : Number(p.stopPrice), planStop: qty < 0 ? null : (state.planStops.get(p.eventId) ?? null), mentalStopAt: p.mentalStopAt ?? null } : null
      const ticket = position ? stopOrderTicket({ ...position, symbol: params.symbol }) : null
      return render({ position, ticket, symbol: params.symbol })
    }
    case 'loss_lock':
      return render({ locked: Boolean(day?.lockedAt), lockReason: day?.lockReason ?? null, realizedPnlCents: day?.realizedPnlCents ?? 0,
        dailyLossLimitCents: profile.dailyLossLimitCents, consecutiveLosses: day?.consecutiveLosses ?? 0, isToday })
    case 'schwab_reconnect': {
      const c = state.schwab.find((x) => x.id === params.connectionId) ?? null
      const same = c && (c.refreshExpiresAt ? new Date(c.refreshExpiresAt).toISOString() : null) === params.refreshExpiresAt
      const s = schwabState(c, now)
      return render({ current: Boolean(same && s.due), expired: s.expired })
    }
    case 'eod_summary':
      if (!day) return null
      return render({ tradesTaken: day.tradesTaken, realizedPnlCents: day.realizedPnlCents, locked: Boolean(day.lockedAt), isToday })
    default:
      return null
  }
}
