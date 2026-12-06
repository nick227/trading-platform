import { Link, useParams } from 'react-router-dom'
import { ContentState } from '../components/content/ContentBlocks'
import SmartBack from '../ui/SmartBack'
import { StockPrice } from '../ui/research/charts'
import StockIdentity from './assets/StockIdentity'
import StockStats from './assets/StockStats'
import StockCompanyFile from './assets/StockCompanyFile'
import AnalystPerspectives from './assets/AnalystPerspectives'
import { useStockDetail } from './assets/useStockDetail'
import './assets/stocks.css'

const PERIODS = [['1M', '1 month'], ['3M', '3 months'], ['1Y', '1 year'], ['5Y', '5 years']]

/**
 * A stock: its price, what Alpha Engine's company file shows, and what TradeLoom's analysts think.
 * One load per source; the chart period switch reloads only the price history.
 */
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

  const closes = detail.history.map(p => ({ session: p.date, close: Number(p.close) })).filter(c => c.session && Number.isFinite(c.close))
  const range = detail.dossier?.uncertainty_and_behavior?.price_range?.horizons?.['21'] ?? null
  const switcher = (
    <div className="tl-stock-periods" role="group" aria-label="Chart period">
      {PERIODS.map(([key, label]) => (
        <button key={key} type="button" aria-pressed={detail.range === key} aria-label={label} onClick={() => detail.setRange(key)}>{key}</button>
      ))}
    </div>
  )

  return (
    <main className="tl-page tl-stock" data-testid="stock-detail">
      <SmartBack href="/assets" label="Stocks" />
      <StockIdentity
        symbol={symbol}
        company={detail.company}
        identity={detail.dossier?.identity}
        price={detail.price}
        change={detail.change}
        quote={detail.quote}
        lastSession={closes.at(-1)?.session ?? null}
        pending={detail.profileLoading}
        notice={detail.error}
      />
      <section className="tl-stock-chart" aria-label="Price chart">
        {closes.length >= 5
          ? <StockPrice symbol={symbol} closes={closes} title="Price" controls={switcher}
            range={range && Number.isFinite(range.lower80) ? range : null}
            caption={range && Number.isFinite(range.lower80) ? 'Shaded: Alpha Engine’s 80% range for the next month. It shows how far the price usually moves, not which way.' : null} />
          : <>{switcher}<p className="tl-meta" role="status">{detail.chartLoading ? 'Loading chart data…' : 'No price history for this period.'}</p></>}
      </section>
      <StockStats stats={detail.stats} company={detail.company} pending={detail.profileLoading} />
      <StockCompanyFile symbol={symbol} dossier={detail.dossier} />
      <AnalystPerspectives symbol={symbol} />
    </main>
  )
}
