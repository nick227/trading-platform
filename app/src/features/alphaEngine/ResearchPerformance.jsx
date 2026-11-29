import { ratioPct } from '../../ui/format'
import { StatusText } from './consoleParts'
import { horizonLabel, plainName, signedRatio } from './display'

function WinRates({ dataset }) {
  const rows = dataset?.rows ?? []
  if (!rows.length) return null
  const horizon = dataset?.horizon_days != null ? horizonLabel(`${dataset.horizon_days}d`) : null
  return (
    <div className="ae-block">
      <div className="ae-block-head">
        <h2 className="tl-section-title">{horizon ? `How the screens have done, ${horizon}` : 'How the screens have done'}</h2>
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

export default function ResearchPerformance({ data }) {
  if (!data) return null
  return <WinRates dataset={data.discovery} />
}
