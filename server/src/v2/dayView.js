// Read models for the v2 calendar: one trading day, one month. Pure over an injected prisma client.
// Nothing here invents data: absent rows are reported as absent (empty lists, nulls, explicit flags).
import { simulationSession, simulationSessionDateAt, isSimulationTradingDay } from '../execution/simulation/calendar.js'
import { classifyFeed, overallFeedState, UNIVERSE } from './feedState.js'
import { RISK_DEFAULTS } from './risk.js'
import { resolveOrb } from './orbLevels.js'
import { previousSession } from './chart.js'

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
    realizedPnlCents: realized, lossBudgetLeftCents: Math.max(0, p.dailyLossLimitCents - lossUsed),
    tradesTaken, tradesLeft: Math.max(0, p.maxTradesPerDay - tradesTaken),
    consecutiveLosses: day?.consecutiveLosses ?? 0, locked: Boolean(day?.lockedAt), lockReason: day?.lockReason ?? null,
    cooldownUntil: day?.cooldownUntil ?? null,
    usingDefaults: !profile,
  }
}

export async function loadDay(prisma, { userId, session, now = new Date() }) {
  const cal = simulationSession(session)
  const t = now.getTime()
  const marketOpen = Boolean(cal && t >= Date.parse(cal.openAt) && t < Date.parse(cal.closeAt))
  const [instruments, feedRows, predictions, events, profile, day] = await Promise.all([
    prisma.instrument.findMany({ where: { active: true }, orderBy: { displayOrder: 'asc' } }),
    prisma.marketFeedState.findMany({ where: { symbol: { in: [...UNIVERSE] } } }),
    prisma.setupPrediction.findMany({ where: { session }, orderBy: [{ windowStartAt: 'asc' }, { symbol: 'asc' }] }),
    prisma.calendarEvent.findMany({ where: { userId, session }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: { createdAt: 'asc' } }),
    prisma.riskProfile.findUnique({ where: { userId } }),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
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
  const bySymbol = new Map(feedRows.map((r) => [r.symbol, r]))
  const symbols = (instruments.length ? instruments.map((i) => i.symbol) : [...UNIVERSE]).map((symbol) => {
    const row = bySymbol.get(symbol) ?? null
    const { state, ageMs } = classifyFeed(row, t)
    return { symbol, state, ageMs, lastPrice: row?.lastPrice != null ? Number(row.lastPrice) : null,
      lastObservedAt: row?.lastObservedAt ?? null }
  })
  return {
    session, now: now.toISOString(), today: todaySession(now), previousSession: previousSession(session),
    calendar: cal ? { openAt: cal.openAt, closeAt: cal.closeAt, earlyClose: cal.earlyClose } : null,
    marketOpen,
    feed: { overall: overallFeedState(symbols.map((s) => s.state)), symbols },
    plan: { published: predictions.length > 0, predictions },
    events: events.map(({ versions, ...e }) => ({
      ...e, current: versions[0] ?? null,
      alerts: fired.filter((a) => a.eventId === e.id).map((a) => ({ kind: a.kind, price: a.price == null ? null : Number(a.price), firedAt: a.firedAt })),
      fills: fills.filter((f) => f.eventId === e.id).map((f) => ({ id: f.id, side: f.side, price: Number(f.price), qty: f.qty, filledAt: f.filledAt })),
    })),
    risk: riskBudget(profile, day),
  }
}

export async function loadMonth(prisma, { userId, month, now = new Date() }) {
  if (!MONTH_RE.test(month ?? '')) throw Object.assign(new Error('month must be YYYY-MM'), { statusCode: 400 })
  const [y, m] = month.split('-').map(Number)
  if (y < 2020 || y > 2028 || m < 1 || m > 12) throw Object.assign(new Error('month is outside the 2020–2028 calendar'), { statusCode: 400 })
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const first = `${month}-01`
  const last = `${month}-${String(days).padStart(2, '0')}`
  const [events, states, predictions] = await Promise.all([
    prisma.calendarEvent.groupBy({ by: ['session', 'kind'], where: { userId, session: { gte: first, lte: last } }, _count: { _all: true } }),
    prisma.riskDayState.findMany({ where: { userId, session: { gte: first, lte: last } } }),
    prisma.setupPrediction.groupBy({ by: ['session'], where: { session: { gte: first, lte: last } }, _count: { _all: true } }),
  ])
  const today = todaySession(now)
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
    })
  }
  return { month, today, days: out }
}
