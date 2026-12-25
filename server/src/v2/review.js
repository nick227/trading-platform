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
export function slippageOf({ entry, stop, goal, buy, sell, qty, riskPerShare, sells = null }) {
  const out = { entry: null, exit: null, exitKind: null }
  if (entry != null && buy != null) {
    const per = r2(buy - entry)
    out.entry = { planned: entry, actual: r2(buy), perShare: per, cents: cents((buy - entry) * qty) }
  }
  // Scale-outs: each sale is judged against its own planned line (get-out or goal); sales by hand have none.
  // The trade's exit kind is the last sale's.
  const sales = sells ?? (sell != null ? [{ qty, price: sell }] : [])
  if (sales.length) {
    out.exitKind = exitKind({ sell: sales.at(-1).price, stop, goal, riskPerShare })
    const judged = sales.map((x) => {
      const kind = exitKind({ sell: x.price, stop, goal, riskPerShare })
      return { ...x, planned: kind === 'stop' ? stop : kind === 'goal' ? goal : null }
    }).filter((x) => x.planned != null)
    if (judged.length) {
      const shares = judged.reduce((a, x) => a + x.qty, 0)
      const costDollars = judged.reduce((a, x) => a + (x.planned - x.price) * x.qty, 0)
      const lines = new Set(judged.map((x) => x.planned))
      out.exit = {
        planned: lines.size === 1 ? judged[0].planned : null,
        actual: r2(judged.reduce((a, x) => a + x.price * x.qty, 0) / shares),
        perShare: r2(costDollars / shares), cents: cents(costDollars), shares,
      }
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
    openQty: pos.openQty, soldQty: pos.soldQty, realizedCents: pos.realizedCents,
    planned: { entry, stop, goal, riskStop, riskPerShare: r2(riskPerShare) },
    slippage: slippageOf({ entry, stop, goal, buy: pos.buy, sell: pos.sell, qty: pos.qty, riskPerShare, sells: pos.sells }),
    sales: pos.sells.map((x) => ({ qty: x.qty, price: x.price, at: x.filledAt, kind: exitKind({ sell: x.price, stop, goal, riskPerShare }) })),
    excursions: during ? excursions({ bars: during, buy: pos.buy, sell: pos.sell, qty: pos.qty, riskPerShare }) : null,
    checkIn: event.checkIn ?? null, note: event.checkInNote ?? null,
  }
}

export const AFTER_EXIT_MINUTES = 30

/**
 * What the price did after the sale: the high and low in the next 30 minutes and the session close, each against
 * the sell price, in dollars on the shares sold. `bars` are the whole session's 1-minute bars. Facts only: a run
 * after the exit is not a mistake, a drop after it is not a win.
 */
export function afterExit({ bars, sell, soldAt, qty, minutes = AFTER_EXIT_MINUTES }) {
  if (!bars?.length || sell == null || !soldAt) return null
  const from = Math.floor(Date.parse(soldAt) / 60_000) * 60_000 + 60_000 // the minute after the sale's minute
  const to = from + minutes * 60_000
  const next = bars.filter((b) => { const t = Date.parse(b.t); return t >= from && t < to })
  const last = bars.at(-1)
  const close = Date.parse(last.t) >= from ? Number(last.c) : null // sold in the last minute: no close after it
  if (!next.length && close == null) return null
  const hi = next.length ? Math.max(...next.map((b) => Number(b.h))) : null
  const lo = next.length ? Math.min(...next.map((b) => Number(b.l))) : null
  const vs = (px) => (px == null ? null : { price: r2(px), perShare: r2(px - sell), cents: cents((px - sell) * qty) })
  return { sell, minutes: next.length, high: vs(hi), low: vs(lo), close: vs(close) }
}

const signed = (c) => `${c >= 0 ? '+' : '−'}$${(Math.abs(c) / 100).toFixed(2)}`
const usd = (v) => `$${Number(v).toFixed(2)}`

/** One plain line per trade for the evening review and the next morning's recap. */
export function tradeLine(rv, after = null) {
  if (!rv) return null
  const parts = [`${rv.symbol} ${rv.closed ? signed(rv.pnlCents) : 'still open'}`]
  const s = rv.slippage
  if (s.entry && s.entry.perShare !== 0) parts.push(`entry ${s.entry.perShare > 0 ? 'cost' : 'saved'} ${usd(Math.abs(s.entry.perShare))}/share`)
  if (rv.closed) parts.push(s.exitKind === 'stop' ? 'sold at the stop' : s.exitKind === 'goal' ? 'sold at the target' : 'exit by hand')
  if (after?.high && after.high.perShare > 0) parts.push(`ran ${usd(after.high.perShare)} more within ${after.minutes} min after you sold`)
  else if (after?.low && after.low.perShare < 0) parts.push(`fell ${usd(Math.abs(after.low.perShare))} within ${after.minutes} min after you sold`)
  return parts.join(' · ')
}

/** reviewOf + afterExit + the one-line summary, for the rituals. */
export function tradeDigest(event, { bars = null } = {}) {
  const rv = reviewOf(event, { bars })
  if (!rv) return null
  // After the last sale, against that sale's price, on the shares it sold.
  const last = rv.sales.at(-1)
  const after = rv.closed && last ? afterExit({ bars, sell: last.price, soldAt: last.at, qty: last.qty }) : null
  return {
    id: event.id, symbol: rv.symbol, qty: rv.qty, buy: rv.buy, sell: rv.sell, closed: rv.closed, pnlCents: rv.pnlCents, r: rv.r,
    planned: rv.planned, slippage: rv.slippage, sales: rv.sales, excursions: rv.excursions, afterExit: after,
    checkIn: rv.checkIn, note: rv.note, line: tradeLine(rv, after),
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
