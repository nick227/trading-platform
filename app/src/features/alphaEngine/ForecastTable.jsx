import { useState } from 'react'
import { columnLabel, displayValue } from './display'
import { sortRows } from './forecastRows'
import { ExportLink, Pager } from './consoleParts'

const BASE = ['ticker', 'strategy_id', 'prediction', 'horizon', 'entry_price', 'confidence', 'timestamp']
const RANGE = ['range_low', 'range_median', 'range_high']

const TEXT = new Set(['ticker', 'strategy_id', 'prediction', 'symbol', 'strategy_type', 'reason', 'horizon', 'horizon_sessions', 'feature_session', 'session', 'experimental_tilt'])

export default function ForecastTable({ rows, dataset, onPage, filename = 'predictions.csv', title = 'Predictions', columns: chosen, empty = 'No prediction is stored.' }) {
  const [sort, setSort] = useState({ key: 'ticker', dir: 'asc' })
  const ranged = (rows ?? []).some((row) => row.range_low != null)
  const base = chosen ?? BASE
  const columns = ranged ? [...base, ...RANGE.filter((column) => !base.includes(column))] : base
  const ordered = sortRows(rows, sort)
  const toggle = (key) => setSort((current) => ({ key, dir: current.key === key && current.dir === 'asc' ? 'desc' : 'asc' }))
  return (
    <div className="ae-block">
      <div className="ae-block-head">
        <h2>{title}</h2>
        <ExportLink filename={filename} columns={columns} rows={ordered} />
      </div>
      <div className="tl-internal-scroll ae-table-wrap">
        <table className="tl-table">
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column} className={TEXT.has(column) ? undefined : 'r'} aria-sort={sort.key === column ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="ae-sort" onClick={() => toggle(column)}>{columnLabel(column)}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ordered.length === 0 ? (
              <tr><td colSpan={columns.length}>{empty}</td></tr>
            ) : ordered.map((row, index) => (
              <tr key={`${row.ticker}-${row.horizon ?? row.horizon_sessions}-${row.feature_session || row.timestamp || index}`}>
                {columns.map((column) => (
                  <td key={column} className={TEXT.has(column) ? undefined : 'r'}>{displayValue(column, row[column])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {onPage ? <Pager dataset={dataset} onPage={onPage} /> : null}
    </div>
  )
}
