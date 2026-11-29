import { DataCard, FilterField, JsonRecord, SectionFrame, useRecord } from './consoleParts'

export default function DiscoverySection({ state, query, setQuery }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  return (
    <SectionFrame id="discovery" title="Discovery" state={state}>
      <div className="ae-filters">
        <FilterField label="strategy" value={query.strategy} onChange={(strategy) => setQuery({ ...query, strategy, offset: 0, offset_outcomes: 0 })} />
        <FilterField label="symbol" value={query.symbol} onChange={(symbol) => setQuery({ ...query, symbol, offset: 0, offset_outcomes: 0 })} />
        <FilterField label="as_of" placeholder="YYYY-MM-DD" value={query.as_of} onChange={(as_of) => setQuery({ ...query, as_of, offset: 0, offset_outcomes: 0 })} />
      </div>
      {data ? (
        <>
          <DataCard title="discovery_candidates by strategy_type" dataset={data.strategies} columns={['strategy_type', 'candidate_count', 'max_score', 'threshold', 'as_of', 'dataset_status']} onSelect={setRecord} selected={record} />
          <DataCard title="discovery_candidates" dataset={data.candidates} columns={['as_of_date', 'symbol', 'strategy_type', 'score', 'reason']} onPage={(offset) => setQuery({ ...query, offset })} onSelect={setRecord} selected={record} />
          <DataCard title="discovery_candidate_outcomes" dataset={data.outcomes} columns={['as_of_date', 'symbol', 'strategy_type', 'horizon_days', 'entry_close', 'exit_close', 'return_pct']} onPage={(offset_outcomes) => setQuery({ ...query, offset_outcomes })} onSelect={setRecord} selected={record} />
          <DataCard title="discovery_stats" dataset={data.stats} columns={['computed_at', 'group_type', 'group_value', 'horizon_days', 'n', 'avg_return', 'win_rate', 'lift', 'status']} onSelect={setRecord} selected={record} />
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
