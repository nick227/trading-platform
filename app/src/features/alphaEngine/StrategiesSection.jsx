import { DataCard, FilterField, JsonRecord, SectionFrame, useRecord } from './consoleParts'

export default function StrategiesSection({ state, query, setQuery }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  return (
    <SectionFrame id="strategies" title="Strategies" state={state}>
      <div className="ae-filters">
        <FilterField label="track" value={query.track} onChange={(track) => setQuery({ ...query, track, offset: 0 })} />
        <FilterField label="status (strategies.status)" value={query.status} onChange={(status) => setQuery({ ...query, status, offset: 0 })} />
      </div>
      {data ? (
        <>
          <DataCard title="strategies" dataset={data.definitions} columns={['name', 'version', 'strategy_type', 'track', 'mode', 'status', 'active', 'backtest_score', 'live_score', 'stability_score']} onPage={(offset) => setQuery({ ...query, offset })} onSelect={setRecord} selected={record} />
          <DataCard title="strategy_performance" dataset={data.performance} columns={['strategy_id', 'horizon', 'prediction_count', 'accuracy', 'avg_return', 'avg_residual_alpha', 'updated_at']} onPage={(offset_performance) => setQuery({ ...query, offset_performance })} onSelect={setRecord} selected={record} />
          <DataCard title="regime_performance" dataset={data.regimes} columns={['regime', 'prediction_count', 'accuracy', 'avg_return', 'updated_at']} onSelect={setRecord} selected={record} />
          <DataCard title="strategy_stability" dataset={data.stability} columns={['strategy_id', 'backtest_accuracy', 'live_accuracy', 'stability_score', 'updated_at']} onSelect={setRecord} selected={record} />
          <DataCard title="promotion_events" dataset={data.evolution} columns={['created_at', 'strategy_id', 'event_type', 'prev_status', 'new_status']} onPage={(offset_evolution) => setQuery({ ...query, offset_evolution })} onSelect={setRecord} selected={record} />
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
