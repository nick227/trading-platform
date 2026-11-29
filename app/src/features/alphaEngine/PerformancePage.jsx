import { ratioPct } from '../../ui/format'
import { DataCard } from './consoleParts'
import { plainName } from './display'
import { EdgeChart } from './charts'
import { evidenceLabel, horizonText, rowsWhere, validationLabel } from './summaryText'

const ACCURACY = ['evidence', 'horizon', 'n', 'hit_rate', 'baseline_always_up', 'edge_vs_baseline', 'mean_signed_return', 'validation']
const ERRORS = ['strategy_id', 'n', 'direction_hit_rate', 'mean_abs_total_return_error', 'evidence']
const RANGES = ['horizon_sessions', 'evidence', 'coverage80', 'coverage50', 'mean_width80_pct', 'status', 'forecasts']

function Accuracy({ title, rows }) {
  if (!rows.length) return null
  return (
    <section className="ae-panel">
      <div className="ae-block-head"><h2>{title}</h2></div>
      <EdgeChart rows={rows.map((row) => ({ ...row, label: `All methods ${horizonText(row.horizon)}` }))} />
      <DataCard title={`${title} records`} hideStatus dataset={{ rows }} columns={ACCURACY} />
    </section>
  )
}

export default function PerformancePage({ summary }) {
  const accuracy = summary.prediction_accuracy?.by_evidence_and_horizon ?? []
  const errors = summary.forecast_error?.historical_simulation ?? []
  const strategies = summary.strategy_effectiveness?.predictions ?? []
  const calibration = summary.strategy_effectiveness?.calibration ?? []
  const ranges = summary.price_range_forecasts
  const rangeRows = [...(ranges?.historical_simulation ?? []), ...(ranges?.forward ?? [])]
  return (
    <div className="ae-board">
      <Accuracy title="Forward accuracy" rows={rowsWhere(accuracy, 'forward')} />
      <Accuracy title="Historical accuracy" rows={rowsWhere(accuracy, 'historical_simulation')} />
      <section className="ae-panel">
        <DataCard title="Forecast error" note="Historical simulation. Forward forecast error is not available." dataset={{ rows: errors, dataset_status: errors.length ? 'stale' : 'empty' }} columns={ERRORS} />
      </section>
      <section className="ae-panel">
        <div className="ae-block-head"><h2>Strategy comparison</h2></div>
        <EdgeChart rows={strategies.slice(0, 8)} />
        <DataCard title="Strategy accuracy" hideStatus dataset={{ rows: strategies }} columns={['strategy_id', 'horizon', 'evidence', 'n', 'hit_rate', 'baseline_always_up', 'edge_vs_baseline', 'validation']} />
      </section>
      {ranges ? (
        <section className="ae-panel">
          <div className="ae-block-head"><h2>Price-range coverage</h2></div>
          <p className="ae-read">Share of later closes that landed inside the 80% and 50% ranges. Width is the range as a fraction of the reference price.</p>
          {rangeRows.length === 0 ? <p className="ae-read">No price-range coverage is stored.</p> : rangeRows.map((row) => (
            <p key={`${row.evidence}-${row.horizon_sessions}`} className="ae-read">{horizonText(row.horizon_sessions)} · {evidenceLabel(row.evidence)} · 80% {ratioPct(row.coverage80)} · 50% {ratioPct(row.coverage50)} · {validationLabel(row.status)}</p>
          ))}
          <DataCard title="Price range coverage" hideStatus dataset={{ rows: rangeRows }} columns={RANGES} />
        </section>
      ) : (
        <section className="ae-panel"><h2>Price-range coverage</h2><p className="ae-read">Price-range coverage is not in this summary yet.</p></section>
      )}
      {calibration.length ? (
        <section className="ae-panel">
          <DataCard title="Calibration" note="Historical simulation" dataset={{ rows: calibration }} columns={['strategy_id', 'horizon', 'sample_size', 'realized_accuracy', 'brier', 'calibration_score']} />
        </section>
      ) : null}
      {summary.strategy_effectiveness?.forward?.length ? (
        <section className="ae-panel">
          <div className="ae-block-head"><h2>Forward strategies</h2></div>
          {summary.strategy_effectiveness.forward.map((row) => (
            <p key={`${row.strategy}-${row.horizon}`} className="ae-read">{plainName(row.strategy)} · {horizonText(row.horizon)} · {ratioPct(row.hit_rate)} versus {ratioPct(row.baseline_always_up)} · {validationLabel(row.validation)}</p>
          ))}
        </section>
      ) : null}
    </div>
  )
}
