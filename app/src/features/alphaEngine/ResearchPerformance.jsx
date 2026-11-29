import { ratioPct } from '../../ui/format'
import { DataCard, ExportLink, StatusText } from './consoleParts'
import { horizonLabel, plainName, signedRatio } from './display'

const HISTORY = ['ticker', 'strategy_id', 'timeframe', 'total_return_pred', 'total_return_actual']

function WinRates({ dataset }) {
  const rows = dataset?.rows ?? []
  if (!rows.length) return null
  const horizon = dataset?.horizon_days != null ? horizonLabel(`${dataset.horizon_days}d`) : null
  return (
    <div className="ae-block">
      <div className="ae-block-head">
        <h2 className="tl-section-title">{horizon ? `Screen outcomes, ${horizon}` : 'Screen outcomes'}</h2>
        <StatusText status={dataset?.dataset_status} asOf={dataset?.as_of} />
      </div>
      <div className="ae-compares">
        <div className="ae-compare ae-compare-key">
          <span>Screen</span>
          <span />
          <span>Win rate</span>
          <span>Return</span>
          <span>Samples</span>
        </div>
        {rows.map((row) => (
          <div key={row.strategy} className="ae-compare">
            <span>{plainName(row.strategy)}</span>
            <span className="ae-track" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, Number(row.win_rate) * 100))}%` }} /></span>
            <b className="tl-num">{ratioPct(row.win_rate)}</b>
            <span className="tl-num">{signedRatio(row.avg_return)}</span>
            <span className="ae-note">{row.n}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function ForecastChart({ dataset }) {
  const rows = dataset?.rows ?? []
  if (!rows.length) return null
  const scale = rows.reduce((max, row) => Math.max(max, Math.abs(Number(row.total_return_pred) || 0), Math.abs(Number(row.total_return_actual) || 0)), 0) || 1
  return (
    <div className="ae-block">
      <div className="ae-block-head">
        <h2 className="tl-section-title">Predicted and actual return</h2>
        <StatusText status={dataset?.dataset_status} asOf={dataset?.as_of} />
        <ExportLink filename="predicted-and-actual-return.csv" columns={HISTORY} rows={rows} />
      </div>
      <div className="ae-forecasts">
        {rows.map((row, index) => (
          <div key={`${row.ticker}-${row.strategy_id}-${index}`} className="ae-forecast">
            <span>{row.ticker} · {plainName(row.strategy_id)} · {row.timeframe}</span>
            <div className="ae-pair">
              <span className="ae-note">Predicted</span>
              <span className="ae-track" aria-hidden="true"><span style={{ width: `${(Math.abs(Number(row.total_return_pred) || 0) / scale) * 100}%` }} /></span>
              <b className="tl-num">{signedRatio(row.total_return_pred)}</b>
            </div>
            <div className="ae-pair">
              <span className="ae-note">Actual</span>
              <span className="ae-track" aria-hidden="true"><span style={{ width: `${(Math.abs(Number(row.total_return_actual) || 0) / scale) * 100}%` }} /></span>
              <b className="tl-num">{signedRatio(row.total_return_actual)}</b>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function ResearchPerformance({ data }) {
  if (!data) return null
  return (
    <>
      <WinRates dataset={data.discovery} />
      <ForecastChart dataset={data.scores} />
      {data.strategies?.rows?.length ? (
        <DataCard
          title="Stored accuracy"
          note="Not a holdout result."
          dataset={data.strategies}
          columns={['strategy_id', 'horizon', 'prediction_count', 'accuracy', 'avg_return']}
        />
      ) : null}
    </>
  )
}
