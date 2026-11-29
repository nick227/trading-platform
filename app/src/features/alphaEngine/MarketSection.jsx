import { DataCard, FilterField, JsonRecord, SectionFrame, SeriesChart, toPoints, useRecord } from './consoleParts'

export default function MarketSection({ state, query, setQuery }) {
  const [record, setRecord] = useRecord()
  const data = state.data
  const bars = data?.bars
  const ticker = data?.selected_ticker || query.ticker || 'none'
  const timeframe = data?.selected_timeframe || query.timeframe || '1d'
  return (
    <SectionFrame id="market" title="Market data" state={state}>
      <div className="ae-filters">
        <FilterField label="ticker" value={query.ticker} onChange={(next) => setQuery({ ...query, ticker: next, offset: 0 })} />
        <FilterField label="timeframe" placeholder="1d" value={query.timeframe} onChange={(next) => setQuery({ ...query, timeframe: next, offset: 0 })} />
      </div>
      {data ? (
        <>
          <DataCard title="price_bars · latest per ticker" dataset={data.prices} columns={['ticker', 'timeframe', 'timestamp', 'open', 'high', 'low', 'close', 'volume']} onPage={(offset) => setQuery({ ...query, offset })} onSelect={setRecord} selected={record} />
          <DataCard title="price_bars coverage by timeframe" dataset={data.timeframes} columns={['timeframe', 'row_count', 'coverage_start', 'coverage_end']} onSelect={setRecord} selected={record} />
          <SeriesChart title={`price_bars close · ${ticker} · ${timeframe}`} label="close" points={toPoints(bars?.rows, 'timestamp', 'close')} />
          <SeriesChart title={`price_bars volume · ${ticker} · ${timeframe}`} label="volume" points={toPoints(bars?.rows, 'timestamp', 'volume')} />
          <JsonRecord record={record} />
        </>
      ) : null}
    </SectionFrame>
  )
}
