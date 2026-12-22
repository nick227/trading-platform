import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { submitTwoFactorLogin } from '../api/shellClient.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { safeNextPath, isEmailVerified, isOnboardingComplete, withNext } from '../shell/authUtils.js'
import { AuthLayout } from '../shell/AuthLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

function destinationFor(user, nextParam) {
  if (!isEmailVerified(user)) return withNext('/verify-email', nextParam)
  if (!isOnboardingComplete(user)) return withNext('/onboarding', nextParam)
  return safeNextPath(nextParam, '/schedule')
}

export function LoginPage() {
  usePageTitle('Sign in')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { login, setShellUser } = useShellAuth()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [challengeToken, setChallengeToken] = useState(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const totpInputRef = useRef(null)

  const nextParam = params.get('next')

  useEffect(() => {
    if (challengeToken) {
      totpInputRef.current?.focus()
    }
  }, [challengeToken])

  async function submitCredentials(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await login(email.trim(), password)
      if (result?.requiresTwoFactor) {
        setChallengeToken(result.challengeToken)
        setBusy(false)
        return
      }
      navigate(destinationFor(result, nextParam), { replace: true })
    } catch (err) {
      if (err?.status === 403) {
        setError('This account is suspended. Contact support for help.')
      } else {
        setError('Invalid email or password.')
      }
    } finally {
      setBusy(false)
    }
  }

  async function submitTwoFactor(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const user = await submitTwoFactorLogin({ challengeToken, code: code.trim() })
      setShellUser(user)
      navigate(destinationFor(user, nextParam), { replace: true })
    } catch (err) {
      setError(err.message || 'Invalid verification code.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout topLink={{ to: '/request-access', label: 'Request access' }}>
      <div className="cd-container-420 cd-stack-6">
        <header className="cd-stack-2">
          <p className="cd-label-mono">{challengeToken ? 'Two-factor check' : 'Account'}</p>
          <h1 className="cd-page-title">Sign in</h1>
          <p className="cd-muted cd-small">
            {challengeToken
              ? 'Enter the 6-digit code from your authenticator app or a single-use recovery code.'
              : 'Sign in to open your trading session calendar.'}
          </p>
        </header>

        {challengeToken ? (
          <form className="cd-stack-4" onSubmit={submitTwoFactor}>
            <label className="cd-field">
              <span className="cd-field-label">Verification code</span>
              <input
                ref={totpInputRef}
                type="text"
                className="cd-input cd-totp-input"
                autoComplete="one-time-code"
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'cd-totp-error' : undefined}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            {error && <p id="cd-totp-error" className="cd-field-error" role="alert">{error}</p>}
            <button type="submit" className="cd-btn cd-btn-primary cd-btn-block" disabled={busy}>
              {busy ? 'Checking…' : 'Verify and continue'}
            </button>
            <button
              type="button"
              className="cd-btn cd-btn-ghost cd-btn-block"
              onClick={() => { setChallengeToken(null); setCode(''); setError(null) }}
            >
              Back to password
            </button>
          </form>
        ) : (
          <form className="cd-stack-4" onSubmit={submitCredentials}>
            <label className="cd-field">
              <span className="cd-field-label">Email</span>
              <input
                type="email"
                className="cd-input"
                autoComplete="username"
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'cd-login-error' : undefined}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <label className="cd-field">
              <span className="cd-field-label">Password</span>
              <input
                type="password"
                className="cd-input"
                autoComplete="current-password"
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'cd-login-error' : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {error && <p id="cd-login-error" className="cd-field-error" role="alert">{error}</p>}
            <button type="submit" className="cd-btn cd-btn-primary cd-btn-block" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <div className="cd-auth-footer-links">
              <Link to="/forgot-password" className="cd-link">Reset password</Link>
              <Link to="/signup" className="cd-link">Have an invite code?</Link>
            </div>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
