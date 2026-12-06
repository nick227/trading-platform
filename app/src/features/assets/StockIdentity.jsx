import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { authPath } from '../../app/authDestination'
import { money, sessionDate, signedPct, tone } from '../../ui/format'
import { PendingValue } from './PendingValue'

/** When the price is from, in words: the latest close, or an older one when today's isn't in yet. */
function closeNote(quote, lastSession) {
  const at = quote?.observedAt ? String(new Date(quote.observedAt).toISOString()).slice(0, 10) : lastSession
  if (!at) return null
  return quote?.freshness && quote.freshness !== 'fresh' ? `Last close ${sessionDate(at)}; the newest close isn’t in yet` : `Close on ${sessionDate(at)}`
}

export default function StockIdentity({ symbol, company, identity, price, change, quote, lastSession, pending, notice }) {
  const { user } = useAuth()
  const name = identity?.name || company?.shortName || company?.longName || company?.name || company?.companyName || symbol
  const tradeTo = user ? `/trade/${encodeURIComponent(symbol)}` : authPath(`/trade/${symbol}`)
  const sector = [identity?.sector ?? company?.sector, identity?.industry ?? company?.industry].filter(Boolean).join(' · ')
  const note = pending ? null : closeNote(quote, lastSession)
  return (
    <header className="tl-stock-identity">
      <div>
        <p className="tl-stock-symbol">{symbol}{sector ? ` · ${sector}` : ''}</p>
        <h1 className="tl-title">{name}</h1>
        <p className="tl-stock-price">
          {pending ? <PendingValue width={148} /> : <span className="tl-num">{money(price)}</span>}
          {pending ? <PendingValue width={64} /> : <span className={tone(change)}>{signedPct(change)}</span>}
        </p>
        {note ? <p className="tl-meta">{note}</p> : null}
        {notice && <p className="tl-stock-notice" role="alert">{notice}</p>}
      </div>
      <div className="tl-stock-actions">
        <Link to={tradeTo} className="tl-btn tl-btn--primary">Trade</Link>
      </div>
    </header>
  )
}
