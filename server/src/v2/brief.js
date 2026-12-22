// The desk brief: one read of the day that the calendar, the Decision Sheet and (later) Ask AI all use.
// Pure functions over the day payload from loadDay. The app imports them directly, and the server's
// deskBrief() runs the same functions, so both sides say the same thing by construction.
import { explainBlock, evidenceLine, money, price, previousDayName, clock } from './explain.js'
import { macroOverlaps } from './macro.js'
import { zoneShortLabel, zoneMinutesLabel, formatWhen } from './displayTime.js'

const SETUP_NAMES = { orb: 'Morning Breakout', pd_reclaim: "Back Above Yesterday's High", vwap_reclaim: "Back Above Today's Avg Price" }
const setupName = (id) => SETUP_NAMES[id] ?? 'Idea'
const n = (v) => (v == null || v === '' ? null : Number(v))
const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
const dayLabel = (iso) => DAY.format(new Date(`${iso}T12:00:00Z`))
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000)
const pct = (x) => `${Math.round(x * 100)}%`

/**
 * Thresholds, fixed in advance and stated in the copy. They flag what deserves a second look; none of them
 * has been backtested as a filter, so the sheet calls them cautions, not reasons the trade will fail.
 */
export const CAUTION_RULES = Object.freeze({
  goalStretch: 0.6, // goal − entry above 60% of the typical day
  extendedEntry: 0.5, // entry − previous close above 50% of the typical day
  tightStop: 0.15, // entry − stop below 15% of the typical day
  gap: 0.4, // |open − previous close| above 40% of the typical day
  earningsAheadDays: 3, // calendar days
  earningsBehindDays: 3,
  journalMin: 3, // your own trades on this setup before we comment
})

/** Engine input for an idea or a planned trade. `measured` adds chart levels in the Decision Sheet. */
export function engineInput(day, { prediction = null, event = null, measured = {}, levels = null } = {}) {
  const p = prediction ?? (event?.predictionId ? day?.plan?.predictions?.find((x) => x.id === event.predictionId) : null) ?? null
  const v = event?.current ?? null
  const lv = levels ?? (v && v.entryPrice != null ? { entry: v.entryPrice, stop: v.stopPrice, goal: v.goalPrice } : (p?.resolved ?? p?.rules ?? {}))
  const symbol = event?.symbol ?? p?.symbol
  const feed = day?.feed?.symbols?.find((s) => s.symbol === symbol)
  const liveToday = day?.session === day?.today
  return {
    symbol, setupId: p?.setupId ?? null, kind: event ? 'trade' : 'idea', state: event?.state ?? 'idea',
    session: day?.session, previousSession: day?.previousSession,
    entry: lv.entry, stop: lv.stop, goal: lv.goal, riskStop: v?.sizingInputs?.riskStop ?? null, triggerMode: v?.triggerMode ?? 'cross',
    windowStartAt: (v ?? p).windowStartAt, windowEndAt: (v ?? p).windowEndAt, now: day?.now,
    // A placed block keeps the risk it was sized with (a Long Shot's cap, or the risk before a later change to the limit).
    riskCents: v?.sizingInputs?.riskCents ?? day?.risk?.riskPerTradeCents ?? 10_000,
    live: liveToday && feed ? { state: feed.state, price: feed.lastPrice } : null,
    alerts: event?.alerts ?? [], skipReason: event?.skipReason ?? null, fills: event?.fills ?? [], checkIn: event?.checkIn ?? null,
    measured: { previousHigh: p?.staticLevels?.prevHigh ?? null, ...measured },
    openAt: day?.calendar?.openAt, closeAt: day?.calendar?.closeAt, earlyClose: day?.calendar?.earlyClose, marketOpen: liveToday && day?.marketOpen,
  }
}

const ORIGIN_TEXT = {
  price_level: 'From the Idea Lab · Price Level — a plain level from yesterday’s or this morning’s bars. No test record.',
  past_days: 'From the Idea Lab · Past Days — similar sessions from the last year of bars. Past days are examples, not a forecast.',
  long_shot: 'From the Idea Lab · Long Shot — an untested idea, capped at $25 risk and kept to practice.',
}

/** Where an idea comes from, in one line, plus the exact rule when Alpha Engine published one. */
export function originOf(day, { prediction = null, event = null } = {}) {
  const p = prediction ?? (event?.predictionId ? day?.plan?.predictions?.find((x) => x.id === event.predictionId) : null) ?? null
  if (!p && event?.originTier && ORIGIN_TEXT[event.originTier]) return { kind: event.originTier, text: ORIGIN_TEXT[event.originTier], rule: null }
  if (!p) return { kind: 'user', text: 'Your own plan — CadenceDesk only checks the prices and the risk.', rule: null }
  const published = p.publishedAt ? new Date(p.publishedAt) : null
  const when = published
    ? `${formatWhen(published)} ${zoneShortLabel()}`
    : null
  const edited = event?.current && event.current.version > 1 ? ' You changed it after planning.' : ''
  return {
    kind: 'alpha_engine',
    text: `Alpha Engine’s practice menu — the same ${setupName(p.setupId)} rule on SPY, QQQ and NVDA every day, fixed in advance${when ? `, published ${when}` : ''}. Not picked because it worked recently.${edited}`,
    rule: ruleText(p),
  }
}

