// Post-trade review (L2), shared by the Review drawer and Ask AI's debrief. Pure: the caller passes the block,
// its fills and (for MFE/MAE) the 1-minute bars. Long-only. Everything is measured from what the user reported
// and recorded prices; nothing here judges the setup.
import { positionOf } from './explain.js'

const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100)
const cents = (dollars) => Math.round(dollars * 100)

/**
 * How the exit happened, by distance to the plan's lines: at the get-out, at the goal, or by hand in between.
 * Tolerance: 15% of the planned risk per share, at least 2¢.
 */
export function exitKind({ sell, stop, goal, riskPerShare }) {
  const tol = Math.max(0.02, (riskPerShare ?? 0) * 0.15)
  if (stop != null && sell <= stop + tol) return 'stop'
  if (goal != null && sell >= goal - tol) return 'goal'
  return 'manual'
}

/**
 * Planned vs actual, per share and in dollars. Positive cost = worse than planned (paid more on the way in, got
 * less on the way out). An exit by hand has no planned price, so it has no exit slippage.
 */
export function slippageOf({ entry, stop, goal, buy, sell, qty, riskPerShare }) {
  const out = { entry: null, exit: null, exitKind: null }
  if (entry != null && buy != null) {
    const per = r2(buy - entry)
    out.entry = { planned: entry, actual: buy, perShare: per, cents: cents(per * qty) }
  }
  if (sell != null) {
    const kind = exitKind({ sell, stop, goal, riskPerShare })
    out.exitKind = kind
    const planned = kind === 'stop' ? stop : kind === 'goal' ? goal : null
    if (planned != null) {
      const per = r2(planned - sell)
      out.exit = { planned, actual: sell, perShare: per, cents: cents(per * qty) }
    }
  }
  return out
}

/** The 1-minute bars that overlap the time the trade was open (the buy's minute through the sale's minute). */
export function barsDuring(bars, boughtAt, soldAt) {
  const from = Math.floor(Date.parse(boughtAt) / 60_000) * 60_000
  const to = soldAt ? Date.parse(soldAt) : Infinity
  return (bars ?? []).filter((b) => { const t = Date.parse(b.t); return t >= from && t <= to })
}

/**
 * MFE / MAE: the best and worst prices reached while the trade was open, against the buy. `captured` is the share
 * of the best move the exit kept (can be negative); `gaveBack` is how much of it was handed back.
 */
export function excursions({ bars, buy, sell = null, qty, riskPerShare = null }) {
  if (!bars?.length || buy == null) return null
  const hi = Math.max(...bars.map((b) => Number(b.h)))
  const lo = Math.min(...bars.map((b) => Number(b.l)))
  const mfe = r2(Math.max(0, hi - buy))
  const mae = r2(Math.max(0, buy - lo))
  const inR = (v) => (riskPerShare > 0 ? r2(v / riskPerShare) : null)
  const kept = sell != null ? sell - buy : null
  return {
    best: r2(hi), worst: r2(lo), minutes: bars.length,
    mfe: { perShare: mfe, cents: cents(mfe * qty), r: inR(mfe) },
    mae: { perShare: mae, cents: cents(mae * qty), r: inR(mae) },
    captured: kept != null && mfe > 0 ? Math.round((kept / mfe) * 100) / 100 : null,
    gaveBack: kept != null && mfe > 0 ? { perShare: r2(mfe - kept), cents: cents((mfe - kept) * qty) } : null,
  }
}

/** The whole review for a closed (or still open) block. `bars` optional — without them MFE/MAE are null. */
export function reviewOf(event, { bars = null } = {}) {
  const v = event?.current
  if (!v) return null
  const entry = v.entryPrice != null ? Number(v.entryPrice) : null
  const stop = v.stopPrice != null ? Number(v.stopPrice) : null
  const goal = v.goalPrice != null ? Number(v.goalPrice) : null
  const riskStop = v.sizingInputs?.riskStop != null ? Number(v.sizingInputs.riskStop) : stop
  const riskPerShare = entry != null && riskStop != null && entry > riskStop ? entry - riskStop : null
  const pos = positionOf(event.fills ?? [], entry, riskStop)
  if (!pos) return null
  const during = bars ? barsDuring(bars, pos.boughtAt, pos.soldAt) : null
  return {
    symbol: event.symbol, qty: pos.qty, buy: pos.buy, sell: pos.sell, boughtAt: pos.boughtAt, soldAt: pos.soldAt,
    closed: pos.sell != null, pnlCents: pos.pnlCents, r: pos.r != null ? r2(pos.r) : null,
    planned: { entry, stop, goal, riskStop, riskPerShare: r2(riskPerShare) },
    slippage: slippageOf({ entry, stop, goal, buy: pos.buy, sell: pos.sell, qty: pos.qty, riskPerShare }),
    excursions: during ? excursions({ bars: during, buy: pos.buy, sell: pos.sell, qty: pos.qty, riskPerShare }) : null,
    checkIn: event.checkIn ?? null, note: event.checkInNote ?? null,
  }
}

const CHECK_IN_LABEL = { followed: 'Followed', late: 'Late', moved_stop: 'Moved stop', other: 'Other' }

/** The stamp a closed block wears on the Schedule: "+1.2R · Followed", "−$40 · Late", or "+0.8R · Check in". */
export function scheduleStamp(event) {
  const rv = reviewOf(event)
  if (!rv?.closed) return null
  const result = rv.r != null ? `${rv.r >= 0 ? '+' : '−'}${Math.abs(rv.r).toFixed(1)}R` : `${rv.pnlCents >= 0 ? '+' : '−'}$${(Math.abs(rv.pnlCents) / 100).toFixed(0)}`
  return { text: `${result} · ${CHECK_IN_LABEL[rv.checkIn] ?? 'Check in'}`, tone: rv.pnlCents > 0 ? 'up' : rv.pnlCents < 0 ? 'down' : 'flat', needsCheckIn: !rv.checkIn }
}
