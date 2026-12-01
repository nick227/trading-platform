import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { money, signedPct, tone } from '../../ui/format'
import { PendingValue } from './PendingValue'

export default function StockIdentity({ symbol, company, price, change, quote, pending, notice }) {
  const { user } = useAuth()
  const name = company?.shortName || company?.longName || company?.name || company?.companyName || symbol
  const tradeTo = user ? `/trade/${encodeURIComponent(symbol)}` : `/auth?next=${encodeURIComponent(`/trade/${symbol}`)}`
  const sector = [company?.sector, company?.industry].filter(Boolean).join(' · ')
  return (
    <header className="tl-stock-identity">
      <div>
        <h1 className="tl-title">{name}</h1>
        <p className="tl-stock-symbol">{symbol}{sector ? ` · ${sector}` : ''}</p>
        <p className="tl-stock-price">
          {pending ? <PendingValue width={148} /> : <span className="tl-num">{money(price)}</span>}
          {pending ? <PendingValue width={64} /> : <span className={tone(change)}>{signedPct(change)}</span>}
        </p>
        {!pending && <p className="tl-stock-notice">{quote?.freshness ?? 'Unknown freshness'} · {quote?.observedAt ? new Date(quote.observedAt).toLocaleString() : 'Observation time unavailable'} · {quote?.source ?? 'Unknown source'}</p>}
        {notice && <p className="tl-stock-notice" role="alert">{notice}</p>}
      </div>
      <div className="tl-stock-actions">
        <Link to={tradeTo} className="tl-btn tl-btn--primary tl-btn--sm">Trade</Link>
        <Link to="/portfolio#holdings" className="tl-btn tl-btn--secondary tl-btn--sm">Portfolio</Link>
      </div>
    </header>
  )
}
