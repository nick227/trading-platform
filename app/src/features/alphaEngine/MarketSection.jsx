import { DataCard, FilterField, JsonRecord, SectionFrame, SeriesChart, toPoints, useRecord } from './consoleParts'

export default function MarketSection({ state, query, setQuery }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  const bars = data?.bars
  return (
    <SectionFrame id="market" title="Market data" state={state}>
      <div className="ae-filters">
        <FilterField label="ticker" value={query.ticker} onChange={(ticker) => setQuery({ ...query, ticker, offset: 0 })} />
        <FilterField label="timeframe" value={query.timeframe} onChange={(timeframe) => setQuery({ ...query, timeframe, offset: 0 })} />
      </div>
      {data ? (
        <>
          <DataCard title="latest prices" dataset={data.prices} columns={['ticker', 'timeframe', 'timestamp', 'open', 'high', 'low', 'close', 'volume']} onPage={(offset) => setQuery({ ...query, offset })} onSelect={setRecord} selected={record} />
          <DataCard title="timeframes" dataset={data.timeframes} columns={['timeframe', 'row_count', 'coverage_start', 'coverage_end', 'dataset_status']} onSelect={setRecord} selected={record} />
          <h3>close</h3>
          <SeriesChart label="close" points={toPoints(bars?.rows, 'timestamp', 'close')} status={bars?.dataset_status} />
          <h3>volume</h3>
          <SeriesChart label="volume" points={toPoints(bars?.rows, 'timestamp', 'volume')} status={bars?.dataset_status} />
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
