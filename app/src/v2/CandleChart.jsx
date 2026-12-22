// Details-panel chart (Slice B): yesterday's session compressed on the left, today's candles on a time axis,
// the plan's three lines (Goal, Buy if it hits, Get out if it drops to) and an optional dashed expected path.
import { aggregate, expectedPath, smoothPath } from './expectedPath.js'
import { ctMinutes, minutesLabel, price } from './format.js'

const W = 340
const H = 220
const PAD = { left: 4, right: 82, top: 18, bottom: 20 }
const PLOT_W = W - PAD.left - PAD.right
const PRIOR_W = Math.round(PLOT_W * 0.26)
const GAP = 8
const LABEL_GAP = 13
const SHORT_LABEL = { goal: 'Goal', entry: 'Buy', stop: 'Out' }
export const LEVEL_LINES = Object.freeze([['goal', 'Goal', 'var(--emerald)'], ['entry', 'Buy if it hits', 'var(--indigo)'], ['stop', 'Get out if it drops to', 'var(--coral)']])

const LINES = LEVEL_LINES

/** Spread right-edge labels so none overlap (keeps order, nudges by LABEL_GAP). */
function spreadLabels(items) {
  const sorted = [...items].sort((a, b) => a.y - b.y)
  for (let i = 1; i < sorted.length; i += 1) if (sorted[i].y - sorted[i - 1].y < LABEL_GAP) sorted[i].y = sorted[i - 1].y + LABEL_GAP
  return sorted
}

