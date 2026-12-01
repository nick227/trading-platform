import { money } from '../../../ui/format'

const LIMIT = 'A mirrored trade is a paper fill on your account. It uses a portion of your account, never their share count, and never your whole account. A sale cannot exceed shares you already hold. Their balance stays private, and yours stays private.'

/** Hypothetical effect on the viewer's paper account. It does not place a trade. */
export default function PaperPreview({ participation, signedIn = true }) {
  if (!signedIn) return <p className="tl-muted">Sign in to see this on your paper account.</p>
  const text = participation?.constraint || LIMIT
  const estimate = participation?.estimate
  const side = estimate?.side === 'sell' ? 'sale' : 'purchase'
  return (
    <div data-testid="paper-preview">
      <p>{text}</p>
      {estimate
        ? <p>Their latest shared {side} of {estimate.symbol} would use about {money(estimate.amount)} on your paper account.</p>
        : <p className="tl-muted">Nothing to preview until they record a paper trade while broadcasting.</p>}
    </div>
  )
}
