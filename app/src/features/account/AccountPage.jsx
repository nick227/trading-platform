import { PageIdentity } from '../../components/content/ContentBlocks'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { get, post } from '../../api/client'
import { useAuth } from '../../app/AuthProvider'
import { getTradingMode, isSimulated } from '../../components/ModeBadge'
import BrokerTab from '../profile/BrokerTab'
import { EmergencyBanner, useEmergencyStop } from '../../ui/Safety'
import { money, sessionDate } from '../../ui/format'
import { portfolioTypeLabel } from '../home/homeApi'

function initials(user) {
  const name = String(user?.fullName ?? user?.name ?? user?.email ?? '').trim()
  if (!name) return '•'
  const parts = name.includes('@') ? [name[0]] : name.split(/\s+/).slice(0, 2).map((p) => p[0])
  return parts.join('').toUpperCase()
}

/** Account: who you are, how to sign out, and what kind of trading account you're using. */
export default function AccountPage() {
  const { user, logout, brokerStatus, brokerStatusLoading, brokerStatusError } = useAuth()
  const navigate = useNavigate()
  const mode = getTradingMode(brokerStatus, { loading: brokerStatusLoading, error: brokerStatusError })
  const simulated = isSimulated(brokerStatus)
  const [valuation, setValuation] = useState(null)
  const [portfolios, setPortfolios] = useState([])
  const [signingOut, setSigningOut] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')
  const { stop, clear } = useEmergencyStop()

  useEffect(() => {
    get('/account/valuation').then(setValuation).catch(() => setValuation(false))
    get('/portfolios').then(rows => setPortfolios(Array.isArray(rows) ? rows : [])).catch(() => setPortfolios([]))
  }, [])

  const signOut = async () => {
    setSigningOut(true)
    await logout()
    navigate('/auth', { replace: true })
  }

  return (
    <main className="tl-page tl-account-page">
      <EmergencyBanner stop={stop} onClear={clear} />
      <PageIdentity title="Your account" description="Manage your profile and see which trading environment is active." />

      <section className="tl-section" aria-labelledby="profile-title">
        <div className="tl-section-head"><h2 className="tl-section-title" id="profile-title">Profile</h2></div>
        <div className="tl-account-card">
          <div className="tl-account-card__identity">
            <div className="tl-account-card__avatar">
              {initials(user)}
            </div>
            <div>
              <div className="tl-account-card__name">{user?.fullName || user?.name || 'TradeLoom User'}</div>
              <div className="tl-account-card__email">{user?.email || '—'}</div>
            </div>
          </div>

          <div className="tl-account-card__footer" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Link to="/profile/programs" className="tl-btn tl-btn--secondary tl-btn--sm">Programs</Link>
            <Link to="/profile/lists" className="tl-btn tl-btn--secondary tl-btn--sm">Lists</Link>
            <Link to="/schedule" className="tl-btn tl-btn--secondary tl-btn--sm">Schedule</Link>
            <Link to="/profile/public" className="tl-btn tl-btn--secondary tl-btn--sm">
              Public profiles &amp; publishing
            </Link>
            <Link to="/profiles" className="tl-btn tl-btn--quiet tl-btn--sm">
              Browse community profiles
            </Link>
            <button
              type="button"
              className="tl-btn tl-btn--sm"
              onClick={signOut}
              disabled={signingOut}
            >
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </div>
        </div>
        <form className="tl-account-card" style={{ marginTop: 12 }} onSubmit={async event => {
          event.preventDefault()
          setPasswordMessage('')
          try {
            await post('/auth/change-password', { currentPassword, password: nextPassword })
            setCurrentPassword('')
            setNextPassword('')
            setPasswordMessage('Password updated.')
          } catch (err) {
            setPasswordMessage(err.serverMessage || err.message || 'Password was not changed.')
          }
        }}>
          <h3 className="tl-section-title">Password</h3>
          <label className="tl-trade-field" htmlFor="current-password">Current password
            <input id="current-password" className="tl-input" type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} />
          </label>
          <label className="tl-trade-field" htmlFor="next-password">New password
            <input id="next-password" className="tl-input" type="password" autoComplete="new-password" minLength={8} value={nextPassword} onChange={event => setNextPassword(event.target.value)} />
          </label>
          <button type="submit" className="tl-btn tl-btn--secondary tl-btn--sm">Update password</button>
          {passwordMessage && <p role="status">{passwordMessage}</p>}
        </form>
      </section>

      <section className="tl-section" aria-labelledby="trading-title">
        <div className="tl-section-head"><h2 className="tl-section-title" id="trading-title">Trading account</h2></div>
        {mode === 'checking' ? (
          <span className="tl-skel" style={{ height: 60, marginTop: 16 }} />
        ) : simulated ? (
          <div className="tl-account-card" data-testid="simulator-status">
            <div className="tl-account-card__mode">
              <span style={{ fontWeight: 640, fontSize: 15, color: 'var(--tl-ink)' }}>{brokerStatus.environment === 'internal_sim' ? 'TradeLoom Paper' : 'Simulated Account'}</span>
              <span className="tl-tag tl-tag--sim">Simulated</span>
            </div>
            <p className="tl-small tl-muted" style={{ margin: '0 0 16px', lineHeight: 1.5 }}>
              {brokerStatus.mode === 'paper_daily'
                ? <>This is a simulated trading account. Bots evaluate trades once per trading day, using the closing prices (latest session: {sessionDate(brokerStatus.session, { year: true })}). Real money is not used.</>
                : <>This account simulates trades using prices from {sessionDate(brokerStatus.session, { year: true })} close. Real money is not used.</>}
            </p>
            <dl className="tl-facts tl-facts--left tl-account-card__facts">
              <dt>Portfolio equity</dt><dd>{valuation ? money(valuation.equity) : valuation === false ? 'Unavailable' : '…'}</dd>
              <dt>Cash available</dt><dd>{valuation ? money(valuation.cash) : valuation === false ? 'Unavailable' : '…'}</dd>
              <dt>Opening capital</dt><dd>{valuation ? money(valuation.openingCash ?? valuation.startingCash) : '…'}</dd>
            </dl>
          </div>
        ) : (
          <div style={{ marginTop: 12 }}>
            {mode === 'live-disabled' && <div className="tl-notice tl-notice--warn" role="status" style={{ marginBottom: 12 }}>Your connected account is a live account. Live trading is disabled, so bots won’t run on it.</div>}
            {brokerStatus?.environment === 'alpaca_paper' && <div className="tl-account-card" data-testid="alpaca-paper-status">
              <span style={{ fontWeight: 640, fontSize: 15, color: 'var(--tl-ink)' }}>Alpaca Paper</span>
              <p className="tl-small tl-muted">{brokerStatus.status === 'unavailable' ? 'Alpaca Paper account information is unavailable.' : 'Reported by the connected paper account.'}</p>
              <dl className="tl-facts tl-facts--left tl-account-card__facts">
                <dt>Portfolio equity</dt><dd>{money(brokerStatus.equity)}</dd>
                <dt>Cash</dt><dd>{money(brokerStatus.cash)}</dd>
              </dl>
            </div>}
            <BrokerTab />
          </div>
        )}
        {portfolios.length > 0 && <ul className="tl-list">
          {portfolios.map(portfolio => (
            <li key={portfolio.id}>
              <Link to={`/portfolio?portfolio=${portfolio.id}`}>{portfolioTypeLabel(portfolio.environment)}{portfolio.name ? ` · ${portfolio.name}` : ''}</Link>
            </li>
          ))}
        </ul>}
      </section>
    </main>
  )
}
