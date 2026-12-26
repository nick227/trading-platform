// Read tools for the desk partner. Deterministic, server-side, in dollars, with the derived numbers precomputed
// (distances, R, % of the typical day, shares) so the model quotes instead of calculating. Every read a turn
// uses is kept: number checking accepts only numbers that appear in these reads or in what the user wrote.
import { briefFor, caseAgainst } from '../brief.js'
import { sizeLong } from '../risk.js'
import { clock } from '../explain.js'
import { reviewOf } from '../review.js'
import { sellByAt } from '../suggestions.js'

const r2 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100)
const pct = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 1000) / 10)
const dollars = (cents) => (cents == null ? null : Math.round(cents) / 100)
import { SETUP_NAMES as SETUP } from '../copyTokens.js'
export const ETFS = new Set(['SPY', 'QQQ', 'IWM'])

function predictionOf(day, id) {
  const p = day?.plan?.predictions?.find((x) => x.id === id)
  if (p) return { prediction: p, event: (day.events ?? []).find((e) => e.predictionId === p.id) ?? null }
  const e = (day?.events ?? []).find((x) => x.id === id)
  if (e) return { prediction: day.plan?.predictions?.find((x) => x.id === e.predictionId) ?? null, event: e }
  return null
}

function typicalOf(day, b) {
  const pid = b.kind === 'idea' ? b.id : (day?.events ?? []).find((e) => e.id === b.id)?.predictionId
  return day?.plan?.predictions?.find((p) => p.id === pid)?.staticLevels?.typicalRange ?? null
}

export function readDeskBrief(day) {
  const r = day?.risk ?? {}
  const sellBy = sellByAt(day)
  const planned = new Set((day?.events ?? []).map((e) => e.predictionId).filter(Boolean))
  const row = (b, state) => ({
    id: b.id, symbol: b.symbol, setup: SETUP[b.setupId] ?? 'My plan', state,
    window_ct: b.window.start ? `${clock(b.window.start)}–${clock(b.window.end)}` : null,
    entry: r2(b.levels.entry), stop: r2(b.levels.stop), goal: r2(b.levels.goal),
    typical_range: r2(typicalOf(day, b)),
    cautions: b.caseAgainst.filter((c) => c.level !== 'note').map((c) => c.key),
  })
  return {
    session: day?.session, now_ct: day?.now ? clock(day.now) : null, market_open: Boolean(day?.marketOpen),
    feed: day?.feed?.overall ?? null,
    // No daily limits: the risk style only suggests an amount per trade and a number of trades; the user decides.
    budget: {
      risk_per_trade: dollars(r.riskPerTradeCents), suggested_trades_per_day: r.maxTradesPerDay ?? null,
      realized_today: dollars(r.realizedPnlCents), trades_taken: r.tradesTaken ?? 0,
      close_out_ct: sellBy ? clock(sellBy) : null,
    },
    ideas: (day?.plan?.predictions ?? []).filter((p) => !planned.has(p.id)).map((p) => row(briefFor(day, { prediction: p }), 'idea')),
    // Each trade says whether it is simulated (practice) or real, so Partner never calls a simulated result real.
    trades: (day?.events ?? []).filter((e) => e.kind === 'trade' && e.current).map((e) => ({
      ...row(briefFor(day, { event: e }), e.state),
      environment: e.facets?.environment ?? (e.current?.mode === 'practice' ? 'simulated' : 'none'),
      ...(e.practice ? { simulated: { status: e.practice.status, entry: r2(e.practice.entryPrice), exit: r2(e.practice.exitPrice), exit_reason: e.practice.exitReason, result: e.practice.pnlCents == null ? null : dollars(e.practice.pnlCents) } } : {}),
    })),
    // Personal items: reminders and price alerts (no plan, no trade).
    items: (day?.events ?? []).filter((e) => (e.kind === 'reminder' || e.kind === 'alert') && e.state !== 'cancelled').map((e) => ({
      id: e.id, type: e.kind === 'alert' ? 'price_alert' : 'reminder', symbol: e.symbol ?? null, note: e.title ?? null, state: e.state,
      at_ct: e.current?.windowStartAt ? clock(e.current.windowStartAt) : null,
      ...(e.kind === 'alert' ? { price: r2(e.current?.entryPrice), direction: e.current?.side ?? 'above' } : {}),
    })),
  }
}

