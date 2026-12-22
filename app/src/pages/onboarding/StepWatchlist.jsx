import { PageHeader, FeedbackNote } from '../../shell/ShellPrimitives.jsx'
import { CORE_SET, MAX_WATCHLIST } from './onboardingUtils.js'

export function StepWatchlist({
  symbols,
  newSymbol,
  setNewSymbol,
  onAddSymbol,
  onRemoveSymbol,
  busy,
  error,
  onBack,
  onSubmit,
}) {
  return (
    <form className="cd-stack-6" onSubmit={onSubmit}>
      <PageHeader
        eyebrow={`Step 3 of 3 · Watchlist (${symbols.length} / ${MAX_WATCHLIST})`}
        title="Confirm your watchlist"
        description="Save up to 15 symbols: 10 eligible for live streaming plus up to 5 radar symbols."
        containerClassName="cd-stack-2"
      />

      <div className="cd-row">
        <input
          type="text"
          className="cd-input cd-code-input"
          placeholder="Add symbol (e.g. COIN)"
          aria-label="Add symbol"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'cd-watchlist-error' : undefined}
          value={newSymbol}
          onChange={(e) => setNewSymbol(e.target.value.toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              onAddSymbol()
            }
          }}
        />
        <button type="button" className="cd-btn cd-btn-secondary" onClick={onAddSymbol}>
          Add
        </button>
      </div>

      <div className="cd-watchlist-rows">
        {symbols.map((sym) => (
          <div key={sym} className="cd-watchlist-row">
            <div className="cd-row">
              <span className="tabular-nums">{sym}</span>
              <span className="cd-muted cd-small">
                {CORE_SET.has(sym)
                  ? 'Morning ideas included'
                  : 'Custom plans only — no morning ideas'}
              </span>
            </div>
            <button
              type="button"
              className="cd-btn cd-btn-ghost cd-btn-sm"
              onClick={() => onRemoveSymbol(sym)}
              aria-label={`Remove ${sym}`}
            >
              Remove
            </button>
          </div>
        ))}
      </div>

      <FeedbackNote id="cd-watchlist-error" tone="red" role="alert">{error}</FeedbackNote>

      <div className="cd-row-between">
        <button type="button" className="cd-btn cd-btn-secondary" onClick={onBack}>
          Back
        </button>
        <button type="submit" className="cd-btn cd-btn-primary" disabled={busy}>
          {busy ? 'Finishing…' : 'Finish setup'}
        </button>
      </div>
    </form>
  )
}
