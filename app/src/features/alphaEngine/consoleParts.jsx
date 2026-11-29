import { useState } from 'react'
import ValueChart from '../../ui/ValueChart'
import { Button } from '../../components/ui'

const NUMERIC = new Set([
  'open', 'high', 'low', 'close', 'volume', 'score', 'row_count', 'candidate_count', 'max_score',
  'threshold', 'confidence', 'p_final', 'ws', 'wq', 'agreement_bonus', 'mra_score', 'materiality',
  'return_pct', 'passed_gate', 'model_accuracy', 'baseline_accuracy', 'ic_score', 'win_rate',
  'avg_return', 'weight', 'feature_importance', 'conviction', 'accuracy', 'stability_score',
])

export function cellText(value) {
  if (value == null) return 'null'
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return text.length > 72 ? `${text.slice(0, 72)}…` : text
}

export function StatusText({ status, asOf }) {
  const label = status || 'unavailable'
  return <p className={`ae-status ae-status--${label}`}>{asOf ? `${label} · ${asOf}` : label}</p>
}

export function Pager({ dataset, onPage }) {
  const total = dataset?.total ?? 0
  const limit = dataset?.limit ?? 25
  const offset = dataset?.offset ?? 0
  const start = total > 0 ? offset + 1 : 0
  const end = Math.min(offset + limit, total || 0)
  return (
    <div className="ae-pager">
      <span>{start}–{end} of {dataset?.total ?? 'null'}</span>
      <Button type="button" variant="secondary" size="sm" disabled={offset <= 0} onClick={() => onPage(Math.max(0, offset - limit))}>Previous</Button>
      <Button type="button" variant="secondary" size="sm" disabled={offset + limit >= total} onClick={() => onPage(offset + limit)}>Next</Button>
    </div>
  )
}

export function DataCard({ title, dataset, columns, onPage, selected, onSelect }) {
  const rows = dataset?.rows ?? []
  const status = dataset?.dataset_status || 'unavailable'
  return (
    <div className="ae-block">
      <div className="ae-block-head">
        <h3>{title}</h3>
        <StatusText status={status} asOf={dataset?.as_of} />
      </div>
      <div className="ae-table-wrap">
        <table className="tl-table">
          <thead>
            <tr>{columns.map((column) => <th key={column} className={NUMERIC.has(column) ? 'r' : undefined}>{column}</th>)}</tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={columns.length}>{status}</td></tr>
            ) : rows.map((row, index) => (
              <tr key={`${title}-${index}`} aria-selected={selected === row || undefined} onClick={() => onSelect?.(row)}>
                {columns.map((column) => <td key={column} className={NUMERIC.has(column) ? 'r' : undefined}>{cellText(row[column])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {onPage ? <Pager dataset={dataset} onPage={onPage} /> : null}
    </div>
  )
}

export function JsonRecord({ record }) {
  return (
    <div className="ae-json">
      <h3>stored json</h3>
      {record ? <pre>{JSON.stringify(record, null, 2)}</pre> : <p className="ae-status ae-status--empty">empty</p>}
    </div>
  )
}

export function FilterField({ label, value, onChange }) {
  return (
    <label className="ae-filter">
      <span>{label}</span>
      <input className="tl-input" value={value ?? ''} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}

export function SectionFrame({ id, title, state, children }) {
  return (
    <section id={id} className="card ae-section" aria-labelledby={`${id}-title`} aria-busy={state.loading || undefined}>
      <h2 id={`${id}-title`}>{title}</h2>
      {state.loading && !state.data ? <p className="ae-status">loading</p> : null}
      {state.error ? (
        <p className="ae-status ae-status--unavailable" role="alert">
          {state.error.serverMessage || state.error.message || 'unavailable'}
          <Button type="button" variant="secondary" size="sm" onClick={state.retry}>Retry</Button>
        </p>
      ) : null}
      {state.data ? children : null}
    </section>
  )
}

const formatTick = (value) => Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })

export function toPoints(rows, timeKey, valueKey) {
  return (rows ?? [])
    .map((row) => ({ t: row[timeKey], v: Number(row[valueKey]) }))
    .filter((point) => Number.isFinite(point.v))
}

export function SeriesChart({ label, secondaryLabel, points, secondary, status }) {
  if (!points?.length) return <p className={`ae-status ae-status--${status || 'empty'}`}>{status || 'empty'}</p>
  return (
    <ValueChart
      label={label}
      secondaryLabel={secondaryLabel}
      points={points}
      secondaryPoints={secondary}
      formatValue={formatTick}
      formatTick={formatTick}
      height={220}
    />
  )
}

export function useRecord() {
  const [record, setRecord] = useState(null)
  return [record, setRecord]
}
