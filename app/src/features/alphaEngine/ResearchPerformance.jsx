import { ratioPct } from '../../ui/format'
import { DataCard, StatusText } from './consoleParts'
import { horizonLabel, plainName, signedRatio } from './display'
import { forecastSummary, performanceSummary } from './researchBatch'

function tone(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || Math.abs(number) < 0.0005) return ''
  return number > 0 ? 'tl-pos' : 'tl-neg'
}

function magnitude(value) {
  return signedRatio(Math.abs(Number(value))).replace(/^[+−]/, '')
}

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

function ReturnAxis({ label, value, scale }) {
  return (
    <div className="ae-axis-row">
      <span>{label}</span>
      <Axis value={value} scale={scale} />
      <b className={`tl-num ${tone(value)}`}>{signedRatio(value)}</b>
    </div>
  )
}

function DiscoveryPerformance({ dataset }) {
  const rows = dataset?.rows ?? []
  if (!rows.length) return null
  const horizon = dataset?.horizon_days != null ? horizonLabel(`${dataset.horizon_days}d`) : null
  const scale = rows.reduce((max, row) => Math.max(max, Math.abs(Number(row.avg_return) || 0)), 0) || 1
  return (
    <section className="ae-panel">
      <div className="ae-block-head">
        <h2>Discovery Performance{horizon ? `, ${horizon}` : ''}</h2>
        <StatusText status={dataset?.dataset_status} asOf={dataset?.as_of} />
      </div>
      <p className="ae-read">Average return after the screen, drawn from zero. A win rate without a return does not say whether the screen made money.</p>
      <div className="ae-forecasts">
        {rows.map((row) => (
          <div key={row.strategy} className="ae-forecast">
            <span>{plainName(row.strategy)} · {ratioPct(row.win_rate)} of {row.n} finished up</span>
            <ReturnAxis label="Return" value={row.avg_return} scale={scale} />
          </div>
        ))}
      </div>
    </section>
  )
}

function ForecastAccuracy({ dataset }) {
  const rows = dataset?.rows ?? []
  const summary = forecastSummary(rows)
  if (!summary) return null
  const scale = rows.reduce((max, row) => Math.max(max, Math.abs(Number(row.total_return_pred) || 0), Math.abs(Number(row.total_return_actual) || 0)), 0) || 1
  return (
    <section className="ae-panel">
      <div className="ae-block-head">
        <h2>Forecast Accuracy</h2>
        <StatusText status={dataset?.dataset_status} asOf={dataset?.as_of} />
      </div>
      <p className="ae-read">
        {summary.matched} of {summary.count} matched the later direction. Average miss {magnitude(summary.meanError)}. Mean predicted {signedRatio(summary.meanPredicted)}, mean actual {signedRatio(summary.meanActual)}. This is the stored sample, not an engine-wide score.
      </p>
      <div className="ae-forecasts">
        {rows.map((row, index) => (
          <div key={`${row.ticker}-${row.strategy_id}-${index}`} className="ae-forecast">
            <span>{row.ticker} · {plainName(row.strategy_id)} · {row.timeframe}</span>
            <ReturnAxis label="Predicted" value={row.total_return_pred} scale={scale} />
            <ReturnAxis label="Actual" value={row.total_return_actual} scale={scale} />
          </div>
        ))}
      </div>
    </section>
  )
}

function HistoricalPerformance({ dataset }) {
  const rows = dataset?.rows ?? []
  const summary = performanceSummary(rows)
  if (!summary) return null
  return (
    <section className="ae-panel">
      <div className="ae-block-head">
        <h2>Historical Strategy Performance</h2>
        <StatusText status={dataset?.dataset_status} asOf={dataset?.as_of} />
      </div>
      <p className="ae-read">Highest stored accuracy, not a holdout. Average return {signedRatio(summary.meanReturn)} across {summary.count === 1 ? '1 row' : `${summary.count} rows`}.</p>
      <details className="ae-details">
        <summary>Accuracy rows</summary>
        <DataCard title="Stored rows" hideStatus dataset={dataset} columns={['strategy_id', 'horizon', 'prediction_count', 'accuracy', 'avg_return']} />
      </details>
    </section>
  )
}

export default function ResearchPerformance({ data }) {
  if (!data) return null
  return (
    <>
      <DiscoveryPerformance dataset={data.discovery} />
      <ForecastAccuracy dataset={data.scores} />
      <HistoricalPerformance dataset={data.strategies} />
    </>
  )
}