function chartModel({ chart, plan, showPath, nowMs, minutes = null }) {
  const cal = chart?.calendar
  if (!chart || !cal) return null
  const open = Date.parse(cal.openAt)
  const close = Date.parse(cal.closeAt)
  const bars = chart.bars ?? []
  const lastBar = bars.at(-1)
  const winStart = plan ? Date.parse(plan.windowStartAt) : null
  const winEnd = plan ? Date.parse(plan.windowEndAt) : null
  const tEnd = Math.min(close, Math.max(open + 60 * 60_000, (winEnd ?? 0) + 10 * 60_000, lastBar ? Date.parse(lastBar.t) + 5 * 60_000 : 0))
  const span = tEnd - open
  const todayCandles = aggregate(bars, minutes ?? (span <= 150 * 60_000 ? 1 : 5))
  const priorCandles = aggregate(chart.prior ?? [], 10)

  const startAt = lastBar ? Date.parse(lastBar.t) + 60_000 : Math.max(nowMs ?? 0, open)
  const startPrice = lastBar ? lastBar.c : chart.levels?.previousClose ?? null
  const path = plan && showPath ? expectedPath({ ...plan, startAt, startPrice: startPrice ?? undefined }) : null

  const values = [...priorCandles, ...todayCandles].flatMap((c) => [c.h, c.l])
  for (const [k] of LINES) if (plan?.[k] != null) values.push(Number(plan[k]))
  if (path) values.push(...path.main.map((p) => p.p), ...path.fail.map((p) => p.p))
  if (!values.length) return null
  let lo = Math.min(...values); let hi = Math.max(...values)
  const pad = Math.max((hi - lo) * 0.06, hi * 0.0005)
  lo -= pad; hi += pad

  const y = (p) => PAD.top + (1 - (p - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom)
  const todayX0 = PAD.left + PRIOR_W + GAP
  const todayW = PLOT_W - PRIOR_W - GAP
  const x = (t) => todayX0 + ((t - open) / span) * todayW
  const priorStep = priorCandles.length ? PRIOR_W / priorCandles.length : 0
  const todayStep = todayCandles.length > 1 ? x(Date.parse(todayCandles[1].t)) - x(Date.parse(todayCandles[0].t)) : todayW / 60

  return {
    y, x, lo, hi, open, tEnd, todayX0, todayW, winStart, winEnd,
    prior: priorCandles.map((c, i) => ({ ...c, cx: PAD.left + (i + 0.5) * priorStep, w: Math.max(1, priorStep * 0.6) })),
    today: todayCandles.map((c) => ({ ...c, cx: x(Date.parse(c.t)) + todayStep / 2, w: Math.max(1, todayStep * 0.6) })),
    path,
    lines: LINES.filter(([k]) => plan?.[k] != null).map(([k, label, color]) => ({ k, label, color, value: Number(plan[k]), y: y(Number(plan[k])) })),
    // Yesterday's high and low: faint context, never louder than the plan's three lines.
    refs: [['previousHigh', 'Yest. high'], ['previousLow', 'Yest. low']]
      .filter(([k]) => chart.levels?.[k] != null && chart.levels[k] >= lo && chart.levels[k] <= hi)
      .map(([k, label]) => ({ k, label, value: chart.levels[k], y: y(chart.levels[k]) })),
    now: nowMs != null && nowMs > open && nowMs < tEnd ? x(nowMs) : null,
  }
}

function Candle({ c, y }) {
  const up = c.c >= c.o
  const top = y(Math.max(c.o, c.c))
  const bodyH = Math.max(1, Math.abs(y(c.o) - y(c.c)))
  return (
    <g className={up ? 'candle up' : 'candle down'}>
      <line x1={c.cx} x2={c.cx} y1={y(c.h)} y2={y(c.l)} />
      <rect x={c.cx - c.w / 2} y={top} width={c.w} height={bodyH} />
    </g>
  )
}

export function CandleChart({ chart, plan, showPath, nowMs, loading, error, highlight = null, minutes = null }) {
  const m = chartModel({ chart, plan, showPath, nowMs, minutes })
  if (!m) {
    return (
      <div className="chart-empty">
        {loading ? 'Loading prices…' : error ? 'Prices are unavailable right now.' : 'No recorded prices for this day yet.'}
      </div>
    )
  }
  const labels = spreadLabels(m.lines.map((l) => ({ ...l })))
  const toPts = (pts) => pts.map((p) => [m.x(p.t), m.y(p.p)])
  const describe = `${chart.symbol} price chart: yesterday and today${plan ? `, with Goal ${price(plan.goal)}, Buy if it hits ${price(plan.entry)}, Get out if it drops to ${price(plan.stop)}` : ''}${m.path ? ', and a dashed illustrative path' : ''}`
  return (
    <svg className="candle-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={describe}>
      <text x={PAD.left} y={12} className="axis-label">Yesterday</text>
      <text x={m.todayX0} y={12} className="axis-label">Today</text>
      <line x1={m.todayX0 - GAP / 2} x2={m.todayX0 - GAP / 2} y1={PAD.top - 4} y2={H - PAD.bottom} className="divider" />

      {m.winStart != null && (() => {
        const x0 = m.x(Math.max(m.winStart, m.open))
        const w = Math.max(2, m.x(Math.min(m.winEnd, m.tEnd)) - x0)
        const goal = m.lines.find((l) => l.k === 'goal')
        const stop = m.lines.find((l) => l.k === 'stop')
        return (
          <g className="window">
            <rect className="window-col" x={x0} width={w} y={PAD.top - 4} height={H - PAD.top - PAD.bottom + 4} />
            {goal && stop && <rect className="trade-box" x={x0} width={w} y={goal.y} height={Math.max(2, stop.y - goal.y)} rx="2" />}
            <text x={x0 + 3} y={H - 8} className="axis-label">
              {minutesLabel(ctMinutes(new Date(m.winStart)))} – {minutesLabel(ctMinutes(new Date(m.winEnd)))}
            </text>
          </g>
        )
      })()}

      {m.refs.map((r) => (
        <g key={r.k} className="ref-line">
          <line x1={PAD.left} x2={W - PAD.right + 4} y1={r.y} y2={r.y} />
          <text x={m.todayX0 + 2} y={r.y - 3}>{r.label} {price(r.value)}</text>
        </g>
      ))}
      {m.prior.map((c) => <Candle key={`p${c.t}`} c={c} y={m.y} />)}
      {m.today.map((c) => <Candle key={`t${c.t}`} c={c} y={m.y} />)}

      {m.lines.map((l) => (
        <line key={l.k} x1={PAD.left} x2={W - PAD.right + 4} y1={l.y} y2={l.y} stroke={l.color} className={`level-line level-${l.k}${highlight === l.k ? ' hl' : ''}`} />
      ))}
      {labels.map((l) => (
        <text key={l.k} x={W - PAD.right + 7} y={l.y + 4} fill={l.color} className={`level-label${highlight === l.k ? ' hl' : ''}`}>{SHORT_LABEL[l.k]} {price(l.value)}</text>
      ))}

      {m.path && (
        <g className="expected-path">
          <path d={smoothPath(toPts(m.path.main))} className="halo" />
          <path d={smoothPath(toPts(m.path.main))} className="main" />
          <path d={smoothPath(toPts(m.path.fail))} className="fail" />
        </g>
      )}
      {m.now != null && <line x1={m.now} x2={m.now} y1={PAD.top - 4} y2={H - PAD.bottom} className="now" />}
    </svg>
  )
}
