import { Link } from 'react-router-dom'
import { money, signedPct, tone } from '../../ui/format'
import { PendingValue } from './PendingValue'

export default function StockIdentity({ symbol, company, price, change, pending, notice }) {
  const name = company?.shortName || company?.longName || company?.name || company?.companyName || symbol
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
        {notice && <p className="tl-stock-notice" role="alert">{notice}</p>}
      </div>
      <div className="tl-stock-actions">
        <Link to={`/trade/${encodeURIComponent(symbol)}`} className="tl-btn tl-btn--primary tl-btn--sm">Trade</Link>
        <Link to="/portfolio#holdings" className="tl-btn tl-btn--secondary tl-btn--sm">Portfolio</Link>
      </div>
    </header>
  )
}
