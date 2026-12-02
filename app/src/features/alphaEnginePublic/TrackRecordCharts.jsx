import { useEffect, useRef, useState } from 'react'

/** The container's width in CSS pixels, so the SVG draws 1:1 and its text stays readable at any size. */
export function useWidth(initial = 720) {
  const ref = useRef(null)
  const [width, setWidth] = useState(initial)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width]
}

const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`
const money = (x) => `$${Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const short = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** Weekly: how often ranges held vs the promise. One series (actual) against a reference line (promised). */
export function WeeklyCoverageChart({ weekly }) {
  const [hover, setHover] = useState(null)
  const [box, W] = useWidth()
  const H = W < 520 ? 200 : 240, L = 40, R = 12, T = 16, B = 30
  const lo = Math.min(0.5, ...weekly.map((w) => w.actual)), hi = 1
  const x = (i) => L + (i * (W - L - R)) / Math.max(1, weekly.length - 1)
  const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo)
  const promised = weekly[0]?.promised ?? 0.8
  const ticks = [0.5, 0.6, 0.7, 0.8, 0.9, 1].filter((t) => t >= lo)
  const path = weekly.map((w, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(w.actual).toFixed(1)}`).join(' ')
  const step = (W - L - R) / Math.max(1, weekly.length - 1)
  const h = hover == null ? null : weekly[hover]
  return (
    <figure className="aep-chart">
      <div className="aep-chart__plot" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img"
             aria-label={`Share of ranges that held each week, against the promised ${pct(promised)}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="aep-grid" />
              <text x={L - 8} y={y(t)} className="aep-axis" textAnchor="end" dominantBaseline="middle">{pct(t)}</text>
            </g>
          ))}
          <line x1={L} x2={W - R} y1={y(promised)} y2={y(promised)} className="aep-ref" />
          <text x={W - R} y={y(promised) - 6} className="aep-ref-label" textAnchor="end">Promised {pct(promised)}</text>
          {weekly.map((w, i) => (i % (W < 520 ? 8 : 4) === 0 ? (
            <text key={w.week} x={x(i)} y={H - 12} className="aep-axis" textAnchor="middle">{short(w.week)}</text>
          ) : null))}
          <path d={path} className="aep-line" />
          {h ? (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="aep-crosshair" />
              <circle cx={x(hover)} cy={y(h.actual)} r="5" className="aep-dot" />
            </g>
          ) : null}
          {weekly.map((w, i) => (
            <rect key={w.week} x={x(i) - step / 2} y={T} width={step} height={H - T - B} className="aep-hit"
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                  aria-label={`Week of ${w.week}: ${pct(w.actual)} held, promised ${pct(w.promised)}`} />
          ))}
        </svg>
        {h ? (
          <div className="aep-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(h.actual) / H) * 100}%` }}>
            <strong>Week of {short(h.week)}</strong>
            <span>Held: <span className="tl-num">{pct(h.actual, 1)}</span></span>
            <span>Promised: <span className="tl-num">{pct(h.promised)}</span></span>
            <span className="tl-muted"><span className="tl-num">{h.n.toLocaleString()}</span> ranges</span>
          </div>
        ) : null}
      </div>
      <details className="aep-table-toggle">
        <summary>Show as table</summary>
        <table className="aep-table">
          <thead><tr><th>Week of</th><th>Held</th><th>Promised</th><th>Ranges</th></tr></thead>
          <tbody>
            {weekly.map((w) => (
              <tr key={w.week}><td>{w.week}</td><td className="tl-num">{pct(w.actual, 1)}</td>
                <td className="tl-num">{pct(w.promised)}</td><td className="tl-num">{w.n.toLocaleString()}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

/** Coverage by today's move size: bars against the promised line. */
export function BandChart({ byBand, promised = 0.8 }) {
  const [hover, setHover] = useState(null)
  return (
    <figure className="aep-bands" aria-label="Share of ranges that held, by how much the stock moved that day">
      {byBand.map((b, i) => (
        <div key={b.band} className="aep-bands__row" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
          <span className="aep-bands__label">{b.band}</span>
          <span className="aep-bands__track">
            <span className="aep-bands__bar" style={{ width: `${b.coverage * 100}%` }} />
            <span className="aep-bands__ref" style={{ left: `${promised * 100}%` }} aria-hidden="true" />
            {hover === i ? (
              <span className="aep-tip aep-tip--inline">
                <span className="tl-num">{pct(b.coverage, 1)}</span> held over{' '}
                <span className="tl-num">{b.n.toLocaleString()}</span> ranges
              </span>
            ) : null}
          </span>
          <span className="aep-bands__value tl-num">{pct(b.coverage, 1)}</span>
        </div>
      ))}
      <figcaption className="tl-small tl-muted">Line: the promised {pct(promised)}. Closer is better; too high means ranges are too wide.</figcaption>
    </figure>
  )
}

/** The most recent weeks where a stock finished outside its 80% range. */
export function MissesTable({ misses }) {
  return (
    <table className="aep-table aep-table--misses">
      <thead><tr><th>Stock</th><th>Week of</th><th>Range given</th><th>Where it ended</th></tr></thead>
      <tbody>
        {misses.map((m) => {
          const [lo, hi] = m.range
          const beyond = m.actual > hi ? (m.actual - hi) / hi : (lo - m.actual) / lo
          return (
            <tr key={`${m.symbol}-${m.date}`}>
              <td className="aep-table__sym">{m.symbol}</td>
              <td>{short(m.date)}</td>
              <td className="tl-num">{money(lo)} – {money(hi)}</td>
              <td className="tl-num">{money(m.actual)} <span className="tl-muted">({pct(beyond, 1)} {m.actual > hi ? 'above' : 'below'})</span></td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
