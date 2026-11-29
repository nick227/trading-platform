import { DataCard, FilterField, JsonRecord, SectionFrame, useRecord } from './consoleParts'

export default function ConsensusSection({ state, query, setQuery }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  return (
    <SectionFrame id="consensus" title="Consensus" state={state}>
      <div className="ae-filters">
        <FilterField label="ticker" value={query.ticker} onChange={(ticker) => setQuery({ ...query, ticker, offset: 0, offset_rankings: 0, offset_recommendations: 0 })} />
      </div>
      {data ? (
        <>
          <DataCard title="consensus_signals" dataset={data.signals} columns={['ticker', 'regime', 'ws', 'wq', 'agreement_bonus', 'sentiment_score', 'quant_score', 'p_final', 'stability_score', 'created_at']} onPage={(offset) => setQuery({ ...query, offset })} onSelect={setRecord} selected={record} />
          <DataCard title="ranking_snapshots" dataset={data.rankings} columns={['ticker', 'score', 'conviction', 'regime', 'timestamp']} onPage={(offset_rankings) => setQuery({ ...query, offset_rankings })} onSelect={setRecord} selected={record} />
          <DataCard title="house_recommendations" dataset={data.recommendations} columns={['ticker', 'action', 'confidence', 'score', 'risk', 'horizon', 'as_of', 'mode']} onPage={(offset_recommendations) => setQuery({ ...query, offset_recommendations })} onSelect={setRecord} selected={record} />
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
