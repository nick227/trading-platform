import { DataCard } from './consoleParts'
import { useConsoleSection } from './useConsoleSection'

export default function DataPage({ summary }) {
  const brief = useConsoleSection('brief', {})
  const gaps = summary.unavailable ?? []
  const quarantined = summary.prediction_accuracy?.quarantined_excluded
  return (
    <div className="ae-board">
      <section className="ae-panel">
        <div className="ae-block-head"><h2>Not calculated</h2></div>
        {quarantined != null ? <p className="ae-read">{quarantined} quarantined outcomes are excluded from the accuracy figures.</p> : null}
        <div className="ae-statements">
          {gaps.map((gap) => <p key={gap.metric}><b>{gap.metric.replaceAll('_', ' ')}</b><span>{gap.reason}</span></p>)}
        </div>
      </section>
      <section className="ae-panel">
        <DataCard
          title="Stored strategy accuracy"
          note="Highest stored accuracy. Not a holdout and not compared with a baseline."
          dataset={brief.data?.strategies}
          columns={['strategy_id', 'horizon', 'prediction_count', 'accuracy', 'avg_return', 'updated_at']}
        />
      </section>
      <section className="ae-panel">
        <DataCard
          title="Score rows"
          note="Historical score sample."
          dataset={brief.data?.scores}
          columns={['ticker', 'strategy_id', 'timeframe', 'direction_hit_rate', 'total_return_pred', 'total_return_actual']}
        />
      </section>
    </div>
  )
}
