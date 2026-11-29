import { tone } from '../../ui/format'
import { edgeText, evidenceLabel, horizonText, resultName } from './summaryText'

export function Axis({ value, scale }) {
  const number = Number(value)
  const width = !Number.isFinite(number) || !scale ? '0%' : `${(Math.abs(number) / scale) * 100}%`
  return (
    <div className="ae-axis" aria-hidden="true">
      <div className="ae-axis-side ae-axis-side--neg">{number < 0 ? <span className="ae-bar ae-bar--neg" style={{ width }} /> : null}</div>
      <div className="ae-axis-zero" />
      <div className="ae-axis-side">{number > 0 ? <span className="ae-bar ae-bar--pos" style={{ width }} /> : null}</div>
    </div>
  )
}

export function rowKey(row, index) {
  return `${row.label || row.strategy || row.strategy_id || 'all'}-${row.horizon || row.horizon_sessions || index}-${row.evidence || ''}`
}

export function EdgeChart({ rows }) {
  if (!rows?.length) return <p className="ae-read">No comparison is stored.</p>
  const scale = Math.max(0.05, ...rows.map((row) => Math.abs(Number(row.edge_vs_baseline) || 0)))
  return (
    <div className="ae-forecasts">
      {rows.map((row, index) => (
        <div key={rowKey(row, index)} className="ae-forecast">
          <span>{resultName(row)} · {evidenceLabel(row.evidence)}</span>
          <div className="ae-axis-row">
            <span>Versus baseline</span>
            <Axis value={row.edge_vs_baseline} scale={scale} />
            <b className={`tl-num ${tone(row.edge_vs_baseline)}`}>{edgeText(row.edge_vs_baseline)}</b>
          </div>
          {row.horizon || row.horizon_sessions ? <p className="ae-read">{horizonText(row.horizon || row.horizon_sessions)}</p> : null}
        </div>
      ))}
    </div>
  )
}
