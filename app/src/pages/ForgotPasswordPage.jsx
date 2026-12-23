import { useState } from 'react'
import { Link } from 'react-router-dom'
import { requestPasswordReset } from '../api/shellClient.js'
import { AuthLayout } from '../shell/AuthLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

export function ForgotPasswordPage() {
  usePageTitle('Reset password')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState(null)

  async function onSubmit(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await requestPasswordReset(email.trim())
      setSent(true)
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
          <p className="cd-label-mono">Account recovery</p>
          <h1 className="cd-page-title">Reset your password</h1>
          <p className="cd-muted cd-small">
            Self-serve password resets are off during beta. Contact support if you lose access.
          </p>
        </header>

        {sent ? (
          <div className="cd-stack-4">
            <p className="cd-note cd-note-green" role="status">
              If an account exists for that email, a password reset link is on the way.
            </p>
            <Link to="/login" className="cd-btn cd-btn-secondary cd-btn-block">
              Back to sign in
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
                aria-describedby={error ? 'cd-forgot-error' : undefined}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            {error && <p id="cd-forgot-error" className="cd-field-error" role="alert">{error}</p>}
            <button type="submit" className="cd-btn cd-btn-primary cd-btn-block" disabled={busy}>
              {busy ? 'Sending…' : 'Send reset link'}
            </button>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
