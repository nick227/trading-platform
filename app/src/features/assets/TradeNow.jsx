import { lazy, Suspense, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { money, shares } from '../../ui/format'
import { readyToReview, tradeDraft } from './tradeDraft'
import { SharesField, SideChoice } from './tradeFields'

const ticketLoaders = import.meta.glob('../orders/components/PaperOrderTicket.jsx')
const loadTicket = ticketLoaders['../orders/components/PaperOrderTicket.jsx']
const PaperOrderTicket = loadTicket ? lazy(loadTicket) : null

export default function TradeNow({ symbol, name, price, sharesHeld = null, onRecorded, onStatusChange }) {
  const navigate = useNavigate()
  const [side, setSide] = useState('BUY')
  const [quantity, setQuantity] = useState('')
  const verb = side === 'BUY' ? 'buy' : 'sell'
  const ready = readyToReview({ quantity, price })

  const review = () => {
    if (!ready) return
    navigate('/orders/confirm', { state: { order: tradeDraft({ symbol, name, price, side, quantity }) } })
  }

  return (
    <section className="tl-trade" aria-label="Buy or sell" data-testid="trade-now">
      <h2>Buy or sell</h2>
      <p>Place this order at the latest price.</p>
      {PaperOrderTicket ? (
        <Suspense fallback={<p role="status">Loading order…</p>}>
          <PaperOrderTicket
            key={symbol}
            symbol={symbol}
            name={name}
            initialMode="immediate"
            onRecorded={onRecorded}
            onStatusChange={onStatusChange}
            className="tl-stock-order__ticket"
          />
        </Suspense>
      ) : (
        <>
          <SideChoice side={side} onChange={setSide} />
          <SharesField id={`trade-shares-${symbol}`} value={quantity} onChange={setQuantity} />
          <p className="tl-trade-note">
            Latest price {money(price)}
            {sharesHeld != null && ` · You hold ${shares(sharesHeld)}`}
          </p>
          <button type="button" className={`tl-btn ${side === 'BUY' ? 'tl-btn--positive' : 'tl-btn--danger-solid'}`} disabled={!ready} onClick={review}>
            Review {verb}
          </button>
        </>
      )}
    </section>
  )
}
