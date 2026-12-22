import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { verifyEmailToken, resendVerificationEmail } from '../api/shellClient.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { isOnboardingComplete, withNext, rememberNext, recallNext, safeNextPath } from '../shell/authUtils.js'
import { AuthLayout } from '../shell/AuthLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

export function VerifyEmailPage() {
  usePageTitle('Verify email')
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { user, refreshUser, logout } = useShellAuth()
  const token = params.get('token')
  const next = recallNext(params.get('next'))
  useEffect(() => { rememberNext(params.get('next')) }, [params])

  const [status, setStatus] = useState(token ? 'verifying' : 'waiting') // verifying | verified | error | waiting
  const [message, setMessage] = useState(null)
  const [cooldown, setCooldown] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!token) return
    let active = true
    verifyEmailToken(token)
      .then(async () => {
        if (!active) return
        setStatus('verified')
        const fresh = await refreshUser().catch(() => null)
        const target = fresh && !isOnboardingComplete(fresh) ? withNext('/onboarding', next) : safeNextPath(next ?? undefined, '/schedule')
        navigate(target, { replace: true })
      })
      .catch((err) => {
        if (!active) return
        setStatus('error')
        setMessage(err.message)
      })
    return () => { active = false }
  }, [token, refreshUser, navigate]) // eslint-disable-line react-hooks/exhaustive-deps -- next is read once with the token

  useEffect(() => {
    if (cooldown <= 0) return undefined
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  async function onResend() {
    setBusy(true)
    setMessage(null)
    try {
      await resendVerificationEmail()
      setMessage('A new verification link has been sent to your email.')
      setCooldown(60)
    } catch (err) {
      setMessage(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function onSignOut() {
    await logout().catch(() => {})
    navigate('/login', { replace: true })
  }

  return (
    <AuthLayout topLink={{ to: '/login', label: 'Sign in' }}>
      <div className="cd-container-420 cd-stack-6">
        <header className="cd-stack-2">
          <p className="cd-label-mono">Email check</p>
          <h1 className="cd-page-title">Verify your email</h1>
        </header>

        {status === 'verifying' && (
          <p className="cd-muted">Checking verification link…</p>
        )}

        {status === 'verified' && (
          <p className="cd-note cd-note-green" role="status">
            Email verified. Taking you to setup…
          </p>
        )}

        {status === 'error' && (
          <div className="cd-stack-4">
            <p className="cd-note cd-note-red" role="alert">
              {message || 'This verification link is invalid or expired.'}
            </p>
            {user && (
              <>
                <button
                  type="button"
                  className="cd-btn cd-btn-secondary cd-btn-block"
                  disabled={busy || cooldown > 0}
                  onClick={onResend}
                >
                  {cooldown > 0 ? `Resend available in ${cooldown}s` : 'Resend verification email'}
                </button>
                <button type="button" className="cd-btn cd-btn-ghost cd-btn-block" onClick={onSignOut}>
                  Sign out
                </button>
              </>
            )}
            <Link to="/login" className="cd-btn cd-btn-ghost cd-btn-block">
              Return to sign in
            </Link>
          </div>
        )}

        {status === 'waiting' && (
          <div className="cd-stack-4">
            <p className="cd-muted cd-small">
              {user?.email
                ? `We sent a verification link to ${user.email}. Open that link to continue to setup.`
                : 'Open the verification link from your email to continue.'}
            </p>
            {message && <p className="cd-note cd-note-green" role="status">{message}</p>}
            {user && (
              <>
                <button
                  type="button"
                  className="cd-btn cd-btn-secondary cd-btn-block"
                  disabled={busy || cooldown > 0}
                  onClick={onResend}
                >
                  {cooldown > 0 ? `Resend available in ${cooldown}s` : 'Resend verification email'}
                </button>
                <button type="button" className="cd-btn cd-btn-ghost cd-btn-block" onClick={onSignOut}>
                  Sign out
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </AuthLayout>
  )
}
