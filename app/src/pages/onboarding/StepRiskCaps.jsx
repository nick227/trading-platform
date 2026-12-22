import { PageHeader, FeedbackNote } from '../../shell/ShellPrimitives.jsx'

export function StepRiskCaps({
  riskPerTrade,
  setRiskPerTrade,
  dailyLossLimit,
  setDailyLossLimit,
  maxTradesPerDay,
  setMaxTradesPerDay,
  maxConsecutiveLosses,
  setMaxConsecutiveLosses,
  cooldownMinutes,
  setCooldownMinutes,
  closeOutMinutes,
  setCloseOutMinutes,
  summarySentence,
  busy,
  error,
  onBack,
  onSubmit,
}) {
  return (
    <form className="cd-stack-6" onSubmit={onSubmit}>
      <PageHeader
        eyebrow="Step 2 of 3 · Daily risk caps"
        title="Set your session rules"
        description="During an active market session, tighter limits take effect immediately and looser limits take effect at the next trading day’s open."
        containerClassName="cd-stack-2"
      />

      <div className="cd-risk-grid">
        <label className="cd-field">
          <span className="cd-field-label">Risk per trade ($)</span>
          <input
            type="number"
            className="cd-input tabular-nums"
            min={10}
            max={50000}
            step={1}
            required
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'cd-risk-error' : undefined}
            value={riskPerTrade}
            onChange={(e) => setRiskPerTrade(e.target.value)}
          />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">Daily loss limit ($)</span>
          <input
            type="number"
            className="cd-input tabular-nums"
            min={10}
            max={250000}
            step={1}
            required
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'cd-risk-error' : undefined}
            value={dailyLossLimit}
            onChange={(e) => setDailyLossLimit(e.target.value)}
          />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">Max trades per day</span>
          <input
            type="number"
            className="cd-input tabular-nums"
            min={1}
            max={20}
            required
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'cd-risk-error' : undefined}
            value={maxTradesPerDay}
            onChange={(e) => setMaxTradesPerDay(e.target.value)}
          />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">Stop after consecutive losses</span>
          <input
            type="number"
            className="cd-input tabular-nums"
            min={1}
            max={10}
            required
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'cd-risk-error' : undefined}
            value={maxConsecutiveLosses}
            onChange={(e) => setMaxConsecutiveLosses(e.target.value)}
          />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">Cooldown after a loss (min)</span>
          <input
            type="number"
            className="cd-input tabular-nums"
            min={0}
            max={60}
            required
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'cd-risk-error' : undefined}
            value={cooldownMinutes}
            onChange={(e) => setCooldownMinutes(e.target.value)}
          />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">Close-out buffer (min)</span>
          <input
            type="number"
            className="cd-input tabular-nums"
            min={0}
            max={60}
            required
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'cd-risk-error' : undefined}
            value={closeOutMinutes}
            onChange={(e) => setCloseOutMinutes(e.target.value)}
          />
        </label>
      </div>

      <FeedbackNote tone="green">{summarySentence}</FeedbackNote>
      <FeedbackNote id="cd-risk-error" tone="red" role="alert">{error}</FeedbackNote>

      <div className="cd-row-between">
        <button type="button" className="cd-btn cd-btn-secondary" onClick={onBack}>
          Back
        </button>
        <button type="submit" className="cd-btn cd-btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save rules'}
        </button>
      </div>
    </form>
  )
}