export function readIdea(day, id) {
  const found = predictionOf(day, id)
  if (!found) return { error: `No idea or trade with id ${id} today` }
  const b = briefFor(day, found)
  const p = found.prediction
  const lv = p?.staticLevels ?? {}
  const typical = Number(lv.typicalRange) || null
  const { entry, stop, goal } = b.levels
  const last = day?.feed?.symbols?.find((s) => s.symbol === b.symbol)?.lastPrice ?? null
  const ev = p?.evidence
  return {
    id: b.id, symbol: b.symbol, setup: SETUP[b.setupId] ?? 'My plan', state: found.event?.state ?? 'idea',
    window_ct: b.window.start ? `${clock(b.window.start)}–${clock(b.window.end)}` : null,
    levels: { entry: r2(entry), stop: r2(stop), goal: r2(goal), level_known: entry != null },
    previous_day: { high: r2(lv.prevHigh), low: r2(lv.prevLow), close: r2(lv.prevClose) },
    typical_day: { range: r2(typical), sessions: lv.typicalSessions ?? null },
    derived: entry != null && stop != null ? {
      risk_per_share: r2(entry - stop), reward_per_share: goal != null ? r2(goal - entry) : null,
      goal_pct_of_typical_day: typical && goal != null ? pct((goal - entry) / typical) : null,
      stop_pct_of_typical_day: typical ? pct((entry - stop) / typical) : null,
      entry_above_prev_close: lv.prevClose != null ? r2(entry - lv.prevClose) : null,
      last_price: r2(last), last_to_entry: last != null ? r2(entry - last) : null,
    } : null,
    sizing: entry != null && stop != null ? sizeOut(sizeLong({ entry, stop, goal, riskCents: day?.risk?.riskPerTradeCents ?? 10_000 })) : null,
    rule: b.origin.rule, origin: b.origin.text,
    record: ev ? {
      verdict: ev.verdict ?? null,
      backtest: ev.backtest ? { tries: ev.backtest.n, avg_r_per_trade: r2(ev.backtest.avg_r), hit_rate_pct: pct(ev.backtest.hit_rate), worst_losing_streak: ev.backtest.worst_streak ?? null } : null,
      live: ev.forward ? { tries: ev.forward.n, hit_rate_pct: pct(ev.forward.hit_rate) } : null,
      breakeven_hit_rate_pct: ev.forward?.baseline != null ? pct(ev.forward.baseline) : null,
    } : null,
    case_against: caseAgainst(day, found).map((c) => ({ level: c.level, source: c.source, text: c.text })),
    ...(found.event ? { your_trade: tradeResult(found.event) } : {}),
  }
}

/** The user's own reported trade on this block, for a debrief: fills, result, slippage and the check-in. */
function tradeResult(event) {
  const rv = reviewOf(event)
  if (!rv) return null
  const s = rv.slippage
  return {
    shares: rv.qty, bought: r2(rv.buy), sold: r2(rv.sell), closed: rv.closed, pnl_dollars: dollars(rv.pnlCents), r_multiple: rv.r,
    entry_slippage_per_share: s.entry?.perShare ?? null, exit: s.exitKind, exit_slippage_per_share: s.exit?.perShare ?? null,
    planned_stop: r2(rv.planned.riskStop), stop_at_exit: r2(rv.planned.stop), check_in: rv.checkIn, note: rv.note,
  }
}

function sizeOut(s) {
  return { ok: s.ok, shares: s.qty, risk_dollars: dollars(s.riskCents), reward_dollars: dollars(s.rewardCents),
    cost_dollars: dollars(s.notionalCents), problems: s.reasons }
}

/** Re-sizes a proposed change with the same risk.js math the server applies. */
export function readSizeCheck(day, { entry, stop, goal, idea_id: id = null }) {
  const p = id ? predictionOf(day, id)?.prediction : null
  const typical = Number(p?.staticLevels?.typicalRange) || null
  const s = sizeLong({ entry, stop, goal, riskCents: day?.risk?.riskPerTradeCents ?? 10_000 })
  return {
    entry: r2(entry), stop: r2(stop), goal: r2(goal), ...sizeOut(s),
    risk_per_share: entry != null && stop != null ? r2(entry - stop) : null,
    reward_per_share: entry != null && goal != null ? r2(goal - entry) : null,
    r_multiple: entry != null && stop != null && goal != null && entry > stop ? r2((goal - entry) / (entry - stop)) : null,
    goal_pct_of_typical_day: typical && goal != null && entry != null ? pct((goal - entry) / typical) : null,
    fits_rules: s.ok && s.riskCents <= (day?.risk?.riskPerTradeCents ?? 10_000),
  }
}

