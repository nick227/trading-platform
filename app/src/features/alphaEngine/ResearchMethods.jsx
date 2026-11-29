import { plural } from '../../ui/format'
import { DataCard, StatusText } from './consoleParts'
import { directionLabel, horizonLabel, plainName } from './display'
import { predictionGroups, statusTally } from './researchBatch'

function methodName(value) {
  return plainName(String(value ?? '').replaceAll('-', ' '))
}

function says(group) {
  const parts = Object.entries(group.directions).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  if (!parts.length) return `${plural(group.count, 'forecast')}, direction not stored`
  return parts.map(([direction, count]) => `${count} ${directionLabel(direction).toLowerCase()}`).join(', ')
}

function tallyLine(rows) {
  const tally = statusTally(rows)
  const labels = { current: 'current', stale: 'stale', empty: 'with no candidates', inactive: 'inactive', unavailable: 'unavailable' }
  return Object.entries(tally).map(([status, count]) => `${count} ${labels[status] || status}`).join(', ')
}

function callColumns(calls) {
  const columns = ['ticker', 'entry_price', 'momentum']
  if (calls.some((call) => call.predicted_return != null)) columns.push('predicted_return')
  return columns
}

export function PredictionMethods({ rows }) {
  const groups = predictionGroups(rows)
  if (!groups.length) return null
  return (
    <section className="ae-panel">
      <div className="ae-block-head">
        <h2>Latest Stock Forecasts</h2>
        <span className="ae-note">{plural(rows.length, 'forecast')}</span>
      </div>
      <p className="ae-read">Each line is what that method forecast, not how many rows it wrote.</p>
      <div className="ae-statements">
        {groups.map((group) => (
          <p key={group.strategy}><b>{methodName(group.strategy)}</b><span>{says(group)}</span></p>
        ))}
      </div>
    </section>
  )
}

export function DiscoveryMethods({ rows }) {
  if (!rows?.length) return null
  return (
    <section className="ae-panel">
      <div className="ae-block-head">
        <h2>Market Discovery</h2>
      </div>
      <p className="ae-read">{tallyLine(rows)}. Stored candidate totals are history, separate from the new discoveries above.</p>
      <details className="ae-details">
        <summary>Stored candidate counts</summary>
        <div className="ae-methods">
          {rows.map((row) => (
            <div key={row.strategy_type} className="ae-method">
              <span>{plainName(row.strategy_type)}</span>
              <StatusText status={row.dataset_status} asOf={row.as_of} />
              <b className="tl-num">{Number(row.candidate_count || 0).toLocaleString('en-US')}</b>
            </div>
          ))}
        </div>
      </details>
    </section>
  )
}

export function PublishedMethod({ publication }) {
  const calls = publication?.calls ?? []
  if (!publication || publication.dataset_status === 'empty' || publication.dataset_status === 'unavailable') return null
  const signal = [directionLabel(publication.direction), horizonLabel(publication.horizon), publication.call_count != null ? plural(publication.call_count, 'symbol') : null].filter(Boolean).join(' · ')
  return (
    <section className="ae-panel">
      <div className="ae-block-head">
        <h2>Published Research Signals</h2>
        <span className="ae-note">{plainName(publication.strategy)}</span>
      </div>
      <p className="ae-read">{signal}. This is one method’s signal, not a recommendation.</p>
      <details className="ae-details">
        <summary>Symbols in this signal</summary>
        <DataCard
          title="Symbols"
          hideStatus
          note={publication.call_count > calls.length ? `${calls.length} of ${publication.call_count}` : null}
          dataset={{ rows: calls }}
          columns={callColumns(calls)}
        />
      </details>
    </section>
  )
}
