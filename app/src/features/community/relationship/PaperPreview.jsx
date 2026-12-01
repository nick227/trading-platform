import { money } from '../../../ui/format'

/** Hypothetical effect on the viewer's paper account. It does not place a trade. */
export default function PaperPreview({ participation, signedIn = true }) {
  if (!signedIn) return <p className="tl-muted">Sign in to preview this on your paper account.</p>
  const estimate = participation?.estimate
  if (!estimate) return <p className="tl-muted">No shared paper trade to preview.</p>
  const sell = estimate.side === 'sell'
  return (
    <div data-testid="paper-preview">
      <div className="tl-list-stat">
        <span>{estimate.symbol} <span className={sell ? 'tl-neg' : 'tl-pos'}>{sell ? 'Sell' : 'Buy'}</span></span>
        <span>{money(estimate.amount)}</span>
      </div>
      <p className="tl-list-disclosure">Simulated. This preview does not place an order.</p>
    </div>
  )
}
