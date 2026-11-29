import { DASH, plural, ratioPct } from '../../ui/format'
import { DataCard, StatusText } from './consoleParts'
import { directionLabel, horizonLabel, plainName, verdictLabel } from './display'

const VERDICT = {
  beat_baseline: 'tl-verdict tl-verdict--edge',
  edge_not_out_of_sample: 'tl-verdict tl-verdict--noedge',
  no_proven_edge: 'tl-verdict tl-verdict--noedge',
  not_evaluated: 'tl-verdict',
}

function callColumns(calls) {
  const columns = ['ticker', 'entry_price', 'momentum']
  if (calls.some((call) => call.predicted_return != null)) columns.push('predicted_return')
  return columns
}

export default function ResearchHero({ publication }) {
  const calls = publication?.calls ?? []
  const holdout = publication?.holdout
  if (!publication || publication.dataset_status === 'empty' || publication.dataset_status === 'unavailable') {
    return <p className="ae-note">{publication?.dataset_status === 'empty' ? 'No accepted research' : 'Research is unavailable'}</p>
  }
  return (
    <>
      <div className="ae-hero">
        <div>
          <StatusText status={publication.dataset_status} asOf={publication.as_of} />
          <p className="ae-call">{directionLabel(publication.direction)}</p>
          <p className="ae-horizon">{horizonLabel(publication.horizon)}</p>
          <p className="ae-note">
            {plainName(publication.strategy)}
            {publication.call_count != null ? ` · ${plural(publication.call_count, 'symbol')}` : ''}
          </p>
          <p className={VERDICT[publication.verdict] || VERDICT.not_evaluated}>{verdictLabel(publication.verdict)}</p>
        </div>
        <div className="ae-figures">
          <figure>
            <b className="tl-num">{ratioPct(publication.confidence)}</b>
            <figcaption>Holdout hit rate</figcaption>
          </figure>
          <figure>
            <b className="tl-num">{holdout ? ratioPct(holdout.baseline_rate) : DASH}</b>
            <figcaption>Always up</figcaption>
          </figure>
          <figure>
            <b className="tl-num">{holdout?.signals != null ? holdout.signals.toLocaleString() : DASH}</b>
            <figcaption>Signals checked</figcaption>
          </figure>
        </div>
      </div>
      <DataCard
        title="Symbols in this call"
        hideStatus
        note={publication.call_count > calls.length ? `${calls.length} of ${publication.call_count}` : null}
        dataset={{ rows: calls }}
        columns={callColumns(calls)}
      />
    </>
  )
}
