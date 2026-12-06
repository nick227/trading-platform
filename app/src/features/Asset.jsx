import { Link, useParams } from 'react-router-dom'
import { ContentState } from '../components/content/ContentBlocks'
import SmartBack from '../ui/SmartBack'
import PriceChart from './orders/components/PriceChart.jsx'
import StockIdentity from './assets/StockIdentity'
import StockStats from './assets/StockStats'
import StockAnalysis from './assets/StockAnalysis'
import AnalystPerspectives from './assets/AnalystPerspectives'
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

  const selectedStock = { symbol, name: detail.company?.name, price: detail.price, change: detail.change, freshness: detail.quote?.freshness ?? 'unknown', ageMs: detail.quote?.ageMs ?? null }

  return (
    <main className="tl-page tl-stock" data-testid="stock-detail">
      <SmartBack href="/assets" label="Stocks" />
      <StockIdentity
        symbol={symbol}
        company={detail.company}
        price={detail.price}
        change={detail.change}
        quote={detail.quote}
        pending={detail.profileLoading}
        notice={detail.error}
      />
      <section className="tl-stock-chart" aria-label="Price chart">
        <PriceChart
          selectedStock={selectedStock}
          priceHistory={detail.history}
          priceRange={detail.priceRange}
          chartRange={detail.range}
          onRangeChange={detail.setRange}
          loading={detail.chartLoading && detail.history.length === 0}
        />
      </section>
      <StockStats stats={detail.stats} company={detail.company} history={detail.history} pending={detail.profileLoading} chartLoading={detail.chartLoading} />
      <StockAnalysis
        regime={detail.regime}
        recommendation={detail.recommendation}
        accuracy={detail.accuracy}
        quote={detail.quote}
        pending={detail.profileLoading}
        accuracyPending={detail.accuracyLoading}
      />
      <AnalystPerspectives symbol={symbol} />
    </main>
  )
}
