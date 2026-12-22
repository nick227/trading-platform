// Live chart model (L1): pure geometry for the full-width chart, so scaling, the right-axis price pills and the
// off-screen markers can be tested without a browser. Prices are IEX today (live) and SIP history.
import { aggregate, expectedPath } from './expectedPath.js'

export const PAD = Object.freeze({ left: 8, right: 132, top: 14, bottom: 26 })
const PILL_H = 18
const PILL_GAP = 3

// Plan lines are loud; reference lines are quiet. Plain-English labels (§4.6).
export const PLAN_LEVELS = Object.freeze([['goal', 'Goal', 'var(--emerald)'], ['entry', 'Buy', 'var(--indigo)'], ['stop', 'Get out', 'var(--coral)']])
export const REF_LEVELS = Object.freeze([['previousHigh', 'Yest. high'], ['previousLow', 'Yest. low'], ['orHigh', 'Open high'], ['orLow', 'Open low']])

/** "Nice" price steps for the grid: 1, 2, 2.5, 5 × 10^n, about `count` of them. */
export function niceTicks(lo, hi, count = 5) {
  if (!(hi > lo)) return []
  const raw = (hi - lo) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag
  const out = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 100) / 100)
  return out
}

/** Push pills apart so none overlap, keeping their order and staying inside [top, bottom]. */
export function spreadPills(pills, top, bottom) {
  const sorted = [...pills].sort((a, b) => a.y - b.y)
  for (let i = 1; i < sorted.length; i += 1) {
    const min = sorted[i - 1].py + PILL_H + PILL_GAP
    sorted[i].py = Math.max(sorted[i].py, min)
  }
  // If the stack ran off the bottom, slide it back up.
  const over = sorted.length ? sorted.at(-1).py + PILL_H / 2 - bottom : 0
  if (over > 0) for (const p of sorted) p.py -= over
  for (let i = sorted.length - 2; i >= 0; i -= 1) sorted[i].py = Math.min(sorted[i].py, sorted[i + 1].py - PILL_H - PILL_GAP)
  for (const p of sorted) p.py = Math.max(top + PILL_H / 2, p.py)
  return sorted
}

/**
 * Geometry for one session. Reference levels far from today's action don't squash the candles: they become
 * pills pinned to the top or bottom edge with an arrow. Plan lines always fit.
 */
export function liveChartModel({ chart, plan = null, width, height, minutes = null, nowMs = null, showPath = false, lastPrice = null, fills = [] }) {
  const cal = chart?.calendar
  if (!chart || !cal || !(width > 200) || !(height > 120)) return null
  const open = Date.parse(cal.openAt)
  const close = Date.parse(cal.closeAt)
  const bars = chart.bars ?? []
  const lastBar = bars.at(-1)
  const winStart = plan?.windowStartAt ? Date.parse(plan.windowStartAt) : null
  const winEnd = plan?.windowEndAt ? Date.parse(plan.windowEndAt) : null
  const tEnd = Math.min(close, Math.max(open + 60 * 60_000, (winEnd ?? 0) + 10 * 60_000, lastBar ? Date.parse(lastBar.t) + 15 * 60_000 : 0))
  const span = tEnd - open
  const size = minutes ?? (span <= 150 * 60_000 ? 1 : 5)
  const candles = aggregate(bars, size)

  const lv = chart.levels ?? {}
  const refValues = { previousHigh: lv.previousHigh, previousLow: lv.previousLow, orHigh: lv.openingRange?.high, orLow: lv.openingRange?.low }
  const planValues = Object.fromEntries(PLAN_LEVELS.map(([k]) => [k, plan?.[k] != null ? Number(plan[k]) : null]))

  const startAt = lastBar ? Date.parse(lastBar.t) + 60_000 : Math.max(nowMs ?? 0, open)
  const startPrice = lastBar ? lastBar.c : lv.previousClose ?? null
  const path = plan && showPath ? expectedPath({ ...plan, startAt, startPrice: startPrice ?? undefined }) : null

  const core = candles.flatMap((c) => [c.h, c.l])
  for (const v of Object.values(planValues)) if (v != null) core.push(v)
  if (path) core.push(...path.main.map((p) => p.p), ...path.fail.map((p) => p.p))
  if (lastPrice != null) core.push(lastPrice)
  for (const f of fills ?? []) core.push(Number(f.price))
  if (!core.length) for (const v of Object.values(refValues)) if (v != null) core.push(v)
  if (!core.length) return { empty: true }
  let lo = Math.min(...core)
  let hi = Math.max(...core)
  // A reference level joins the scale if it is close to the action (within half the visible range).
  const reach = Math.max(hi - lo, hi * 0.004) * 0.5
  for (const v of Object.values(refValues)) if (v != null && v >= lo - reach && v <= hi + reach) { lo = Math.min(lo, v); hi = Math.max(hi, v) }
  const pad = Math.max((hi - lo) * 0.06, hi * 0.0005)
  lo -= pad; hi += pad

  const padRight = width < 480 ? 96 : PAD.right
  const plotW = width - PAD.left - padRight
  const plotH = height - PAD.top - PAD.bottom
  const y = (p) => PAD.top + (1 - (p - lo) / (hi - lo)) * plotH
  const x = (t) => PAD.left + ((t - open) / span) * plotW
  const step = (size * 60_000 / span) * plotW
  const bodyW = Math.max(1, Math.min(14, step * 0.7))

  const pills = []
  for (const [k, label, color] of PLAN_LEVELS) {
    const v = planValues[k]
    if (v != null) pills.push({ k, label, color, value: v, y: y(v), py: y(v), kind: 'plan', edge: null })
  }
  for (const [k, label] of REF_LEVELS) {
    const v = refValues[k]
    if (v == null) continue
    const edge = v > hi ? 'above' : v < lo ? 'below' : null
    const yy = edge === 'above' ? PAD.top : edge === 'below' ? PAD.top + plotH : y(v)
    pills.push({ k, label, color: 'var(--muted)', value: v, y: yy, py: yy, kind: 'ref', edge })
  }
  const last = lastPrice ?? lastBar?.c ?? null
  if (last != null && last >= lo && last <= hi) pills.push({ k: 'last', label: lastPrice != null ? 'Now' : 'Last', color: 'var(--text)', value: last, y: y(last), py: y(last), kind: 'last', edge: null })

  const timeStep = span > 4 * 3600_000 ? 60 : 30
  const times = []
  const first = Math.ceil(open / (timeStep * 60_000)) * timeStep * 60_000
  for (let t = first; t <= tEnd; t += timeStep * 60_000) times.push({ t, x: x(t) })

  return {
    empty: false, width, height, padRight, lo, hi, open, tEnd, size, x, y, plotW, plotH,
    candles: candles.map((c) => ({ ...c, cx: x(Date.parse(c.t)) + step / 2, w: bodyW })),
    grid: niceTicks(lo, hi, Math.max(3, Math.round(plotH / 70))).map((v) => ({ v, y: y(v) })),
    times,
    window: winStart != null && winEnd != null ? { x0: x(Math.max(winStart, open)), x1: x(Math.min(winEnd, tEnd)) } : null,
    pills: spreadPills(pills, PAD.top, PAD.top + plotH),
    path,
    // Your reported buy and sale, where they happened.
    fills: (fills ?? []).map((f) => ({ side: f.side, price: Number(f.price), t: Date.parse(f.filledAt) }))
      .filter((f) => f.t >= open && f.t <= tEnd).map((f) => ({ ...f, x: x(f.t), y: y(f.price) })),
    now: nowMs != null && nowMs > open && nowMs < tEnd ? x(nowMs) : null,
  }
}
