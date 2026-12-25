import { PageHeader, FeedbackNote } from '../../shell/ShellPrimitives.jsx'
import { RISK_STYLES } from '../../../../server/src/v2/riskStyles.js'

const whole = (cents) => `$${Math.round(cents / 100).toLocaleString('en-US')}`

/** The six risk style cards. Used by onboarding and Settings. */
export function RiskStylePicker({ value, onChange }) {
  return (
    <div className="risk-style-grid" role="radiogroup" aria-label="Risk style">
      {RISK_STYLES.map((s) => (
        <button
          key={s.id}
          type="button"
          role="radio"
          aria-checked={value === s.id}
          className="risk-style-card"
          onClick={() => onChange(s.id)}
        >
          <strong>{s.label}</strong>
          <span className="risk-style-amount">{whole(s.riskPerTradeCents)}</span>
          <span className="risk-style-line">risk per trade</span>
          <span className="risk-style-line">up to {whole(s.dailyLossLimitCents)} a day · {s.maxTradesPerDay} trades suggested</span>
        </button>
      ))}
    </div>
  )
}

export function StepRiskStyle({ styleId, setStyleId, busy, error, onBack, onSubmit }) {
  return (
    <form className="cd-stack-6" onSubmit={onSubmit}>
      <PageHeader
        eyebrow="Step 2 of 3"
        title="Pick your risk style"
        description="This is how much you are willing to lose on one trade if it goes wrong. We size our suggestions from it. You can change the amount on any trade before you take it."
        containerClassName="cd-stack-2"
      />
      <RiskStylePicker value={styleId} onChange={setStyleId} />
      <FeedbackNote tone="red" role="alert">{error}</FeedbackNote>
      <div className="cd-row-between">
        <button type="button" className="cd-btn cd-btn-secondary" onClick={onBack}>Back</button>
        <button type="submit" className="cd-btn cd-btn-primary" disabled={busy || !styleId}>{busy ? 'Saving…' : 'Continue'}</button>
      </div>
    </form>
  )
}
