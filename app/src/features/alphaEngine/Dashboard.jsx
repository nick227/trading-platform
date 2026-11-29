import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ratioPct } from '../../ui/format'
import { DataCard } from './consoleParts'
import ForecastTable from './ForecastTable'
import RangeChart from './RangeChart'
import { discoveryRows, forecastStockCount, rangeRows } from './forecastView'
import { useConsoleSection } from './useConsoleSection'
import { evidenceLabel, experimentalResults, headlineFigures, resultName } from './summaryText'

const RANGES = ['ticker', 'horizon_sessions', 'reference_price', 'lower80', 'median', 'upper80', 'median_move_pct', 'feature_session']
const STRATEGIES = ['label', 'evidence', 'hit_rate', 'baseline_always_up', 'edge_vs_baseline', 'n']
const DISCOVERIES = ['symbol', 'strategy_type', 'reason', 'session']
const HORIZONS = [5, 21]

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
  const [ticker, setTicker] = useState('')
  const [horizon, setHorizon] = useState(5)
  const forecasts = useConsoleSection('forecasts', { limit: 8 })
  const discovery = useConsoleSection('discovery', { limit: 8 })
  const listed = forecasts.data?.latest?.rows ?? []
  const symbols = [...new Set(listed.map((row) => row.ticker).filter(Boolean))]
  const focus = ticker || symbols[0] || ''
  const detail = useConsoleSection('forecasts', { ticker: focus, horizon, limit: 1 })
  const market = useConsoleSection('market', { ticker: focus, timeframe: '1d', limit: 1 })
  const forecast = (detail.data?.latest?.rows ?? []).find((row) => row.ticker === focus && Number(row.horizon_sessions) === horizon)
  const bars = market.data?.bars?.ticker === focus ? market.data.bars.rows : []
  const chartReady = Boolean(forecast) && !detail.loading && !(market.loading && !bars.length)
  return (
    <div className="ae-board">
      <Headlines summary={summary} stockCount={forecastStockCount(summary, forecasts.data?.latest)} />
      <section className="ae-panel">
        {forecasts.data ? <ForecastTable title="Latest stock forecasts" columns={RANGES} rows={rangeRows(listed)} filename="latest-forecasts.csv" empty="No price range is stored." /> : <p className="ae-note">Loading…</p>}
        <p className="ae-note">Median price is the historical drift over the forecast period. It is not a price target.</p>
        <Link to="/alpha-engine/performance">Range coverage</Link>
      </section>
      <section className="ae-panel">
        <div className="ae-block-head">
          <h2>Forecast results</h2>
          <div className="ae-symbol-row">
            {HORIZONS.map((value) => (
              <button key={value} type="button" aria-pressed={horizon === value} onClick={() => setHorizon(value)}>{value} sessions</button>
            ))}
            {symbols.map((symbol) => (
              <button key={symbol} type="button" aria-pressed={symbol === focus} onClick={() => setTicker(symbol)}>{symbol}</button>
            ))}
          </div>
        </div>
        {chartReady ? <RangeChart ticker={focus} bars={bars} forecast={forecast} horizon={horizon} /> : <p className="ae-note">Loading…</p>}
      </section>
      <section className="ae-panel">
        <DataCard title="Strategy effectiveness" hideStatus dataset={{ rows: strategyRows(summary) }} columns={STRATEGIES} />
        <p className="ae-note">Accuracy is the share of evaluated predictions that matched the later direction. Above baseline is that share minus always buying.</p>
        <Link to="/alpha-engine/performance">All comparisons</Link>
      </section>
      <section className="ae-panel">
        {discovery.data ? <DataCard title="Latest discoveries" hideStatus dataset={{ rows: discoveryRows(discovery.data?.candidates?.rows) }} columns={DISCOVERIES} /> : <p className="ae-note">Loading…</p>}
        <p className="ae-note">Each screen is dated for the next trading session after the last close.</p>
        <Link to="/alpha-engine/research">Research</Link>
      </section>
      <Activity summary={summary} discovery={discovery.data} />
    </div>
  )
}