/** The exact rule in plain words, from the published spec. */
export function ruleText(p) {
  const prevHigh = n(p?.staticLevels?.prevHigh)
  const typical = n(p?.staticLevels?.typicalRange)
  switch (p?.setupId) {
    case 'orb': return [
      `Opening range = the highest and lowest prices from ${zoneMinutesLabel(510)} to ${zoneMinutesLabel(515)} ${zoneShortLabel()}.`,
      `Buy if the price trades 1¢ above that high before ${zoneMinutesLabel(570)} ${zoneShortLabel()}.`,
      'Get out 1¢ below that low. Goal = buy price + 2 × the risk.',
    ]
    case 'pd_reclaim': return [
      `Buy if the price trades 1¢ above the previous day’s high${prevHigh != null ? ` (${price(prevHigh)} + 1¢)` : ''} between ${zoneMinutesLabel(540)} and ${zoneMinutesLabel(810)} ${zoneShortLabel()}.`,
      `Get out a quarter of a typical day below the buy${typical != null ? ` (${price(typical / 4)} below)` : ''}. Goal = buy price + 2 × the risk.`,
    ]
    case 'vwap_reclaim': return [
      `Between ${zoneMinutesLabel(540)} and ${zoneMinutesLabel(810)} ${zoneShortLabel()}, after a 1-minute close below today’s average price, buy at the first 1-minute close back above it.`,
      'Get out a quarter of a typical day below the buy. Goal = buy price + 2 × the risk.',
    ]
    default: return null
  }
}

/**
 * Measured cautions for one idea or trade. Each item: { key, level: 'high' | 'watch' | 'note', text, source }.
 * Sources: measured (prices), earnings (Alpha Engine via FMP), budget (your limits), journal (your fills), record.
 */
