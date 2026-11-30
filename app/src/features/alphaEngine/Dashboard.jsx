import { Link } from 'react-router-dom'
import { ratioPct } from '../../ui/format'
import { DataCard } from './consoleParts'
import ForecastTable from './ForecastTable'
import { discoveryRows, forecastStockCount, rangeRows } from './forecastView'
import { useConsoleSection } from './useConsoleSection'
import { evidenceLabel, experimentalResults, headlineFigures, resultName, validationLabel } from './summaryText'

const RANGES = ['ticker', 'horizon_sessions', 'reference_price', 'lower80', 'lower50', 'median', 'upper50', 'upper80', 'median_move_pct', 'experimental_tilt', 'feature_session']
const STRATEGIES = ['label', 'evidence', 'hit_rate', 'baseline_always_up', 'edge_vs_baseline', 'n', 'validation']
const DISCOVERIES = ['symbol', 'strategy_type', 'reason', 'session']

function Headlines({ summary, stockCount }) {
  const figures = headlineFigures(summary, stockCount)
  if (!figures.length) return null
  return (
    <section className="ae-panel" aria-label="Headline results">
      <div className="ae-headlines">
        {figures.map((figure) => (
          <div key={figure.key}>
            <b>{figure.kind === 'count' ? Number(figure.value).toLocaleString('en-US') : ratioPct(figure.value)}</b>
            <span className="ae-figure-label">{figure.label}</span>
            <span className="ae-figure-detail">{figure.detail}</span>
          </div>
        ))}
      </div>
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
    validation: validationLabel(row.validation),
  }))
}

function Activity({ summary, discovery }) {
  const screens = (discovery?.strategies?.rows ?? []).filter((row) => row.candidate_count > 0 && row.dataset_status === 'current')
  const scored = (summary.price_range_forecasts?.historical_simulation ?? []).reduce((sum, row) => sum + (Number(row.forecasts) || 0), 0)
  const items = [
    [summary.prediction_accuracy?.forward_pending, 'Open directional forecasts'],
    [screens.length || null, 'Screens with new candidates'],
    [scored || null, 'Range forecasts scored'],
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
  const forecasts = useConsoleSection('forecasts', { limit: 8 })
  const discovery = useConsoleSection('discovery', { limit: 8 })
  const listed = forecasts.data?.latest?.rows ?? []
  return (
    <div className="ae-board">
      <Headlines summary={summary} stockCount={forecastStockCount(summary, forecasts.data?.latest)} />
      <section className="ae-panel">
        {forecasts.data ? <ForecastTable title="Latest stock forecasts" columns={RANGES} rows={rangeRows(listed)} filename="latest-forecasts.csv" empty="No price range is stored." /> : <p className="ae-note">Loading…</p>}
        <p className="ae-note">The 50% and 80% prices are the forecast range. The median is typical historical drift. A 5-session tilt is experimental and is not supported.</p>
        <Link to="/admin/alpha-engine/performance">Range coverage</Link>
      </section>
      <section className="ae-panel">
        <DataCard title="Strategy effectiveness" hideStatus dataset={{ rows: strategyRows(summary) }} columns={STRATEGIES} />
        <p className="ae-note">Accuracy is the share of evaluated predictions that matched the later direction. Above baseline is that share minus always buying.</p>
        <Link to="/admin/alpha-engine/performance">All comparisons</Link>
      </section>
      <section className="ae-panel">
        {discovery.data ? <DataCard title="Latest discoveries" hideStatus dataset={{ rows: discoveryRows(discovery.data?.candidates?.rows) }} columns={DISCOVERIES} /> : <p className="ae-note">Loading…</p>}
        <p className="ae-note">Each screen is dated for the next trading session after the last close.</p>
        <Link to="/admin/alpha-engine/research">Research</Link>
      </section>
      <Activity summary={summary} discovery={discovery.data} />
    </div>
  )
}
