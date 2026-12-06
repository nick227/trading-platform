import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import PasswordRecovery from './auth/PasswordRecovery'
import { DEFAULT_DESTINATION, safeDestination } from '../app/authDestination'

export default function Auth() {
  const { login, register } = useAuth()
  const navigate  = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const next = params.get('next')
  const resetToken = params.get('token')

  const [mode, setMode] = useState(() => (
    resetToken
      ? 'reset'
      : params.get('mode') === 'forgot'
        ? 'forgot'
        : (location.pathname === '/register' || params.get('mode') === 'register')
          ? 'register'
          : 'login'
  ))
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState(null)

  useEffect(() => {
    if (resetToken) setMode('reset')
    else if (params.get('mode') === 'forgot') setMode('forgot')
    else if (location.pathname === '/register' || params.get('mode') === 'register') setMode('register')
    else if (location.pathname === '/login' || params.get('mode') === 'login') setMode('login')
  }, [location.pathname, params, resetToken])

  // Account fields
  const [fullName, setFullName] = useState('')
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')

  const destination = safeDestination(next) ?? DEFAULT_DESTINATION

  const handleLoginSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    if (!email || !password) { setError('Email and password are required'); return }
    setLoading(true)
    try {
      await login(email, password)
      navigate(destination)
    } catch (err) {
      setError(err.message || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  const handleRegisterSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    if (!fullName || !email || !password) { setError('All fields are required'); return }
    if (password.length < 8) { setError('Password must be at least 8 characters'); return }
    setLoading(true)
    try {
      await register(email, password, fullName)
      navigate(destination)
    } catch (err) {
      setError(err.message || 'Registration failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="tl-auth-screen">
      <div className="tl-auth-panel">
        {/* Brand header */}
        <div className="tl-auth-panel__brand">
          <div className="tl-auth-panel__identity">
            <svg  viewBox="0 0 32 32" fill="none" aria-hidden="true">
              <circle cx="16" cy="16" r="12" stroke="currentColor" strokeWidth="2.2" />
              <path d="M11 16.2l3.2 3.2L21 12.6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>TradeLoom</span>
          </div>

          {mode !== 'forgot' && mode !== 'reset' && (
            <div className="tl-seg" role="tablist">
              <button
                type="button"
                role="tab"
                aria-pressed={mode === 'login'}
                onClick={() => { setMode('login'); setError(null) }}
              >
                Login
              </button>
              <button
                type="button"
                role="tab"
                aria-pressed={mode === 'register'}
                onClick={() => { setMode('register'); setError(null) }}
              >
                Register
              </button>
            </div>
          )}
        </div>

        <div className="tl-auth-panel__body">
          <div className="tl-auth-panel__intro">
            <h1 className="tl-auth-panel__title">
              {mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : 'Choose a new password'}
            </h1>
            <p className="tl-auth-panel__help">
              {mode === 'login' ? 'Sign in to your paper account.' :
               mode === 'register' ? 'Your paper portfolio is created with the account. Brokerage credentials are not required.' :
               mode === 'forgot' ? 'Enter the email on the account. A reset link is not shown here.' :
               'Set a new password for this account.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="tl-notice tl-notice--error"
              style={{ marginBottom: '16px' }}
            >
              {error}
            </div>
          )}

          {/* ── Login form ── */}
          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit}>
              <div className="tl-field">
                <label className="tl-label" htmlFor="login-email">Email Address</label>
                <input
                  id="login-email"
                  className="tl-input"
                  
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                  autoComplete="email"
                  disabled={loading}
                />
              </div>

              <div className="tl-field" >
                <label className="tl-label" htmlFor="login-password">Password</label>
                <input
                  id="login-password"
                  className="tl-input"
                  
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  required
                  autoComplete="current-password"
                  disabled={loading}
                />
              </div>

              <button
                type="submit"
                className="tl-btn tl-btn--primary tl-btn--block"
                
                disabled={loading}
              >
                {loading ? 'Signing in…' : 'Sign in'}
              </button>
              <button type="button" className="tl-btn tl-btn--quiet tl-btn--block" style={{ marginTop: 8 }} onClick={() => { setMode('forgot'); setError(null) }}>
                Forgot password
              </button>
            </form>
          )}

          {/* ── Register form ── */}
          {mode === 'register' && (
            <form onSubmit={handleRegisterSubmit}>
              <div className="tl-field">
                <label className="tl-label" htmlFor="reg-name">Full Name</label>
                <input
                  id="reg-name"
                  className="tl-input"
                  
                  type="text"
                  value={fullName}
                  onChange={e => setFullName(e.target.value)}
                  placeholder="Jane Doe"
                  required
                  autoComplete="name"
                  disabled={loading}
                />
              </div>

              <div className="tl-field" >
                <label className="tl-label" htmlFor="reg-email">Email Address</label>
                <input
                  id="reg-email"
                  className="tl-input"
                  
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  required
                  autoComplete="email"
                  disabled={loading}
                />
              </div>

              <div className="tl-field" >
                <label className="tl-label" htmlFor="reg-password">Password</label>
                <input
                  id="reg-password"
                  className="tl-input"
                  
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  required
                  autoComplete="new-password"
                  disabled={loading}
                />
              </div>

              <button
                type="submit"
                className="tl-btn tl-btn--primary tl-btn--block"
                
                disabled={loading}
              >
                {loading ? 'Creating account…' : 'Create account'}
              </button>
            </form>
          )}

          {(mode === 'forgot' || mode === 'reset') && (
            <PasswordRecovery mode={mode} token={resetToken} onDone={() => { setMode('login'); setError(null) }} />
          )}
        </div>
      </div>
    </div>
  )
}
