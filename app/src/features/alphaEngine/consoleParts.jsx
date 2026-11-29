import { useState } from 'react'
import ValueChart from '../../ui/ValueChart'
import { Button, StatusBadge } from '../../components/ui'
import { columnLabel, displayValue, downloadCsv } from './display'

const NUMERIC = new Set([
  'open', 'high', 'low', 'close', 'volume', 'score', 'row_count', 'candidate_count', 'max_score',
  'threshold', 'confidence', 'p_final', 'ws', 'wq', 'agreement_bonus', 'mra_score', 'materiality',
  'return_pct', 'return_1h', 'volume_ratio', 'passed_gate', 'model_accuracy', 'baseline_accuracy',
  'ic_score', 'win_rate', 'avg_return', 'avg_residual_alpha', 'weight', 'feature_importance',
  'conviction', 'accuracy', 'stability_score', 'direction_hit_rate', 'total_return_pred',
  'total_return_actual', 'total_return_error', 'efficiency_rating', 'entry_price', 'prediction_count',
  'backtest_score', 'live_score', 'sentiment_score', 'quant_score', 'entry_close', 'exit_close',
  'horizon_days', 'n', 'lift', 'backtest_accuracy', 'live_accuracy', 'momentum', 'predicted_return',
])

const BADGE = {
  current: 'running', stale: 'paused', unavailable: 'error', empty: 'stopped', inactive: 'stopped',
  succeeded: 'running', running: 'running', failed: 'error', blocked: 'paused', skipped: 'paused', partial: 'paused',
}

export function cellText(column, value) {
  return displayValue(column, value)
}

export function headerText(column) {
  return columnLabel(column)
}

export function ExportLink({ filename, columns, rows }) {
  if (!rows?.length || !columns?.length) return null
  return (
    <Button type="button" variant="secondary" size="sm" onClick={() => downloadCsv(filename, columns, rows)}>
      Export
    </Button>
  )
}

export function StoredRecords({ title, dataset, columns, filename, note, hideStatus }) {
  const rows = dataset?.rows ?? []
  const total = dataset?.total
  const loaded = total != null && total > rows.length ? `${rows.length.toLocaleString()} of ${total.toLocaleString()}` : null
  return (
    <div className="ae-block-head">
      <h3>{title}</h3>
      {note ? <span className="ae-note">{note}</span> : null}
      {loaded ? <span className="ae-note">{loaded}</span> : null}
      {hideStatus ? null : <StatusText status={dataset?.dataset_status} asOf={dataset?.as_of} />}
      <ExportLink filename={filename} columns={columns} rows={rows} />
    </div>
  )
}

export function StatusText({ status, asOf }) {
  if (!status) return <span className="ae-unreported">status not reported</span>
  return (
    <span className="ae-status-line">
      <StatusBadge status={BADGE[status] || 'stopped'} label={status} />
      {asOf ? <span className="ae-asof">{asOf}</span> : null}
    </span>
  )
}

function pagerLabel(total, start, end) {
  if (total == null) return `${start}–${end} · total not reported`
  if (total === 0) return '0 rows'
  return `${start}–${end} of ${total}`
}

export function Pager({ dataset, onPage }) {
  const total = dataset?.total
  const limit = dataset?.limit ?? 25
  const offset = dataset?.offset ?? 0
  const known = Number.isFinite(total) ? total : 0
  const start = known > 0 ? offset + 1 : 0
  const end = known > 0 ? Math.min(offset + limit, known) : 0
  return (
    <div className="ae-pager">
      <span className="tl-num">{pagerLabel(total, start, end)}</span>
      <div className="ae-pager-actions">
        <Button type="button" variant="secondary" size="sm" disabled={offset <= 0} onClick={() => onPage(Math.max(0, offset - limit))}>Previous</Button>
        <Button type="button" variant="secondary" size="sm" disabled={!Number.isFinite(total) || offset + limit >= total} onClick={() => onPage(offset + limit)}>Next</Button>
      </div>
    </div>
  )
}

export function DataCard({ title, dataset, columns, onPage, selected, onSelect, hideStatus, note }) {
  const rows = dataset?.rows ?? []
  const chosen = selected?.table === title ? selected.row : null
  return (
    <div className="ae-block">
      <div className="tl-aligned-header ae-block-head">
        <h3>{title}</h3>
        {note ? <span className="ae-note">{note}</span> : null}
        {hideStatus ? null : <StatusText status={dataset?.dataset_status} asOf={dataset?.as_of} />}
        <ExportLink filename={`${title.replaceAll(' ', '-')}.csv`} columns={columns} rows={rows} />
      </div>
      <div className="tl-internal-scroll ae-table-wrap">
        <table className="tl-table">
          <thead>
            <tr>{columns.map((column) => <th key={column} className={NUMERIC.has(column) ? 'r' : undefined}>{headerText(column)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={columns.length}>No rows</td></tr>
            ) : rows.map((row, index) => (
              <tr key={`${title}-${index}`} className={onSelect ? 'tl-row-click' : undefined} aria-selected={chosen === row || undefined} onClick={() => onSelect?.({ table: title, row })}>
                {columns.map((column) => <td key={column} className={NUMERIC.has(column) ? 'r' : undefined}>{cellText(column, row[column])}</td>)}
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
    <div className="ae-block ae-json">
      <h3>{record ? `Selected row · ${record.table}` : 'Selected row'}</h3>
      <pre>{record ? JSON.stringify(record.row, null, 2) : 'No row selected'}</pre>
    </div>
  )
}

export function FilterField({ label, value, onChange, placeholder }) {
  return (
    <label className="ae-filter">
      <span>{label}</span>
      <input className="tl-input tl-input--sm" placeholder={placeholder} value={value ?? ''} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}

export function SectionFrame({ id, title, state, children }) {
  return (
    <section id={id} className="tl-card-shell ae-section" aria-labelledby={`${id}-title`} aria-busy={state.loading || undefined}>
      <h2 id={`${id}-title`} className="tl-section-title">{title}</h2>
      {state.loading && !state.data ? <p className="ae-note">Loading…</p> : null}
      {state.error ? (
        <div className="tl-notice tl-notice--error tl-aligned-header" role="alert">
          <span>Request failed: {state.error.serverMessage || state.error.message || 'unavailable'}</span>
          <Button type="button" variant="secondary" size="sm" onClick={state.retry}>Retry</Button>
        </div>
      ) : null}
      {state.data ? children : null}
    </section>
  )
}

const formatTick = (value) => Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })

export function toPoints(rows, timeKey, valueKey) {
  return (rows ?? []).map((row) => ({ t: row[timeKey], v: Number(row[valueKey]) })).filter((point) => Number.isFinite(point.v))
}

export function SeriesChart({ title, label, secondaryLabel, points, secondary }) {
  return (
    <div className="ae-block">
      <div className="ae-block-head"><h3>{title}</h3></div>
      {points?.length ? (
        <ValueChart label={label} secondaryLabel={secondaryLabel} points={points} secondaryPoints={secondary} formatValue={formatTick} formatTick={formatTick} height={220} />
      ) : (
        <div className="tl-chart-empty">{title}</div>
      )}
    </div>
  )
}

export function useRecord() {
  const [record, setRecord] = useState(null)
  return [record, setRecord]
}
