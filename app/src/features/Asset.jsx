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

  if (detail.status === 'loading') {
    return <main className="tl-page tl-stock" aria-busy="true"><p role="status">Loading {symbol}…</p></main>
  }

  if (detail.status === 'error') {
    return (
      <main className="tl-page tl-stock">
        <SmartBack href="/assets" label="Stocks" />
        <ContentState tone="error" title={symbol} description={detail.error}>
          <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={detail.reload}>Retry</button>
        </ContentState>
      </main>
    )
  }

  const selectedStock = { symbol, name: detail.company?.name, price: detail.price ?? 0, change: detail.change ?? 0, freshness: 'delayed', ageMs: null }

  return (
    <main className="tl-page tl-stock" data-testid="stock-detail">
      <SmartBack href="/assets" label="Stocks" />
      <StockIdentity symbol={symbol} company={detail.company} price={detail.price} change={detail.change} />
      <section className="tl-stock-chart" aria-label="Price chart">
        <PriceChart
          selectedStock={selectedStock}
          priceHistory={detail.history}
          priceRange={detail.priceRange}
          chartRange={detail.range}
          onRangeChange={detail.setRange}
          loading={detail.chartLoading}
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
          onRecorded={detail.reloadHolding}
          onStatusChange={detail.reloadHolding}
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
