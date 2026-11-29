import { ratioPct } from '../../ui/format'
import { DataCard, StatusText } from './consoleParts'
import { horizonLabel, plainName, signedRatio } from './display'

function WinRates({ dataset }) {
  const rows = dataset?.rows ?? []
  return (
    <div className="ae-block">
      <div className="ae-block-head">
        <h3 className="tl-section-title">{dataset?.horizon_days != null ? `Screen results, ${horizonLabel(`${dataset.horizon_days}d`)}` : 'Screen results'}</h3>
        <StatusText status={dataset?.dataset_status} asOf={dataset?.as_of} />
      </div>
      {rows.length === 0 ? <p className="ae-note">None stored</p> : (
        <div className="ae-compares">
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
      )}
    </div>
  )
}

export default function ResearchPerformance({ data }) {
  if (!data) return null
  return (
    <>
      <WinRates dataset={data.discovery} />
      <DataCard title="Strategy accuracy" dataset={data.strategies} columns={['strategy_id', 'horizon', 'prediction_count', 'accuracy', 'avg_return']} />
      <DataCard title="Predicted and actual return" dataset={data.scores} columns={['ticker', 'strategy_id', 'timeframe', 'direction_hit_rate', 'total_return_pred', 'total_return_actual']} />
    </>
  )
}
