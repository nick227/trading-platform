import { DataCard, FilterField, JsonRecord, SectionFrame, useRecord } from './consoleParts'

export default function EventsSection({ state, query, setQuery }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  return (
    <SectionFrame id="events" title="Events" state={state}>
      <div className="ae-filters">
        <FilterField label="ticker" value={query.ticker} onChange={(ticker) => setQuery({ ...query, ticker, offset: 0, offset_scored: 0, offset_mra: 0 })} />
      </div>
      {data ? (
        <>
          <DataCard title="raw_events" dataset={data.raw_events} columns={['timestamp', 'source', 'tickers_json', 'text']} onPage={(offset) => setQuery({ ...query, offset })} onSelect={setRecord} selected={record} />
          <DataCard title="scored_events" dataset={data.scored_events} columns={['raw_event_id', 'primary_ticker', 'category', 'direction', 'materiality', 'confidence', 'raw_timestamp']} onPage={(offset_scored) => setQuery({ ...query, offset_scored })} onSelect={setRecord} selected={record} />
          <DataCard title="mra_outcomes" dataset={data.mra_outcomes} columns={['scored_event_id', 'primary_ticker', 'raw_event_id', 'mra_score', 'return_1h', 'volume_ratio', 'direction']} onPage={(offset_mra) => setQuery({ ...query, offset_mra })} onSelect={setRecord} selected={record} />
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
