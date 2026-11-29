import { useState } from 'react'
import EngineView from './EngineView'
import { DataCard, FilterField, SeriesChart, toPoints } from './consoleParts'
import { useConsoleSection } from './useConsoleSection'

export default function PricesView() {
  const [query, setQuery] = useState({ limit: 25, offset: 0, timeframe: '1d', ticker: '' })
  const state = useConsoleSection('market', query)
  const data = state.data
  const symbol = data?.selected_ticker || query.ticker || 'the selected symbol'
  const timeframe = data?.selected_timeframe || query.timeframe || '1d'
  return (
    <EngineView state={state}>
      {data ? (
        <>
          <div className="ae-filters">
            <FilterField label="Symbol" value={query.ticker} onChange={(ticker) => setQuery({ ...query, ticker, offset: 0 })} />
            <FilterField label="Timeframe" placeholder="1d" value={query.timeframe} onChange={(next) => setQuery({ ...query, timeframe: next, offset: 0 })} />
          </div>
          <SeriesChart title={`${symbol} close`} label="Close" points={toPoints(data.bars?.rows, 'timestamp', 'close')} />
          <DataCard
            title="Latest prices"
            dataset={data.prices}
            columns={['ticker', 'timeframe', 'timestamp', 'open', 'high', 'low', 'close', 'volume']}
            onPage={(offset) => setQuery({ ...query, offset })}
          />
        </>
      ) : null}
    </EngineView>
  )
}
