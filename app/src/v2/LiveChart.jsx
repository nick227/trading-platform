// The Live chart (L1): full width, crisp at any size (drawn in real pixels, not a scaled viewBox), with right-axis
// price pills for the plan (Goal · Buy · Get out), yesterday's high/low, the opening range and the last price.
import { useEffect, useRef, useState } from 'react'
import { liveChartModel, PAD } from './liveChart.js'
import { smoothPath } from './expectedPath.js'
import { minutesLabel, ctMinutes, price, zoneLabel } from './format.js'

function useSize(ref) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const read = () => setSize({ width: Math.floor(el.clientWidth), height: Math.floor(el.clientHeight) })
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

function Pill({ p, width, padRight }) {
  const x = width - padRight + 6
  const arrow = p.edge === 'above' ? '↑ ' : p.edge === 'below' ? '↓ ' : ''
  return (
    <g className={`pill pill-${p.kind}${p.edge ? ' pill-edge' : ''}`}>
      {p.py !== p.y && <line className="pill-leader" x1={width - padRight} x2={x} y1={p.y} y2={p.py} stroke={p.color} />}
      <rect x={x} y={p.py - 9} width={padRight - 10} height={18} rx="4" stroke={p.color} />
      <text x={x + 6} y={p.py + 4} className="pill-label">{arrow}{p.label}</text>
      <text x={width - 8} y={p.py + 4} className="pill-price" textAnchor="end">{price(p.value)}</text>
    </g>
  )
}

export function LiveChart({ chart, plan = null, minutes = null, nowMs = null, showPath = false, lastPrice = null, fills = [], loading = false, error = null }) {
  const wrap = useRef(null)
  const { width, height } = useSize(wrap)
  const m = liveChartModel({ chart, plan, width, height, minutes, nowMs, showPath, lastPrice, fills })
  const empty = !m || m.empty
  const describe = chart ? `${chart.symbol} price chart${plan ? `, with Target ${price(plan.goal)}, Entry ${price(plan.entry)}, Stop ${price(plan.stop)}` : ''}` : 'Price chart'
  return (
    <div className="live-chart-wrap" ref={wrap}>
      {empty && width > 0 && (
        <div className="chart-empty">{loading ? 'Loading prices…' : error ? 'Prices are unavailable right now.' : 'No recorded prices for this day yet.'}</div>
      )}
      {!empty && (
        <svg className="live-svg" width={m.width} height={m.height} role="img" aria-label={describe}>
          {m.grid.map((g) => <line key={g.v} className="grid" x1={PAD.left} x2={m.width - m.padRight} y1={g.y} y2={g.y} />)}
          {m.times.map((t) => (
            <g key={t.t} className="time-tick">
              <line x1={t.x} x2={t.x} y1={PAD.top} y2={PAD.top + m.plotH} />
              <text x={t.x} y={m.height - 8} textAnchor="middle">{minutesLabel(ctMinutes(new Date(t.t)))}</text>
            </g>
          ))}
          {m.window && <rect className="window-col" x={m.window.x0} width={Math.max(2, m.window.x1 - m.window.x0)} y={PAD.top} height={m.plotH} />}
          {m.pills.filter((p) => p.kind === 'ref' && !p.edge).map((p) => (
            <line key={`l-${p.k}`} className="ref-line" x1={PAD.left} x2={m.width - m.padRight} y1={p.y} y2={p.y} />
          ))}
          {m.candles.map((c) => {
            const up = c.c >= c.o
            const top = m.y(Math.max(c.o, c.c))
            return (
              <g key={c.t} className={up ? 'candle up' : 'candle down'}>
                <line x1={c.cx} x2={c.cx} y1={m.y(c.h)} y2={m.y(c.l)} />
                <rect x={c.cx - c.w / 2} y={top} width={c.w} height={Math.max(1, Math.abs(m.y(c.o) - m.y(c.c)))} />
              </g>
            )
          })}
          {m.pills.filter((p) => p.kind === 'plan').map((p) => (
            <line key={`l-${p.k}`} className={`plan-line plan-${p.k}`} x1={PAD.left} x2={m.width - m.padRight} y1={p.y} y2={p.y} stroke={p.color} />
          ))}
          {m.pills.filter((p) => p.kind === 'last').map((p) => (
            <line key="l-last" className="last-line" x1={PAD.left} x2={m.width - m.padRight} y1={p.y} y2={p.y} />
          ))}
          {m.path && (
            <g className="expected-path">
              <path d={smoothPath(m.path.main.map((p) => [m.x(p.t), m.y(p.p)]))} className="main" />
              <path d={smoothPath(m.path.fail.map((p) => [m.x(p.t), m.y(p.p)]))} className="fail" />
            </g>
          )}
          {m.fills.map((f) => (
            <g key={`${f.side}${f.t}`} className={`fill-mark fill-${f.side}`}>
              <title>{f.side === 'buy' ? 'You bought' : 'You sold'} at {price(f.price)}</title>
              <circle cx={f.x} cy={f.y} r="4.5" />
              <text x={f.x} y={f.side === 'buy' ? f.y + 17 : f.y - 9} textAnchor="middle">{f.side === 'buy' ? 'B' : 'S'}</text>
            </g>
          ))}
          {m.now != null && <line className="now" x1={m.now} x2={m.now} y1={PAD.top} y2={PAD.top + m.plotH} />}
          {m.pills.map((p) => <Pill key={p.k} p={p} width={m.width} padRight={m.padRight} />)}
          <text x={PAD.left + 4} y={PAD.top + 12} className="axis-label">{m.size}-minute candles · {zoneLabel()}</text>
        </svg>
      )}
    </div>
  )
}
