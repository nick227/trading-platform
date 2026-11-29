import { DataCard, FilterField, JsonRecord, SectionFrame, SeriesChart, toPoints, useRecord } from './consoleParts'

export default function PredictionsSection({ state, query, setQuery }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  const series = data?.series
  return (
    <SectionFrame id="predictions" title="Predictions" state={state}>
      <div className="ae-filters">
        <FilterField label="ticker" value={query.ticker} onChange={(ticker) => setQuery({ ...query, ticker, offset: 0, offset_scores: 0 })} />
        <FilterField label="run_id" value={query.run_id} onChange={(run_id) => setQuery({ ...query, run_id })} />
      </div>
      {data ? (
        <>
          <DataCard title="predictions" dataset={data.records} columns={['timestamp', 'ticker', 'prediction', 'confidence', 'horizon', 'entry_price', 'regime', 'strategy_id']} onPage={(offset) => setQuery({ ...query, offset })} onSelect={setRecord} selected={record} />
          <DataCard title="prediction_runs" dataset={data.runs} columns={['id', 'timeframe', 'regime', 'prediction_start', 'prediction_end', 'created_at']} onPage={(offset_runs) => setQuery({ ...query, offset_runs })} onSelect={setRecord} selected={record} />
          <h3>predicted vs actual</h3>
          <SeriesChart
            label="predicted"
            secondaryLabel="actual"
            points={toPoints(series?.predicted, 'timestamp', 'value')}
            secondary={toPoints(series?.actual, 'timestamp', 'value')}
            status={series?.dataset_status}
          />
          <DataCard title="prediction_scores" dataset={data.scores} columns={['ticker', 'strategy_id', 'timeframe', 'direction_hit_rate', 'total_return_pred', 'total_return_actual', 'total_return_error', 'efficiency_rating']} onPage={(offset_scores) => setQuery({ ...query, offset_scores })} onSelect={setRecord} selected={record} />
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