export function caseAgainst(day, { prediction = null, event = null, levels = null } = {}) {
  const input = engineInput(day, { prediction, event, levels })
  const p = prediction ?? (event?.predictionId ? day?.plan?.predictions?.find((x) => x.id === event.predictionId) : null) ?? null
  const { symbol, session } = input
  const entry = n(input.entry); const stop = n(input.stop); const goal = n(input.goal)
  const lv = p?.staticLevels ?? {}
  const typical = n(lv.typicalRange); const prevClose = n(lv.prevClose)
  const prevName = previousDayName(session, day?.previousSession)
  const out = []
  const add = (key, level, text, source) => out.push({ key, level, text, source })

  // Earnings (unknown is said plainly, never treated as "none").
  const known = day?.earnings
  if (!known) add('earnings_unknown', 'note', 'Earnings dates couldn’t be checked just now.', 'earnings')
  else {
    for (const e of known.items.filter((x) => x.symbol === symbol)) {
      const d = daysBetween(session, e.date)
      if (d === 0) add('earnings_today', 'high', `${symbol} reports earnings today (${dayLabel(e.date)}; time of day not given) — prices can jump either way.`, 'earnings')
      else if (d > 0 && d <= CAUTION_RULES.earningsAheadDays) add('earnings_soon', 'watch', `${symbol} reports earnings ${dayLabel(e.date)}, ${d} day${d === 1 ? '' : 's'} away — moves before a report are often nervous.`, 'earnings')
      else if (d < 0 && -d <= CAUTION_RULES.earningsBehindDays) add('earnings_recent', 'watch', `${symbol} reported earnings ${dayLabel(e.date)} — days right after a report swing wider than usual.`, 'earnings')
    }
  }

  // Scheduled releases (L4): stated, not forecast.
  for (const m of macroOverlaps(day?.macro?.items, input.windowStartAt, input.windowEndAt)) {
    add('macro', 'watch', `${m.label} is scheduled at ${clock(m.at)} ${zoneShortLabel()}, inside this window.`, 'macro')
  }
  for (const m of (day?.macro?.items ?? []).filter((x) => x.allDay)) add('macro_day', 'note', `Today is ${m.label.toLowerCase()}.`, 'macro')

  if (typical) {
    const typ = `${symbol}’s typical day (${price(typical)} high-to-low${lv.typicalSessions ? ` over ${lv.typicalSessions} sessions` : ''})`
    if (entry != null && goal != null && (goal - entry) / typical > CAUTION_RULES.goalStretch) {
      add('goal_stretch', 'watch', `The goal needs a ${price(goal - entry)} rise after buying — ${pct((goal - entry) / typical)} of ${typ}.`, 'measured')
    }
    if (entry != null && prevClose != null && (entry - prevClose) / typical > CAUTION_RULES.extendedEntry) {
      add('extended_entry', 'watch', `The buy price is ${price(entry - prevClose)} above ${prevName} close — ${pct((entry - prevClose) / typical)} of a typical day already used.`, 'measured')
    }
    if (entry != null && stop != null && entry > stop && (entry - stop) / typical < CAUTION_RULES.tightStop) {
      add('tight_stop', 'watch', `The get-out is only ${price(entry - stop)} below the buy — ${pct((entry - stop) / typical)} of a typical day, so ordinary wiggles can reach it.`, 'measured')
    }
    const open = n(day?.opens?.[symbol])
    if (open != null && prevClose != null && Math.abs(open - prevClose) / typical > CAUTION_RULES.gap) {
      const up = open > prevClose
      add('gap', 'watch', `${symbol} opened ${price(Math.abs(open - prevClose))} ${up ? 'above' : 'below'} ${prevName} close (${pct(Math.abs(open - prevClose) / typical)} of a typical day)${up ? ' — big gaps up often give some back' : ''}.`, 'measured')
    }
  }

  // Your limits today (only for something not yet taken).
  const r = day?.risk
  const open = !event || ['planned', 'watching'].includes(event.state)
  if (r && open) {
    if (r.locked || r.tradesLeft === 0) add('no_trades_left', 'high', 'No trades left today — this one can only be watched.', 'budget')
    else {
      if (r.lossBudgetLeftCents < r.riskPerTradeCents) add('budget_thin', 'high', `Only ${money(r.lossBudgetLeftCents)} of today’s loss budget is left — less than one trade’s risk (${money(r.riskPerTradeCents)}).`, 'budget')
      if (r.tradesLeft === 1) add('last_trade', 'watch', 'This would be your last trade today.', 'budget')
    }
  }

  // Your own record on this setup.
  const mine = (day?.journal ?? []).filter((t) => p && t.setupId === p.setupId)
  if (mine.length >= CAUTION_RULES.journalMin) {
    const losses = mine.filter((t) => t.pnlCents < 0)
    const total = mine.reduce((s, t) => s + t.pnlCents, 0)
    if (losses.length * 3 >= mine.length * 2) {
      add('journal_losses', 'watch', `You lost on ${losses.length} of your last ${mine.length} ${setupName(p.setupId)} trades (${money(total, { signed: true })} in total).`, 'journal')
    }
  }
  const recent = (day?.journal ?? []).slice(-5)
  const moved = recent.filter((t) => t.checkIn === 'moved_stop').length
  if (moved >= 2) add('moved_stops', 'watch', `You moved your stop on ${moved} of your last ${recent.length} trades — decide now where you’ll get out.`, 'journal')

  // The setup's own record, last and plain.
  if (p?.evidence?.verdict === 'no_proven_edge') add('no_edge', 'note', evidenceLine(p.evidence), 'record')
  const order = { high: 0, watch: 1, note: 2 }
  return out.sort((a, b) => order[a.level] - order[b.level])
}

/** Everything about one idea or trade, worded once. */
export function briefFor(day, { prediction = null, event = null } = {}) {
  const input = engineInput(day, { prediction, event })
  return {
    id: event?.id ?? prediction?.id, kind: event ? 'trade' : 'idea', symbol: input.symbol, setupId: input.setupId,
    levels: { entry: n(input.entry), stop: n(input.stop), goal: n(input.goal) },
    window: { start: input.windowStartAt, end: input.windowEndAt },
    copy: explainBlock(input), origin: originOf(day, { prediction, event }), caseAgainst: caseAgainst(day, { prediction, event }),
    evidence: (prediction ?? day?.plan?.predictions?.find((x) => x.id === event?.predictionId))?.evidence ?? null,
  }
}

/** The day, for anything that reads it whole (the Ask AI desk view later). */
export function deskBriefFromDay(day) {
  const planned = new Set((day?.events ?? []).map((e) => e.predictionId).filter(Boolean))
  return {
    session: day?.session, now: day?.now, marketOpen: day?.marketOpen, feed: day?.feed?.overall ?? null,
    budget: day?.risk ?? null, earnings: day?.earnings ?? null,
    ideas: (day?.plan?.predictions ?? []).filter((p) => !planned.has(p.id)).map((p) => briefFor(day, { prediction: p })),
    trades: (day?.events ?? []).filter((e) => e.kind === 'trade' && e.current).map((e) => briefFor(day, { event: e })),
    journal: day?.journal ?? [],
  }
}
