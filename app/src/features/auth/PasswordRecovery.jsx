import { useState } from 'react'
import { Link } from 'react-router-dom'
import { post } from '../../api/client'

export default function PasswordRecovery({ mode, token, onDone }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [resetPath, setResetPath] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (mode === 'forgot') {
        const result = await post('/auth/forgot-password', { email: email.trim() })
        setResetPath(result?.resetPath || '')
        setDone(true)
      } else {
        await post('/auth/reset-password', { token, password })
        setDone(true)
      }
    } catch (err) {
      setError(err.serverMessage || err.message || 'The password could not be reset.')
    } finally {
      setBusy(false)
    }
  }

  if (done && mode === 'reset') {
    return <p>Password updated. <button type="button" className="tl-btn tl-btn--primary" onClick={onDone}>Sign in</button></p>
  }

  if (done) {
    return (
      <div>
        <p>{resetPath ? 'Use this link to choose a new password. It expires in 30 minutes.' : 'If that email has an account, a reset link is issued for it.'}</p>
        {resetPath && <p><Link to={resetPath}>Choose a new password</Link></p>}
        <button type="button" className="tl-btn" onClick={onDone}>Back to sign in</button>
      </div>
    )
  }

  return (
    <form onSubmit={submit}>
      {error && <div role="alert" className="tl-notice tl-notice--error" style={{ marginBottom: 16 }}>{error}</div>}
      {mode === 'forgot' ? (
        <div className="tl-field">
          <label className="tl-label" htmlFor="reset-email">Email Address</label>
          <input id="reset-email" className="tl-input" type="email" required value={email} onChange={event => setEmail(event.target.value)} disabled={busy} />
        </div>
      ) : (
        <div className="tl-field">
          <label className="tl-label" htmlFor="reset-password">New password</label>
          <input id="reset-password" className="tl-input" type="password" required minLength={8} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} autoComplete="new-password" />
        </div>
      )}
      <button type="submit" className="tl-btn tl-btn--primary tl-btn--block" disabled={busy || (mode === 'reset' && !token)}>
        {busy ? 'Please wait…' : mode === 'forgot' ? 'Send reset link' : 'Update password'}
      </button>
      <button type="button" className="tl-btn tl-btn--block" style={{ marginTop: 8 }} onClick={onDone}>Back to sign in</button>
    </form>
  )
}
