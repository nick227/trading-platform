import { plural, ratioPct, tone } from '../../ui/format'
import { DataCard, ExportLink } from './consoleParts'
import { plainName, signedRatio } from './display'
import { edgeText, evidenceLabel, horizonText, rowsWhere, validationLabel } from './summaryText'

const ACCURACY = ['evidence', 'horizon', 'n', 'hit_rate', 'baseline_always_up', 'edge_vs_baseline', 'mean_signed_return', 'validation']
const ERRORS = ['strategy_id', 'n', 'direction_hit_rate', 'mean_abs_total_return_error', 'evidence']
const DISCOVERY = ['strategy', 'horizon_sessions', 'n', 'hit_rate', 'mean_signed_return', 'mean_excess_vs_spy', 'quality', 'validation']

function Axis({ value, scale }) {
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

function AccuracyRows({ rows }) {
  if (!rows.length) return null
  const scale = Math.max(0.05, ...rows.map((row) => Math.abs(Number(row.edge_vs_baseline) || 0)))
  return (
    <div className="ae-forecasts">
      {rows.map((row) => (
        <div key={`${row.evidence}-${row.horizon}-${row.strategy_id || ''}`} className="ae-forecast">
          <span>{horizonText(row.horizon)} · {evidenceLabel(row.evidence)} · {plural(row.n, 'outcome')}</span>
          <div className="ae-axis-row">
            <span>Versus always buying</span>
            <Axis value={row.edge_vs_baseline} scale={scale} />
            <b className={`tl-num ${tone(row.edge_vs_baseline)}`}>{edgeText(row.edge_vs_baseline)}</b>
          </div>
          <p className="ae-read">{ratioPct(row.hit_rate)} hit rate, {ratioPct(row.baseline_always_up)} always buying. {validationLabel(row.validation)}. Average signed return {signedRatio(row.mean_signed_return)}.</p>
        </div>
      ))}
    </div>
  )
}

function Publication({ publication }) {
  if (!publication?.strategy) return null
  return (
    <p className="ae-read">
      {plainName(publication.strategy)} holdout {ratioPct(publication.holdout_hit_rate)} against {ratioPct(publication.baseline_always_up)} always buying
      {publication.holdout_signals != null ? `, ${plural(publication.holdout_signals, 'signal')}` : ''}. {validationLabel(publication.verdict === 'beat_baseline' ? 'passes' : 'hit_rate_not_above_baseline')}. {evidenceLabel(publication.evidence)}. Not a validated forecast.
    </p>
  )
}

export function HistoricalResearch({ summary }) {
  const historical = rowsWhere(summary?.prediction_accuracy?.by_evidence_and_horizon, 'historical_simulation')
  const errors = summary?.forecast_error?.historical_simulation ?? []
  const discovery = summary?.strategy_effectiveness?.discovery ?? []
  const suspect = discovery.filter((row) => row.quality === 'suspect')
  return (
    <section className="ae-panel ae-panel--history">
      <div className="ae-block-head">
        <h2>Historical simulations</h2>
        <ExportLink filename="historical-accuracy.csv" columns={ACCURACY} rows={historical} />
      </div>
      <p className="ae-read">Measured on past data. A simulation can look strong and still fail the rule for a validated forecast.</p>
      <Publication publication={summary?.research_publication} />
      <AccuracyRows rows={historical} />
      {errors.length ? (
        <DataCard title="Forecast error" note="Historical simulation. Forward forecast error is not available." dataset={{ rows: errors, dataset_status: 'stale' }} columns={ERRORS} />
      ) : null}
      {discovery.length ? (
        <details className="ae-details">
          <summary className={suspect.length ? 'ae-flag' : undefined}>{suspect.length} of {discovery.length} discovery {discovery.length === 1 ? 'group is' : 'groups are'} unreliable</summary>
          <DataCard title="Discovery groups" hideStatus dataset={{ rows: discovery }} columns={DISCOVERY} />
          {suspect.flatMap((row) => row.quality_flags ?? []).map((flag) => <p key={flag} className="ae-flag">{flag}</p>)}
        </details>
      ) : null}
    </section>
  )
}

export function ResearchGaps({ summary }) {
  const gaps = summary?.unavailable ?? []
  if (!gaps.length) return null
  return (
    <section className="ae-panel">
      <div className="ae-block-head"><h2>Not calculated</h2></div>
      <div className="ae-statements">
        {gaps.map((gap) => (
          <p key={gap.metric}><b>{gap.metric.replaceAll('_', ' ')}</b><span>{gap.reason}</span></p>
        ))}
      </div>
    </section>
  )
}
