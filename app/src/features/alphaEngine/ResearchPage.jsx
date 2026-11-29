import { plural, ratioPct } from '../../ui/format'
import { DataCard } from './consoleParts'
import { plainName } from './display'
import { evidenceLabel, horizonText, validationLabel } from './summaryText'
import { useConsoleSection } from './useConsoleSection'

const DISCOVERY = ['strategy', 'horizon_sessions', 'n', 'hit_rate', 'mean_signed_return', 'mean_excess_vs_spy', 'quality', 'validation']

export default function ResearchPage({ summary }) {
  const brief = useConsoleSection('brief', {})
  const publication = summary.research_publication
  const discovery = summary.strategy_effectiveness?.discovery ?? []
  const suspect = discovery.filter((row) => row.quality === 'suspect')
  const findings = summary.latest_findings ?? []
  const ml = summary.ml
  const calls = brief.data?.publication?.calls ?? []
  return (
    <div className="ae-board">
      <section className="ae-panel">
        <div className="ae-block-head"><h2>Published research</h2></div>
        {publication?.strategy ? (
          <p className="ae-read">{plainName(publication.strategy)} holdout {ratioPct(publication.holdout_hit_rate)} against {ratioPct(publication.baseline_always_up)} always buying{publication.holdout_signals != null ? `, ${plural(publication.holdout_signals, 'signal')}` : ''}. {validationLabel(publication.verdict)}. {evidenceLabel(publication.evidence)}.</p>
        ) : <p className="ae-read">No publication is stored.</p>}
        {calls.length ? <DataCard title="Published signals" hideStatus dataset={{ rows: calls }} columns={['ticker', 'direction', 'horizon', 'entry_price', 'confidence', 'momentum', 'predicted_return']} /> : null}
      </section>
      <section className="ae-panel">
        <div className="ae-block-head"><h2>Findings</h2></div>
        <div className="ae-statements">
          {findings.map((finding) => <p key={`${finding.kind}-${finding.as_of || ''}`}><b>{plainName(finding.kind)}</b><span>{finding.finding}</span></p>)}
        </div>
      </section>
      <section className="ae-panel">
        <div className="ae-block-head"><h2>Discovery</h2></div>
        {suspect.length ? <p className="ae-flag">{suspect.length} of {discovery.length} discovery {discovery.length === 1 ? 'group is' : 'groups are'} unreliable</p> : null}
        <DataCard title="Discovery groups" hideStatus dataset={{ rows: discovery }} columns={DISCOVERY} />
        {suspect.flatMap((row) => row.quality_flags ?? []).map((flag) => <p key={flag} className="ae-flag">{flag}</p>)}
      </section>
      {ml ? (
        <section className="ae-panel">
          <div className="ae-block-head"><h2>Machine learning</h2></div>
          <p className="ae-read">{ml.models != null ? `${plural(ml.models, 'retained model')}. ` : ''}{ml.servable != null ? `${ml.servable} servable. ` : ''}{ml.inference_active ? 'Inference is active.' : 'Inference is inactive.'}</p>
          {ml.note ? <p className="ae-read">{ml.note}</p> : null}
        </section>
      ) : null}
    </div>
  )
}
