import { Link } from 'react-router-dom'
import { plural, ratioPct } from '../../ui/format'
import { plainName } from './display'
import { EdgeChart } from './charts'
import ForecastTable from './ForecastTable'
import { useConsoleSection } from './useConsoleSection'
import {
  evidenceLabel, experimentalResults, figureBaseline, figureCount, figureRate, horizonText, validationLabel, verifiedFigures,
} from './summaryText'

function comparisonRows(summary) {
  const experimental = experimentalResults(summary)
  if (experimental.length) return { title: 'Experimental', note: 'Strongest stored edges, including results that have not passed validation.', rows: experimental.slice(0, 6) }
  const stored = (summary.prediction_accuracy?.by_evidence_and_horizon ?? []).filter((row) => row.n >= 30 && row.edge_vs_baseline != null)
  return { title: 'Measured edges', note: 'Stored accuracy against the always-buy baseline. The ranked experimental list is not in this summary yet.', rows: stored.slice(0, 6) }
}

function Hero({ summary }) {
  const verified = verifiedFigures(summary)
  const lead = verified[0]
  const comparison = comparisonRows(summary)
  return (
    <section className="ae-panel ae-hero">
      <div className="ae-conclusion">
        <p className="ae-kicker">Verified</p>
        {lead ? (
          <>
            <p className="ae-advantage">{ratioPct(figureRate(lead))}</p>
            <p className="ae-status-lead">{plainName(lead.strategy || lead.label)}{lead.horizon ? ` · ${horizonText(lead.horizon)}` : ''}</p>
            <p className="ae-read">Baseline {ratioPct(figureBaseline(lead))}. {evidenceLabel(lead.evidence)}. {validationLabel(lead.validation || 'passes')}. {figureCount(lead) != null ? plural(figureCount(lead), 'outcome') : ''}</p>
          </>
        ) : (
          <>
            <p className="ae-status-lead">No verified result</p>
            <p className="ae-read">A headline figure appears here when forward evidence or a publication beats its baseline. The comparisons beside it stay visible either way.</p>
          </>
        )}
        {verified.length > 1 ? verified.slice(1).map((item) => (
          <p key={`${item.strategy}-${item.horizon}`} className="ae-read">{plainName(item.strategy)} {ratioPct(figureRate(item))} versus {ratioPct(figureBaseline(item))}</p>
        )) : null}
      </div>
      <div className="ae-activity">
        <p className="ae-kicker">{comparison.title}</p>
        <p className="ae-read">{comparison.note}</p>
        <EdgeChart rows={comparison.rows} />
        <Link to="/alpha-engine/performance">Performance</Link>
      </div>
    </section>
  )
}

function Findings({ summary }) {
  const findings = summary.latest_findings ?? []
  const publication = summary.research_publication
  return (
    <section className="ae-panel">
      <div className="ae-block-head"><h2>Research summary</h2><Link to="/alpha-engine/research">Research</Link></div>
      {publication?.strategy ? (
        <p className="ae-read">{plainName(publication.strategy)} holdout {ratioPct(publication.holdout_hit_rate)} against {ratioPct(publication.baseline_always_up)} always buying. {validationLabel(publication.verdict)}. {evidenceLabel(publication.evidence)}.</p>
      ) : null}
      <div className="ae-statements">
        {findings.slice(0, 4).map((finding) => <p key={finding.kind}><b>{plainName(finding.kind)}</b><span>{finding.finding}</span></p>)}
      </div>
    </section>
  )
}

function Discovery({ summary }) {
  const rows = summary.strategy_effectiveness?.discovery ?? []
  const suspect = rows.filter((row) => row.quality === 'suspect')
  return (
    <section className="ae-panel">
      <div className="ae-block-head"><h2>Discovery</h2><Link to="/alpha-engine/research">Details</Link></div>
      {suspect.length ? <p className="ae-flag">{suspect.length} of {rows.length} {rows.length === 1 ? 'group is' : 'groups are'} unreliable</p> : <p className="ae-read">{rows.length ? `${rows.length} outcome groups` : 'No discovery outcome is stored.'}</p>}
      {rows.slice(0, 4).map((row) => (
        <p key={`${row.strategy}-${row.horizon_sessions}`} className="ae-read">{plainName(row.strategy)} · {horizonText(row.horizon_sessions)} · {ratioPct(row.hit_rate)} · {row.quality === 'suspect' ? 'Unreliable' : validationLabel(row.validation)}</p>
      ))}
    </section>
  )
}

function Ranges({ summary }) {
  const ranges = summary.price_range_forecasts
  if (!ranges) return null
  const rows = [...(ranges.historical_simulation ?? []), ...(ranges.forward ?? [])]
  return (
    <section className="ae-panel">
      <div className="ae-block-head"><h2>Price ranges</h2><Link to="/alpha-engine/performance">Coverage</Link></div>
      <p className="ae-read">Coverage of the stored 80% price range. The median is a historical drift, not a direction or a price target.</p>
      {rows.length === 0 ? <p className="ae-read">No price-range coverage is stored.</p> : rows.map((row) => (
        <p key={`${row.evidence}-${row.horizon_sessions}`} className="ae-read">{horizonText(row.horizon_sessions)} · {evidenceLabel(row.evidence)} · 80% coverage {ratioPct(row.coverage80)} · {validationLabel(row.status)}</p>
      ))}
    </section>
  )
}

export default function Dashboard({ summary }) {
  const predictions = useConsoleSection('predictions', { limit: 6 })
  const pending = summary.prediction_accuracy?.forward_pending
  return (
    <div className="ae-board">
      <Hero summary={summary} />
      <div className="ae-mosaic">
        <Findings summary={summary} />
        <Discovery summary={summary} />
        <section className="ae-panel">
          <div className="ae-block-head"><h2>Open forecasts</h2></div>
          <p className="ae-advantage ae-advantage--compact">{pending ?? '—'}</p>
          <p className="ae-read">Forecasts still waiting for their horizon. Directional calls are listed below; the full table is its own page.</p>
          <Link to="/alpha-engine/predictions">Full results</Link>
        </section>
      </div>
      <Ranges summary={summary} />
      <section className="ae-panel">
        {predictions.loading && !predictions.data ? <p className="ae-note">Loading…</p> : null}
        {predictions.error ? <p className="ae-read">Predictions could not be loaded.</p> : null}
        {predictions.data ? <ForecastTable title="Latest predictions" rows={predictions.data.records?.rows} filename="prediction-preview.csv" /> : null}
      </section>
    </div>
  )
}
