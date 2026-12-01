import { Link } from 'react-router-dom'
import { money, signedPct, tone } from '../../ui/format'

export default function StockIdentity({ symbol, company, price, change, onReload, refreshing, notice }) {
  const name = company?.shortName || company?.longName || company?.name || company?.companyName || symbol
  const sector = [company?.sector, company?.industry].filter(Boolean).join(' · ')
  return (
    <header className="tl-stock-identity">
      <div>
        <h1 className="tl-title">{name}</h1>
        <p className="tl-stock-symbol">{symbol}{sector ? ` · ${sector}` : ''}</p>
        <p className="tl-stock-price">
          <span className="tl-num">{money(price)}</span>
          <span className={tone(change)}>{signedPct(change)}</span>
        </p>
        {notice && <p className="tl-stock-notice" role="alert">{notice}</p>}
      </div>
      <div className="tl-stock-actions">
        <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={onReload} disabled={refreshing} aria-busy={refreshing}>Reload</button>
        <Link to="/portfolio#holdings" className="tl-btn tl-btn--secondary tl-btn--sm">Portfolio</Link>
      </div>
    </header>
  )
}
