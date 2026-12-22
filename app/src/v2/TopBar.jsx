import { Link, useLocation, useNavigate } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { dollars, FEED_LABEL, FEED_SENTENCE, minutesLabel, zoneLabel, ctTime } from './format.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { VIEWS } from './urlState.js'

const ZOOMS = [['day', 'Day'], ['hour', 'Hour'], ['min', 'Min']]

export function budgetText(risk) {
  if (!risk) return '—'
  if (risk.locked) {
    return risk.lockReason === 'consecutive_losses' ? `Done for today — ${risk.maxConsecutiveLosses} losses in a row` : 'Done for today — loss budget used'
  }
  if (risk.tradesLeft === 0) return 'Done for today — that was your last trade'
  const trades = `${risk.tradesLeft} trade${risk.tradesLeft === 1 ? '' : 's'} left`
  return `Budget left: ${dollars(risk.lossBudgetLeftCents)} · ${trades}`
}

/** "Cooldown · watching resumes at 9:02" after a losing exit, or null. */
export function stepBackText(risk, now) {
  if (!risk?.cooldownUntil || risk.locked) return null
  const until = Date.parse(risk.cooldownUntil)
  if (!(until > Date.parse(now ?? Date.now()))) return null
  return `Cooldown · watching resumes at ${ctTime(until)}`
}

export function TopBar({ today, error, view = 'schedule', onView = () => {}, zoom, onZoom, symbol, symbols, onSymbol }) {
  const { user, logout } = useShellAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const risk = today?.risk
  const feed = today?.feed.overall ?? 'NO_FEED'
  const pnl = risk?.realizedPnlCents ?? null
  const manualFrom = `${location.pathname || '/'}${window.location.search || location.search || ''}`
  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }
  return (
    <header className="topbar">
      <h1 className="brand">{BRAND.name}</h1>
      <nav className="segmented views" aria-label="View">
        {VIEWS.map(([k, label]) => (
          <button key={k} type="button" className={view === k ? 'on' : ''} aria-current={view === k ? 'page' : undefined} onClick={() => onView(k)}>{label}</button>
        ))}
      </nav>
      {view === 'schedule' && (
        <div className="segmented" role="group" aria-label="Zoom">
          {ZOOMS.map(([k, label]) => (
            <button key={k} type="button" className={zoom === k ? 'on' : ''} aria-pressed={zoom === k} onClick={() => onZoom(k)}>{label}</button>
          ))}
        </div>
      )}
      <label className="select">
        <span className="sr-only">Stock</span>
        <select value={symbol ?? ''} onChange={(e) => onSymbol(e.target.value)} aria-label="Stock">
          {view === 'schedule' && <option value="ALL">All Stocks</option>}
          {symbols.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      <div className="spacer" />
      <div className="today-pnl">Today: <strong className={pnl > 0 ? 'up' : pnl < 0 ? 'down' : ''}>{pnl == null ? '—' : dollars(pnl, { signed: true })}</strong></div>
      <div className={`budget${risk?.locked ? ' locked' : ''}`}>{budgetText(risk)}</div>
      {stepBackText(risk, today?.now) && <div className="step-back" role="status">{stepBackText(risk, today?.now)}</div>}
      {today && !today.marketOpen && !error ? (
        <div className="feed-pill feed-CLOSED" title={`Live prices stream ${minutesLabel(420)} – ${minutesLabel(960)} ${zoneLabel()} on trading days`}><span className="dot" />Market closed</div>
      ) : (
        <div className={`feed-pill feed-${feed}`} title={error ? 'Can’t reach the server' : FEED_SENTENCE[feed]}>
          <span className="dot" />{error ? 'OFFLINE' : FEED_LABEL[feed]}
        </div>
      )}
      <Link to="/welcome" state={{ from: manualFrom }} className="btn ghost small manual-link">Manual</Link>
      <button type="button" className={`btn ghost small settings-btn${view === 'settings' ? ' on' : ''}`} aria-label="Settings" title="Settings: limits, time zone, watchlist"
        aria-pressed={view === 'settings'} onClick={() => onView(view === 'settings' ? 'schedule' : 'settings')}>⚙</button>
      <button type="button" className="btn ghost small" onClick={handleLogout} title={user?.email}>Sign out</button>
    </header>
  )
}
