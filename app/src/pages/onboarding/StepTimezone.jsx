import { PageHeader, FeedbackNote } from '../../shell/ShellPrimitives.jsx'
import { PINNED_ZONES } from './onboardingUtils.js'

export function StepTimezone({
  displayTimezone,
  setDisplayTimezone,
  soundEnabled,
  setSoundEnabled,
  browserNotifications,
  setBrowserNotifications,
  busy,
  error,
  onSubmit,
}) {
  return (
    <form className="cd-stack-6" onSubmit={onSubmit}>
      <PageHeader
        eyebrow="Step 1 of 3 · Time zone"
        title="Choose your display time zone"
        description="Market open, close, early-close half-days, and daily resets always follow Eastern Time (America/New_York). This setting changes display times only."
        containerClassName="cd-stack-2"
      />

      <div className="cd-tz-quick">
        {PINNED_ZONES.map((z) => (
          <button
            key={z.id}
            type="button"
            className={displayTimezone === z.id ? 'cd-btn cd-btn-primary' : 'cd-btn cd-btn-secondary'}
            onClick={() => setDisplayTimezone(z.id)}
          >
            {z.label}
          </button>
        ))}
      </div>

      <label className="cd-field">
        <span className="cd-field-label">IANA time zone</span>
        <input
          type="text"
          className="cd-input tabular-nums"
          required
          value={displayTimezone}
          onChange={(e) => setDisplayTimezone(e.target.value)}
        />
      </label>

      <div className="cd-stack-3">
        <label className="cd-checkbox-row">
          <input type="checkbox" checked={soundEnabled} onChange={(e) => setSoundEnabled(e.target.checked)} />
          <span>Play alert sound</span>
        </label>
        <label className="cd-checkbox-row">
          <input
            type="checkbox"
            checked={browserNotifications}
            onChange={(e) => setBrowserNotifications(e.target.checked)}
          />
          <span>Allow browser notifications</span>
        </label>
      </div>

      <FeedbackNote tone="red" role="alert">{error}</FeedbackNote>

      <div className="cd-row-end">
        <button type="submit" className="cd-btn cd-btn-primary" disabled={busy}>
          {busy ? 'Saving…' : 'Continue to risk caps'}
        </button>
      </div>
    </form>
  )
}
