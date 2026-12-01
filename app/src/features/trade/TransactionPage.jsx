import { Link, useParams } from 'react-router-dom'
import { ContentState } from '../../components/content/ContentBlocks'
import SmartBack from '../../ui/SmartBack'
import { money, signedPct, tone } from '../../ui/format'
import { PendingValue } from '../assets/PendingValue'
import { useTransaction } from './useTransaction'
import TradeTicket, { MoneyFigure } from './TradeTicket'
import '../assets/stocks.css'
import './trade.css'

export default function TransactionPage() {
  const { ticker } = useParams()
  const symbol = String(ticker ?? '').toUpperCase().trim()
  const trade = useTransaction(symbol)

  if (!symbol) {
    return (
      <main className="tl-page tl-transaction">
        <ContentState title="Missing ticker"><Link to="/assets">Stocks</Link></ContentState>
      </main>
    )
  }

  return (
    <main className="tl-page tl-transaction" data-testid="transaction-page">
      <SmartBack href={`/assets/${symbol}`} label={symbol} />
      <header className="tl-transaction-head">
        <div>
          <h1 className="tl-title">{trade.name}</h1>
          <p className="tl-stock-symbol">{symbol}</p>
          <p className="tl-stock-price">
            {trade.pricePending ? <PendingValue width={148} /> : <span className="tl-num">{money(trade.price)}</span>}
            {trade.pricePending ? <PendingValue width={64} /> : <span className={tone(trade.change)}>{signedPct(trade.change)}</span>}
          </p>
          {trade.error && <p className="tl-stock-notice" role="alert">{trade.error}</p>}
        </div>
        <MoneyFigure label="Bankroll" pending={trade.cashPending} value={trade.cash} />
      </header>
      <TradeTicket symbol={symbol} name={trade.name} price={trade.price} cash={trade.cash} />
    </main>
  )
}
