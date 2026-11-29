import { plural } from '../../ui/format'
import { DataCard, StatusText } from './consoleParts'
import { directionLabel, horizonLabel, plainName } from './display'
import { predictionGroups } from './researchBatch'

function methodName(value) {
  return plainName(String(value ?? '').replaceAll('-', ' '))
}

function callColumns(calls) {
  const columns = ['ticker', 'entry_price', 'momentum']
  if (calls.some((call) => call.predicted_return != null)) columns.push('predicted_return')
  return columns
}

export function PredictionMethods({ rows }) {
  const groups = predictionGroups(rows)
  if (!groups.length) return null
  const widest = groups[0].count
  return (
    <div className="ae-block">
      <div className="ae-block-head">
        <h2 className="tl-section-title">Latest predictions</h2>
        <span className="ae-note">{plural(rows.length, 'prediction')}</span>
      </div>
      <div className="ae-compares">
        {groups.map((group) => (
          <div key={group.strategy} className="ae-compare ae-batch">
            <span>{methodName(group.strategy)}</span>
            <span className="ae-track" aria-hidden="true"><span style={{ width: `${(group.count / widest) * 100}%` }} /></span>
            <b className="tl-num">{group.count}</b>
          </div>
        ))}
      </div>
    </div>
  )
}

export function DiscoveryMethods({ rows }) {
  if (!rows?.length) return null
  return (
    <div className="ae-block">
      <div className="ae-block-head">
        <h2 className="tl-section-title">Research methods</h2>
      </div>
      <div className="ae-methods">
        {rows.map((row) => (
          <div key={row.strategy_type} className="ae-method">
            <span>{plainName(row.strategy_type)}</span>
            <StatusText status={row.dataset_status} asOf={row.as_of} />
            <b className="tl-num">{Number(row.candidate_count || 0).toLocaleString('en-US')}</b>
            <span className="ae-note">stored candidates</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function PublishedMethod({ publication }) {
  const calls = publication?.calls ?? []
  if (!publication || publication.dataset_status === 'empty' || publication.dataset_status === 'unavailable') return null
  const signal = [directionLabel(publication.direction), horizonLabel(publication.horizon), publication.call_count != null ? plural(publication.call_count, 'symbol') : null].filter(Boolean).join(' · ')
  return (
    <div className="ae-block">
      <div className="ae-block-head">
        <h2 className="tl-section-title">{plainName(publication.strategy)}</h2>
        <span className="ae-note">One published method. This signal is not a recommendation.</span>
      </div>
      <p className="ae-note">{signal}</p>
      <DataCard
        title="Symbols in this signal"
        hideStatus
        note={publication.call_count > calls.length ? `${calls.length} of ${publication.call_count}` : null}
        dataset={{ rows: calls }}
        columns={callColumns(calls)}
      />
    </div>
  )
}
