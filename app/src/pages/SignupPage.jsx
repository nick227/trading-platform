import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { validateInviteCode, signupWithInvite } from '../api/shellClient.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { AuthLayout } from '../shell/AuthLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

export function SignupPage() {
  usePageTitle('Create account')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { setShellUser } = useShellAuth()

  const [inviteCode, setInviteCode] = useState((params.get('code') ?? '').toUpperCase())
  const [inviteState, setInviteState] = useState('idle') // idle | valid | invalid
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    const code = params.get('code')
    if (!code) return
    let active = true
    validateInviteCode(code.trim().toUpperCase())
      .then((res) => {
        if (!active) return
        setInviteState(res?.valid === false ? 'invalid' : 'valid')
      })
      .catch(() => {
        if (active) setInviteState('invalid')
      })
    return () => { active = false }
  }, [params])

  async function onSubmit(e) {
    e.preventDefault()
    if (password.length < 12) {
      setError('Password must be at least 12 characters.')
      return
    }
    if (!accepted) {
      setError('Please acknowledge the terms and non-advisory notice before continuing.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const user = await signupWithInvite({
        inviteCode: inviteCode.trim().toUpperCase(),
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        acceptedDisclosures: true,
        displayTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      setShellUser(user)
      navigate('/verify-email', { replace: true })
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
          <p className="cd-label-mono">Invite only</p>
          <h1 className="cd-page-title">Create your account</h1>
          <p className="cd-muted cd-small">
            Closed beta signup requires an active invite code.
          </p>
        </header>

        <form className="cd-stack-4" onSubmit={onSubmit}>
          <div className="cd-field">
            <label htmlFor="cd-signup-invite" className="cd-field-label">Invite code</label>
            <input
              id="cd-signup-invite"
              type="text"
              className="cd-input cd-code-input"
              required
              autoComplete="off"
              aria-invalid={inviteState === 'invalid'}
              aria-describedby={inviteState === 'invalid' ? 'cd-signup-invite-error' : inviteState === 'valid' ? 'cd-signup-invite-hint' : undefined}
              value={inviteCode}
              onChange={(e) => {
                setInviteCode(e.target.value.toUpperCase())
                setInviteState('idle')
              }}
            />
            {inviteState === 'valid' && (
              <span id="cd-signup-invite-hint" className="cd-field-hint">Invite code accepted.</span>
            )}
            {inviteState === 'invalid' && (
              <span id="cd-signup-invite-error" className="cd-field-error">Invite code is expired, revoked, or already used.</span>
            )}
          </div>

          <label className="cd-field">
            <span className="cd-field-label">Full name</span>
            <input
              type="text"
              className="cd-input"
              required
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </label>

          <label className="cd-field">
            <span className="cd-field-label">Email</span>
            <input
              type="email"
              className="cd-input"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>

          <label className="cd-field">
            <span className="cd-field-label">Password</span>
            <input
              type="password"
              className="cd-input"
              required
              minLength={12}
              autoComplete="new-password"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'cd-signup-password-hint cd-signup-error' : 'cd-signup-password-hint'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <span id="cd-signup-password-hint" className="cd-field-hint">Minimum 12 characters.</span>
          </label>

          <label className="cd-checkbox-row">
            <input
              type="checkbox"
              aria-invalid={Boolean(error && !accepted)}
              aria-describedby={error && !accepted ? 'cd-signup-error' : undefined}
              checked={accepted}
              onChange={(e) => setAccepted(e.target.checked)}
            />
            <span>
              I understand {BRAND.name} is planning and risk-discipline software, not investment advice or a broker, and I agree to the{' '}
              <Link to="/terms" className="cd-link">Terms</Link> and{' '}
              <Link to="/privacy" className="cd-link">Privacy Policy</Link>.
            </span>
          </label>

          {error && <p id="cd-signup-error" className="cd-field-error" role="alert">{error}</p>}

          <button type="submit" className="cd-btn cd-btn-primary cd-btn-block" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </button>

          <p className="cd-field-hint">
            Need an invite? <Link to="/request-access" className="cd-link">Join the waitlist</Link>.
          </p>
        </form>
      </div>
    </AuthLayout>
  )
}