/** How often the range held: backtest and live (forward) kept apart, never merged. */
function reliabilityOf(rel) {
  const hist = (rel?.historicalSimulation ?? []).find((x) => x.horizonSessions === 5)
  const fwd = (rel?.forward ?? []).find((x) => x.horizonSessions === 5)
  if (!hist && !fwd) return null
  const short = fwd && /insufficient/.test(String(fwd.status ?? ''))
  return {
    scope: 'pooled across stocks, not this stock alone', target: { held_80pct_range_pct: 80, held_50pct_range_pct: 50 },
    backtest: hist ? { held_80pct_range_pct: pct(hist.coverage80), held_50pct_range_pct: pct(hist.coverage50), tests: hist.n } : null,
    live: fwd ? {
      held_80pct_range_pct: pct(fwd.coverage80), held_50pct_range_pct: pct(fwd.coverage50), forecasts: fwd.n, forecast_dates: fwd.forecastDates ?? null,
      note: short ? `Too few forecast dates to judge yet (${fwd.forecastDates} so far; Alpha Engine needs 20). Treat as early.` : null,
    } : null,
  }
}

/** SPY / QQQ / IWM: past 5-session moves from daily closes, labelled as history so it can't pass for a forecast. */
function pastMovesOf(m) {
  if (!m) return null
  return {
    label: 'History, not a forecast',
    sessions: `${m.first_session} to ${m.last_session}`,
    within_pct_4_of_5_windows: pct(m.within_80pct_of_windows), within_pct_half_of_windows: pct(m.within_50pct_of_windows),
    dollars_at_last_close_4_of_5: r2(m.within_80pct_of_windows * m.last_close), dollars_at_last_close_half: r2(m.within_50pct_of_windows * m.last_close),
    largest_drop_pct: pct(m.largest_drop), largest_rise_pct: pct(m.largest_rise),
    windows: m.windows, independent_windows: m.independent_windows, last_close: r2(m.last_close),
    note: 'Measured close-to-close moves over every 5-session window (windows overlap). Says how far it has moved, not how far it will, nor which way.',
  }
}

/** Alpha Engine's bigger picture for one stock (price_range/v2 + regime + volatility), trimmed. ETFs get measured
 * past 5-session moves instead: Alpha Engine's ETF range is a shadow method and may not be served. */
export async function readAeContext(symbol, { session, fetchContext, fetchPastMoves = null }) {
  try {
    const c = await fetchContext(symbol, session)
    const h5 = c?.priceRange?.horizons?.['5']
    const vol = c?.marketState?.interpretations?.volatilityLevel
    let moves = null
    if (!h5 && ETFS.has(symbol) && fetchPastMoves) {
      try { moves = pastMovesOf(await fetchPastMoves(symbol, session)) } catch { moves = null }
    }
    return {
      symbol, as_of_session: c?.asOfSession ?? null, close: r2(c?.priceRange?.close ?? c?.regime?.close),
      range_5_sessions: h5 ? {
        likely_50pct: [r2(h5.lower50), r2(h5.upper50)], likely_80pct: [r2(h5.lower80), r2(h5.upper80)],
        width_80pct_of_price_pct: pct(h5.width80Pct),
      } : null,
      range_note: h5 ? 'Ranges describe the size of likely moves over 5 sessions, not their direction.'
        : ETFS.has(symbol) ? (moves
          ? 'Alpha Engine has no forecast range for ETFs; past_5_session_moves is measured history instead. Call it history, not a forecast.'
          : 'Alpha Engine has no production range for ETFs (SPY, QQQ, IWM), and past moves couldn’t be measured right now.')
          : 'No range available.',
      past_5_session_moves: moves,
      range_reliability: h5 ? reliabilityOf(c?.rangeReliability) : null,
      trend_regime: c?.regime ? { label: c.regime.regime, sma20: r2(c.regime.sma20), sma200: r2(c.regime.sma200) } : null,
      market_volatility: c?.marketState ? { vix: r2(c.marketState.vixClose), state: vol?.state ?? null } : null,
      direction_signal: c?.directionalSignal?.status === 'none_validated' ? 'none validated — Alpha Engine has no tested way to call direction' : (c?.directionalSignal?.status ?? null),
    }
  } catch (err) {
    return { symbol, error: 'Alpha Engine context unavailable right now' }
  }
}

export async function readNews(symbol, { fetchNews }) {
  try {
    const n = await fetchNews(symbol)
    return { symbol, window_hours: 48, headlines: n.items.slice(0, 6).map((x) => ({ at_ct: clock(x.publishedAt), date: x.publishedAt.slice(0, 10), source: x.source, headline: x.headline })) }
  } catch {
    return { symbol, error: 'News unavailable right now' }
  }
}

export function readEarnings(day, symbol) {
  if (!day?.earnings) return { symbol, error: 'Earnings dates couldn’t be checked' }
  if (ETFS.has(symbol)) return { symbol, note: 'ETFs have no earnings' }
  const items = day.earnings.items.filter((e) => e.symbol === symbol)
  return { symbol, upcoming_or_recent: items.map((e) => e.date), time_of_day: 'not given by the source' }
}
