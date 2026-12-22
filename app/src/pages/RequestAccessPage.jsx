import { useState } from 'react'
import { Link } from 'react-router-dom'
import { submitWaitlist } from '../api/shellClient.js'
import { AuthLayout } from '../shell/AuthLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

const BROKERS = [
  'Schwab / thinkorswim',
  'Fidelity',
  'Robinhood',
  'Webull',
  'IBKR',
  'Tradier',
  'Alpaca',
  'Paper only',
]

const RULES = [
  'Holding planned stops',
  'Stopping after a loss',
  'Avoiding chased entries',
  'Closing on time',
  'Completing reviews',
]

const HOURS = [
  'First hour',
  'First 2–3 hours',
  'Full session',
  'Around a day job',
]

export function RequestAccessPage() {
  usePageTitle('Request access')
  const [email, setEmail] = useState('')
  const [primaryBroker, setPrimaryBroker] = useState('')
  const [topRuleHelp, setTopRuleHelp] = useState('')
  const [typicalHours, setTypicalHours] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState(null)

  async function onSubmit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await submitWaitlist({
        email: email.trim(),
        primaryBroker: primaryBroker || null,
        topRuleHelp: topRuleHelp || null,
        typicalHours: typicalHours || null,
      })
      setDone(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout topLink={{ to: '/login', label: 'Sign in' }}>
      <div className="cd-container-420 cd-stack-6">
        <header className="cd-stack-2">
          <p className="cd-label-mono">Closed beta</p>
          <h1 className="cd-page-title">Request access</h1>
          <p className="cd-muted cd-small">
            Small cohorts are onboarded each week so feedback stays direct.
          </p>
        </header>

        {done ? (
          <div className="cd-stack-4">
            <p className="cd-note cd-note-green" role="status">
              You are on the list. We will email you once when a beta slot opens.
            </p>
            <Link to="/" className="cd-btn cd-btn-secondary">
              Back to homepage
            </Link>
          </div>
        ) : (
          <form className="cd-stack-4" onSubmit={onSubmit}>
            <label className="cd-field">
              <span className="cd-field-label">Email</span>
              <input
                type="email"
                className="cd-input"
                autoComplete="email"
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'cd-waitlist-error' : undefined}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>

            <label className="cd-field">
              <span className="cd-field-label">Primary broker (optional)</span>
              <select
                className="cd-select"
                value={primaryBroker}
                onChange={(e) => setPrimaryBroker(e.target.value)}
              >
                <option value="">Select broker</option>
                {BROKERS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </label>

            <label className="cd-field">
              <span className="cd-field-label">Rule you want most help keeping (optional)</span>
              <select
                className="cd-select"
                value={topRuleHelp}
                onChange={(e) => setTopRuleHelp(e.target.value)}
              >
                <option value="">Select rule</option>
                {RULES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>

            <label className="cd-field">
              <span className="cd-field-label">Typical trading hours (optional)</span>
              <select
                className="cd-select"
                value={typicalHours}
                onChange={(e) => setTypicalHours(e.target.value)}
              >
                <option value="">Select window</option>
                {HOURS.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </label>

            {error && <p id="cd-waitlist-error" className="cd-field-error" role="alert">{error}</p>}

            <button type="submit" className="cd-btn cd-btn-primary cd-btn-block" disabled={busy}>
              {busy ? 'Submitting…' : 'Join waitlist'}
            </button>

            <p className="cd-field-hint">
              Already have an invite code? <Link to="/signup" className="cd-link">Create your account</Link>.
            </p>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
