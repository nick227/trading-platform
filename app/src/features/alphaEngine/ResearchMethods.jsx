import { DataCard } from './consoleParts'
import { plainName } from './display'
import { evidenceLabel, explainForecast, horizonText, validationLabel } from './summaryText'
import { ratioPct } from '../../ui/format'

function forecastRows(records, publication) {
  const fromRecords = (records ?? []).map((row) => ({
    ticker: row.ticker,
    direction: row.prediction || row.direction,
    horizon: row.horizon,
    entry_price: row.entry_price,
    strategy: row.strategy_id || publication?.strategy,
  }))
  const seen = new Set(fromRecords.map((row) => `${row.ticker}|${row.strategy}|${row.horizon}`))
  const extra = (publication?.calls ?? []).flatMap((call) => {
    const row = { ticker: call.ticker, direction: call.direction, horizon: call.horizon, entry_price: call.entry_price, strategy: publication.strategy }
    const key = `${row.ticker}|${row.strategy}|${row.horizon}`
    if (seen.has(key)) return []
    seen.add(key)
    return [row]
  })
  return [...fromRecords, ...extra]
}

function groups(rows) {
  const grouped = new Map()
  for (const row of rows) {
    const key = `${row.strategy}|${row.horizon}`
    const group = grouped.get(key) || { strategy: row.strategy, horizon: row.horizon, rows: [] }
    group.rows.push(row)
    grouped.set(key, group)
  }
  return [...grouped.values()].sort((a, b) => b.rows.length - a.rows.length || String(a.strategy).localeCompare(String(b.strategy)))
}

function Explanation({ summary, strategy, horizon }) {
  const result = explainForecast(summary, strategy, horizon)
  if (!result || result.hit_rate == null) return <p className="ae-read">No scored result for this method yet.</p>
  return (
    <p className="ae-read">
      {evidenceLabel(result.evidence)}. Accuracy {ratioPct(result.hit_rate)}, baseline {ratioPct(result.baseline_always_up)}. {validationLabel(result.validation)}.
    </p>
  )
}

export function StockForecasts({ records, publication, summary, pending }) {
  const grouped = groups(forecastRows(records, publication))
  return (
    <section className="ae-panel">
      <div className="ae-block-head">
        <h2>Stock forecasts</h2>
        {pending != null ? <span className="ae-note">{pending} still open</span> : null}
      </div>
      {grouped.length === 0 ? <p className="ae-read">No stock forecast is stored.</p> : grouped.map((group) => (
        <div key={`${group.strategy}|${group.horizon}`} className="ae-forecast-group">
          <h3>{plainName(String(group.strategy || '').replaceAll('-', '_'))} · {horizonText(group.horizon)}</h3>
          <Explanation summary={summary} strategy={group.strategy} horizon={group.horizon} />
          <DataCard
            title={`${plainName(group.strategy)} symbols`}
            hideStatus
            dataset={{ rows: group.rows }}
            columns={['ticker', 'direction', 'horizon', 'entry_price']}
          />
        </div>
      ))}
    </section>
  )
}