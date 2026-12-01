import { Link, useParams } from 'react-router-dom'
import { ContentState } from '../../components/content/ContentBlocks'
import SmartBack from '../../ui/SmartBack'
import { money, signedPct, tone } from '../../ui/format'
import { PendingValue } from '../assets/PendingValue'
import { useTransaction } from './useTransaction'
import TradeTicket from './TradeTicket'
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
      <header className="tl-tx-asset">
        <h1 className="tl-title">{trade.name}</h1>
        <p className="tl-tx-price">
          {trade.pricePending ? <PendingValue width={148} /> : <span className="tl-num">{money(trade.price)}</span>}
          {trade.pricePending ? <PendingValue width={64} /> : <span className={tone(trade.change)}>{signedPct(trade.change)}</span>}
        </p>
        {trade.error && <p className="tl-stock-notice" role="alert">{trade.error}</p>}
      </header>
      <TradeTicket symbol={symbol} price={trade.price} cash={trade.cash} cashPending={trade.cashPending} portfolioId={trade.portfolioId} />
    </main>
  )
}
