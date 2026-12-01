import { Link } from 'react-router-dom'
import { ContentSection } from '../../components/content/ContentBlocks'
import { money, shares, signedMoney, signedPct, tone } from '../../ui/format'

export default function StockHolding({ symbol, holding }) {
  return (
    <ContentSection title="Your holding" testId="stock-holding" action={<Link to="/portfolio#holdings" className="tl-btn tl-btn--quiet tl-btn--sm">Open in Portfolio</Link>}>
      {holding ? (
        <p className="tl-stock-holding">
          <strong>{shares(holding.quantity)} shares</strong>
          <span className="tl-num">{money(holding.marketValue)}</span>
          <span className={tone(holding.unrealizedPnl)}>{signedMoney(holding.unrealizedPnl)} ({signedPct(holding.unrealizedPct, 1)})</span>
        </p>
      ) : holding === undefined ? (
        <p className="tl-muted">—</p>
      ) : (
        <p className="tl-muted">No shares of {symbol} in this paper account.</p>
      )}
    </ContentSection>
  )
}
