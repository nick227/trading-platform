import { Link } from 'react-router-dom'
import { ratioPct } from '../../ui/format'
import { DataCard } from './consoleParts'
import ForecastTable from './ForecastTable'
import ResultChart from './ResultChart'
import { withRanges } from './forecastRows'
import { useConsoleSection } from './useConsoleSection'
import { edgeText, evidenceLabel, experimentalResults, headlineFigures, resultName } from './summaryText'

const FORECASTS = ['ticker', 'prediction', 'horizon', 'entry_price', 'strategy_id']
const STRATEGIES = ['label', 'evidence', 'hit_rate', 'baseline_always_up', 'edge_vs_baseline', 'n']
const DISCOVERIES = ['symbol', 'strategy_type', 'score', 'reason', 'as_of_date']

function Headlines({ summary }) {
  const figures = headlineFigures(summary)
  if (!figures.length) return null
  return (
    <section className="ae-headlines" aria-label="Headline results">
      {figures.map((figure) => (
        <div key={figure.key}>
          <b className={figure.kind === 'edge' && Math.abs(figure.value) >= 0.005 ? (figure.value < 0 ? 'tl-neg' : 'tl-pos') : undefined}>{figure.kind === 'edge' ? edgeText(figure.value) : ratioPct(figure.value)}</b>
          <span>{figure.label}</span>
          <span>{figure.detail}</span>
        </div>
      ))}
    </section>
  )
}

function strategyRows(summary) {
  const experimental = experimentalResults(summary)
  const source = experimental.length ? experimental : (summary.prediction_accuracy?.by_evidence_and_horizon ?? [])
  return source.slice(0, 8).map((row) => ({
    label: resultName(row),
    evidence: evidenceLabel(row.evidence),
    hit_rate: row.hit_rate,
    baseline_always_up: row.baseline_always_up,
    edge_vs_baseline: row.edge_vs_baseline,
    n: row.n,
  }))
}

function Activity({ summary, discovery }) {
  const screens = (discovery?.strategies?.rows ?? []).filter((row) => row.candidate_count > 0 && row.dataset_status === 'current')
  const items = [
    [summary.prediction_accuracy?.forward_pending, 'Open forecasts'],
    [screens.length || null, 'Screens with new candidates'],
  ].filter((item) => item[0] != null)
  if (!items.length) return null
  return (
    <section className="ae-panel">
      <h2>Research activity</h2>
      <div className="ae-activity-row">
        {items.map(([value, label]) => <p key={label}><b>{Number(value).toLocaleString('en-US')}</b><span>{label}</span></p>)}
      </div>
    </section>
  )
}

export default function Dashboard({ summary }) {
  const predictions = useConsoleSection('predictions', { limit: 8 })
  const forecasts = useConsoleSection('forecasts', { limit: 100 })
  const discovery = useConsoleSection('discovery', { limit: 8 })
  const forecastRows = withRanges(predictions.data?.records?.rows, forecasts.data?.latest?.rows)
  return (
    <div className="ae-board">
      <Headlines summary={summary} />
      <section className="ae-panel">
        <ForecastTable title="Latest stock forecasts" columns={FORECASTS} rows={forecastRows} filename="latest-forecasts.csv" />
        <Link to="/alpha-engine/predictions">All forecasts</Link>
      </section>
      <section className="ae-panel">
        <div className="ae-block-head"><h2>Forecast results</h2><Link to="/alpha-engine/performance">Performance</Link></div>
        {predictions.data ? <ResultChart predictions={predictions.data} /> : <p className="ae-note">Loading…</p>}
      </section>
      <section className="ae-panel">
        <DataCard title="Strategy effectiveness" hideStatus dataset={{ rows: strategyRows(summary) }} columns={STRATEGIES} />
        <Link to="/alpha-engine/performance">All comparisons</Link>
      </section>
      <section className="ae-panel">
        <DataCard title="Latest discoveries" hideStatus dataset={discovery.data?.candidates} columns={DISCOVERIES} />
        <Link to="/alpha-engine/research">Research</Link>
      </section>
      <Activity summary={summary} discovery={discovery.data} />
    </div>
  )
}
