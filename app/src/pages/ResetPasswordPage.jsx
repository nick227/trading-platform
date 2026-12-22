import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { confirmPasswordReset } from '../api/shellClient.js'
import { AuthLayout } from '../shell/AuthLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

export function ResetPasswordPage() {
  usePageTitle('Choose new password')
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''

  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState(null)

  async function onSubmit(e) {
    e.preventDefault()
    if (!token) {
      setError('Reset token is missing. Request a new link.')
      return
    }
    if (password.length < 12) {
      setError('Password must be at least 12 characters.')
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await confirmPasswordReset(token, password)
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
          <p className="cd-label-mono">Account recovery</p>
          <h1 className="cd-page-title">Choose a new password</h1>
          <p className="cd-muted cd-small">
            Updating your password signs out all existing sessions.
          </p>
        </header>

        {done ? (
          <div className="cd-stack-4">
            <p className="cd-note cd-note-green" role="status">
              Password updated. Sign in with your new password.
            </p>
            <Link to="/login" className="cd-btn cd-btn-primary cd-btn-block">
              Sign in
            </Link>
          </div>
        ) : (
          <form className="cd-stack-4" onSubmit={onSubmit}>
            <label className="cd-field">
              <span className="cd-field-label">New password</span>
              <input
                type="password"
                className="cd-input"
                minLength={12}
                required
                autoComplete="new-password"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'cd-reset-error' : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <label className="cd-field">
              <span className="cd-field-label">Confirm new password</span>
              <input
                type="password"
                className="cd-input"
                minLength={12}
                required
                autoComplete="new-password"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'cd-reset-error' : undefined}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
            {error && <p id="cd-reset-error" className="cd-field-error" role="alert">{error}</p>}
            <button type="submit" className="cd-btn cd-btn-primary cd-btn-block" disabled={busy}>
              {busy ? 'Saving…' : 'Update password'}
            </button>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
