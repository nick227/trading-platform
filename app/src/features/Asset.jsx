import { Link, useParams } from 'react-router-dom'
import { ContentState } from '../components/content/ContentBlocks'
import SmartBack from '../ui/SmartBack'
import PriceChart from './orders/components/PriceChart.jsx'
import StockIdentity from './assets/StockIdentity'
import StockStats from './assets/StockStats'
import StockHolding from './assets/StockHolding'
import StockAnalysis from './assets/StockAnalysis'
import TradeNow from './assets/TradeNow'
import ScheduleTrade from './assets/ScheduleTrade'
import { useStockDetail } from './assets/useStockDetail'
import './assets/stocks.css'

export default function Asset() {
  const { ticker } = useParams()
  const symbol = String(ticker ?? '').toUpperCase().trim()
  const detail = useStockDetail(symbol)

  if (!symbol) {
    return (
      <main className="tl-page tl-stock">
        <ContentState title="Missing ticker"><Link to="/assets">Stocks</Link></ContentState>
      </main>
    )
  }

  const selectedStock = { symbol, name: detail.company?.name, price: detail.price, change: detail.change, freshness: 'delayed', ageMs: null }

  return (
    <main className="tl-page tl-stock" data-testid="stock-detail">
      <SmartBack href="/assets" label="Stocks" />
      <StockIdentity
        symbol={symbol}
        company={detail.company}
        price={detail.price}
        change={detail.change}
        onReload={detail.reload}
        refreshing={detail.refreshing}
        notice={detail.error}
      />
      <section className="tl-stock-chart" aria-label="Price chart">
        <PriceChart
          selectedStock={selectedStock}
          priceHistory={detail.history}
          priceRange={detail.priceRange}
          chartRange={detail.range}
          onRangeChange={detail.setRange}
          emptyLabel={detail.loaded ? 'No chart data available' : ''}
        />
      </section>
      <StockStats stats={detail.stats} company={detail.company} history={detail.history} />
      <StockHolding symbol={symbol} holding={detail.holding} />
      <StockAnalysis regime={detail.regime} recommendation={detail.recommendation} accuracy={detail.accuracy} />
      <div className="tl-trade-grid">
        <TradeNow
          symbol={symbol}
          name={detail.company?.name || detail.company?.companyName}
          price={detail.price}
          sharesHeld={detail.holding?.quantity ?? null}
          onRecorded={detail.reload}
          onStatusChange={detail.reload}
        />
        <ScheduleTrade
          symbol={symbol}
          name={detail.company?.name || detail.company?.companyName}
          price={detail.price}
        />
      </div>
    </main>
  )
}
