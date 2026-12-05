import { useMemo, useState } from 'react'
import { useWidth } from './TrackRecordCharts'

const defaultNum = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * Interactive 4-stage pipeline summary (Questions -> Queued/Running -> Completed -> Published).
 */
export function PipelineFlowChart({ stages, activeStage, onSelectStage }) {
  return (
    <div className="aep-pipeline-flow" role="tablist" aria-label="Laboratory pipeline stages">
      {stages.map((st, idx) => (
        <button
          key={st.id}
          type="button"
          role="tab"
          aria-selected={activeStage === st.id}
          className={`aep-pipeline-node${activeStage === st.id ? ' is-active' : ''}`}
          onClick={() => onSelectStage(st.id)}
        >
          <span className="aep-pipeline-node__step">{idx + 1}. {st.label}</span>
          <strong className="aep-pipeline-node__count tl-num">{st.count}</strong>
          <span className="aep-pipeline-node__sub">{st.sub}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * Paired horizontal bar comparison between a candidate experiment/model and its benchmark baseline.
 */
export function MetricComparisonChart({
  pairs,
  candidateLabel = 'Candidate',
  baselineLabel = 'Baseline',
  ariaLabel = 'Candidate versus baseline comparison',
}) {
  const [box, W] = useWidth(640)
  const valid = (pairs || []).filter((p) => typeof p.candidate === 'number' && typeof p.baseline === 'number')
  if (!valid.length) return null

  const rowH = 54
  const L = 140
  const R = 70
  const T = 28
  const B = 24
  const H = T + valid.length * rowH + B
  const plotW = Math.max(120, W - L - R)

  return (
    <figure className="aep-chart">
      <div className="aep-chart__legend">
        <span><i className="aep-dot-swatch aep-dot-swatch--cand" aria-hidden="true" /> {candidateLabel}</span>
        <span><i className="aep-dot-swatch aep-dot-swatch--base" aria-hidden="true" /> {baselineLabel}</span>
      </div>
      <div className="aep-chart__plot" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={ariaLabel}>
          {valid.map((p, i) => {
            const maxAbs = Math.max(1e-6, Math.abs(p.candidate), Math.abs(p.baseline)) * 1.15
            const y0 = T + i * rowH
            const wCand = Math.max(2, (Math.abs(p.candidate) / maxAbs) * plotW)
            const wBase = Math.max(2, (Math.abs(p.baseline) / maxAbs) * plotW)
            const fmt = p.format || ((v) => defaultNum(v, 4))
            return (
              <g key={p.label}>
                <text x={L - 10} y={y0 + 18} className="aep-axis" textAnchor="end">{p.label}</text>
                <rect x={L} y={y0 + 4} width={wCand} height={12} rx={3} className="aep-bar-cand" />
                <text x={L + wCand + 6} y={y0 + 13} className="aep-axis">{fmt(p.candidate)}</text>
                <rect x={L} y={y0 + 20} width={wBase} height={12} rx={3} className="aep-bar-base" />
                <text x={L + wBase + 6} y={y0 + 29} className="aep-axis">{fmt(p.baseline)}</text>
              </g>
            )
          })}
        </svg>
      </div>
      <details className="aep-table-toggle">
        <summary>Show as table</summary>
        <table className="aep-table">
          <thead><tr><th>Metric</th><th className="r">{candidateLabel}</th><th className="r">{baselineLabel}</th><th className="r">Diff</th></tr></thead>
          <tbody>
            {valid.map((p) => {
              const fmt = p.format || ((v) => defaultNum(v, 4))
              return (
                <tr key={p.label}>
                  <td>{p.label}</td>
                  <td className="r tl-num">{fmt(p.candidate)}</td>
                  <td className="r tl-num">{fmt(p.baseline)}</td>
                  <td className="r tl-num">{fmt(p.candidate - p.baseline)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

/**
 * Multi-series responsive SVG line chart with crosshair tooltip and accessible table fallback.
 */
export function MultiSeriesLineChart({
  xLabels,
  series,
  referenceY = null,
  referenceLabel = null,
  formatY = (v) => defaultNum(v, 2),
  ariaLabel = 'Multi-series research chart',
}) {
  const [hover, setHover] = useState(null)
  const [box, W] = useWidth(680)
  const pts = (series || []).flatMap((s) => s.values.filter((v) => typeof v === 'number' && Number.isFinite(v)))
  if (!xLabels?.length || !pts.length) return null

  const H = W < 520 ? 220 : 250
  const L = 48
  const R = 18
  const T = 20
  const B = 32
  const allY = referenceY != null ? [...pts, referenceY] : pts
  const rawMin = Math.min(...allY)
  const rawMax = Math.max(...allY)
  const pad = Math.max(0.05, (rawMax - rawMin) * 0.15)
  const lo = rawMin - pad
  const hi = rawMax + pad
  const x = (i) => L + (i * (W - L - R)) / Math.max(1, xLabels.length - 1)
  const y = (v) => T + ((hi - v) * (H - T - B)) / Math.max(1e-6, hi - lo)
  const step = (W - L - R) / Math.max(1, xLabels.length)

  return (
    <figure className="aep-chart">
      <div className="aep-chart__legend">
        {series.map((s, idx) => (
          <span key={s.name}>
            <i className={`aep-dot-swatch aep-dot-swatch--s${idx % 4}`} aria-hidden="true" /> {s.name}
          </span>
        ))}
      </div>
      <div className="aep-chart__plot" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={ariaLabel}>
          {[0, 0.5, 1].map((frac) => {
            const val = lo + (hi - lo) * frac
            return (
              <g key={frac}>
                <line x1={L} x2={W - R} y1={y(val)} y2={y(val)} className="aep-grid" />
                <text x={L - 8} y={y(val)} className="aep-axis" textAnchor="end" dominantBaseline="middle">{formatY(val)}</text>
              </g>
            )
          })}
          {referenceY != null ? (
            <g>
              <line x1={L} x2={W - R} y1={y(referenceY)} y2={y(referenceY)} className="aep-ref" />
              {referenceLabel ? <text x={W - R} y={y(referenceY) - 6} className="aep-ref-label" textAnchor="end">{referenceLabel}</text> : null}
            </g>
          ) : null}
          {xLabels.map((lbl, i) => (
            xLabels.length <= 8 || i % Math.ceil(xLabels.length / 6) === 0 ? (
              <text key={String(lbl)} x={x(i)} y={H - 10} className="aep-axis" textAnchor="middle">{lbl}</text>
            ) : null
          ))}
          {series.map((s, idx) => {
            const d = s.values
              .map((v, i) => (typeof v === 'number' && Number.isFinite(v) ? `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}` : null))
              .filter(Boolean)
              .join(' ')
            return (
              <g key={s.name}>
                <path d={d} className={`aep-line aep-line--s${idx % 4}`} />
                {s.values.map((v, i) => (typeof v === 'number' && Number.isFinite(v) ? (
                  <circle key={i} cx={x(i)} cy={y(v)} r={hover === i ? 5 : 3} className={`aep-dot aep-dot--s${idx % 4}`} />
                ) : null))}
              </g>
            )
          })}
          {hover != null ? <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} className="aep-crosshair" /> : null}
          {xLabels.map((lbl, i) => (
            <rect
              key={String(lbl)}
              x={x(i) - step / 2}
              y={T}
              width={step}
              height={H - T - B}
              className="aep-hit"
              tabIndex={0}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${lbl}: ${series.map((s) => `${s.name} ${formatY(s.values[i])}`).join(', ')}`}
            />
          ))}
        </svg>
        {hover != null ? (
          <div className="aep-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: '20%' }}>
            <strong>{xLabels[hover]}</strong>
            {series.map((s) => (
              <span key={s.name}>{s.name}: <span className="tl-num">{formatY(s.values[hover])}</span></span>
            ))}
          </div>
        ) : null}
      </div>
      <details className="aep-table-toggle">
        <summary>Show as table</summary>
        <table className="aep-table">
          <thead><tr><th>Period</th>{series.map((s) => <th key={s.name} className="r">{s.name}</th>)}</tr></thead>
          <tbody>
            {xLabels.map((lbl, i) => (
              <tr key={String(lbl)}>
                <td>{lbl}</td>
                {series.map((s) => <td key={s.name} className="r tl-num">{formatY(s.values[i])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  )
}

/**
 * Analog return distribution chart + quantile whisker (P10 / Median / P90) vs unconditional baseline.
 */
export function DistributionHistogramChart({
  values,
  quantiles,
  unconditionalMedian = null,
  ariaLabel = 'Outcome return distribution',
}) {
  const [box, W] = useWidth(640)
  const nums = useMemo(() => (values || []).filter((v) => typeof v === 'number' && Number.isFinite(v)), [values])
  if (!nums.length && !quantiles) return null

  const H = 200
  const L = 40
  const R = 20
  const T = 20
  const B = 36
  const minV = Math.min(-0.08, ...(nums.length ? nums : [quantiles?.p10 ?? -0.05]))
  const maxV = Math.max(0.08, ...(nums.length ? nums : [quantiles?.p90 ?? 0.05]))
  const bins = 9
  const step = Math.max(1e-4, (maxV - minV) / bins)
  const counts = Array(bins).fill(0)
  for (const v of nums) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((v - minV) / step)))
    counts[idx] += 1
  }
  const maxC = Math.max(1, ...counts)
  const x = (v) => L + ((v - minV) / Math.max(1e-6, maxV - minV)) * (W - L - R)
  const barW = Math.max(8, (W - L - R) / bins - 4)
  const zeroX = x(0)

  return (
    <figure className="aep-chart">
      <div className="aep-chart__plot" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={ariaLabel}>
          <line x1={zeroX} x2={zeroX} y1={T} y2={H - B} className="aep-ref" />
          <text x={zeroX + 4} y={T + 10} className="aep-ref-label">0%</text>
          {counts.map((c, i) => {
            const bx = L + (i * (W - L - R)) / bins + 2
            const bh = (c / maxC) * (H - T - B - 28)
            const mid = minV + (i + 0.5) * step
            return (
              <rect
                key={i}
                x={bx}
                y={H - B - 24 - bh}
                width={barW}
                height={bh}
                rx={2}
                className={mid >= 0 ? 'aep-bar-pos' : 'aep-bar-neg'}
              />
            )
          })}
          {quantiles?.p10 != null && quantiles?.p90 != null ? (
            <g>
              <line x1={x(quantiles.p10)} x2={x(quantiles.p90)} y1={H - B - 10} y2={H - B - 10} className="aep-whisker" />
              <circle cx={x(quantiles.median)} cy={H - B - 10} r={5} className="aep-dot" />
              <text x={x(quantiles.p10)} y={H - 8} className="aep-axis" textAnchor="middle">P10 {(quantiles.p10 * 100).toFixed(1)}%</text>
              <text x={x(quantiles.median)} y={H - 8} className="aep-axis" textAnchor="middle">Med {(quantiles.median * 100).toFixed(1)}%</text>
              <text x={x(quantiles.p90)} y={H - 8} className="aep-axis" textAnchor="middle">P90 {(quantiles.p90 * 100).toFixed(1)}%</text>
            </g>
          ) : null}
          {unconditionalMedian != null ? (
            <line x1={x(unconditionalMedian)} x2={x(unconditionalMedian)} y1={T} y2={H - B - 20} className="aep-crosshair" />
          ) : null}
        </svg>
      </div>
    </figure>
  )
}

/**
 * Signed diverging bar chart for macro regime contrasts & t-statistics.
 */
export function DivergingBarChart({ items, formatX = (v) => `${(v * 100).toFixed(2)}%`, ariaLabel = 'Regime contrasts' }) {
  const [box, W] = useWidth(660)
  const list = (items || []).filter((it) => typeof it.value === 'number' && Number.isFinite(it.value)).slice(0, 12)
  if (!list.length) return null

  const L = 190
  const R = 70
  const rowH = 30
  const T = 16
  const B = 16
  const H = T + list.length * rowH + B
  const maxAbs = Math.max(1e-4, ...list.map((it) => Math.abs(it.value))) * 1.15
  const midX = L + (W - L - R) / 2
  const halfW = (W - L - R) / 2

  return (
    <figure className="aep-chart">
      <div className="aep-chart__plot" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={ariaLabel}>
          <line x1={midX} x2={midX} y1={T} y2={H - B} className="aep-ref" />
          {list.map((it, i) => {
            const y0 = T + i * rowH
            const w = Math.max(2, (Math.abs(it.value) / maxAbs) * halfW)
            const bx = it.value >= 0 ? midX : midX - w
            return (
              <g key={it.id || it.label}>
                <text x={L - 10} y={y0 + 18} className="aep-axis" textAnchor="end">{it.label}</text>
                <rect x={bx} y={y0 + 6} width={w} height={16} rx={3} className={it.value >= 0 ? 'aep-bar-pos' : 'aep-bar-neg'} />
                <text x={it.value >= 0 ? midX + w + 6 : midX - w - 6} y={y0 + 18} className="aep-axis" textAnchor={it.value >= 0 ? 'start' : 'end'}>
                  {formatX(it.value)}{it.significant ? ' *' : ''}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </figure>
  )
}

/**
 * Interactive NxN correlation matrix heatmap.
 */
export function CorrelationHeatmap({ symbols, matrix, ariaLabel = 'Cross-asset correlation matrix' }) {
  const [hover, setHover] = useState(null)
  if (!symbols?.length || !matrix) return null
  return (
    <figure className="aep-heatmap-wrap" aria-label={ariaLabel}>
      {hover ? (
        <p className="tl-small aep-heatmap-readout">
          <strong>{hover.row} vs {hover.col}:</strong> <span className="tl-num">{hover.val != null ? hover.val.toFixed(3) : '—'}</span>
        </p>
      ) : (
        <p className="tl-small tl-muted aep-heatmap-readout">Hover or focus any cell to inspect exact pairwise correlation.</p>
      )}
      <div className="aep-scroll">
        <table className="aep-heatmap">
          <thead>
            <tr>
              <th scope="col">Asset</th>
              {symbols.map((s) => <th key={s} scope="col">{s}</th>)}
            </tr>
          </thead>
          <tbody>
            {symbols.map((r) => (
              <tr key={r}>
                <th scope="row">{r}</th>
                {symbols.map((c) => {
                  const val = matrix?.[r]?.[c]
                  const pctIntensity = typeof val === 'number' ? Math.round(Math.min(1, Math.abs(val)) * 45) : 0
                  const bg = typeof val !== 'number'
                    ? 'transparent'
                    : val >= 0
                      ? `color-mix(in srgb, var(--tl-pos) ${pctIntensity}%, var(--tl-surface))`
                      : `color-mix(in srgb, var(--tl-neg) ${pctIntensity}%, var(--tl-surface))`
                  return (
                    <td
                      key={c}
                      tabIndex={0}
                      style={{ background: bg }}
                      onMouseEnter={() => setHover({ row: r, col: c, val })}
                      onFocus={() => setHover({ row: r, col: c, val })}
                    >
                      <span className="tl-num">{typeof val === 'number' ? val.toFixed(2) : '—'}</span>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  )
}
