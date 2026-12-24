import { useEffect, useRef, useState } from 'react'
import { brokerPill } from './brokerSync.js'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { dollars, FEED_LABEL, FEED_SENTENCE, minutesLabel, zoneLabel, ctTime, price } from './format.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { isAdminUser } from '../shell/authUtils.js'
import { closeOutText } from './budgetCopy.js'
import { CopyButton } from './alerts.jsx'
import { VIEWS } from './urlState.js'
import { isSoundMuted, playAlertSound, subscribeSoundMuted, toggleSoundMuted, unlockDeskAudio } from './utils/deskAudio.js'

function ageText(ms) {
  if (ms == null) return 'never'
  if (ms < 60_000) return `${Math.round(ms / 1000)}s ago`
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min ago`
  return `${Math.round(ms / 3_600_000)} h ago`
}

export function budgetText(risk) {
  if (!risk) return '—'
  if (risk.locked) {
    return risk.lockReason === 'consecutive_losses' ? `Done for today — ${risk.maxConsecutiveLosses} losses in a row` : 'Done for today — loss budget used'
  }
  if (risk.tradesLeft === 0) return 'Done for today — that was your last trade'
  const trades = `${risk.tradesLeft} trade${risk.tradesLeft === 1 ? '' : 's'}`
  return `${dollars(risk.lossBudgetLeftCents)} left · ${trades}`
}

/** "Cooldown · watching resumes at 9:02" after a losing exit, or null. */
export function stepBackText(risk, now) {
  if (!risk?.cooldownUntil || risk.locked) return null
  const until = Date.parse(risk.cooldownUntil)
  if (!(until > Date.parse(now ?? Date.now()))) return null
  return `Cooldown · watching resumes at ${ctTime(until)}`
}

const FEED_INLINE_DETAIL = {
  DELAYED: '· 15s',
  STALE: '· not watching',
  NO_FEED: '· not watching',
}

export function TopBar({
  today,
  error,
  view = 'schedule',
  onView = () => {},
  alertsError = null,
  alertHistory = [],
  unreadAlerts = 0,
  onOpenAlerts = () => {},
  onSelectAlert = null,
  onBrokerRefresh = null,
  aiOpen = false,
  onToggleAi = null,
  aiAttention = 0,
  onExpandRail = null,
  soundMuted: soundMutedProp,
  onToggleSound = null,
}) {
  const { user, logout } = useShellAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [statusOpen, setStatusOpen] = useState(false)
  const [riskOpen, setRiskOpen] = useState(false)
  const [soundMutedState, setSoundMutedState] = useState(() => isSoundMuted())
  const menuWrapRef = useRef(null)
  const menuBtnRef = useRef(null)
  const alertsWrapRef = useRef(null)
  const alertsBtnRef = useRef(null)
  const statusWrapRef = useRef(null)
  const statusBtnRef = useRef(null)
  const riskWrapRef = useRef(null)
  const riskBtnRef = useRef(null)

  const soundMuted = typeof soundMutedProp === 'boolean' ? soundMutedProp : soundMutedState

  useEffect(() => {
    if (typeof soundMutedProp === 'boolean') return undefined
    setSoundMutedState(isSoundMuted())
    return subscribeSoundMuted(setSoundMutedState)
  }, [soundMutedProp])

  function handleToggleSound() {
    unlockDeskAudio()
    if (typeof onToggleSound === 'function') {
      onToggleSound(!soundMuted)
      return
    }
    setSoundMutedState(toggleSoundMuted())
  }

  const risk = today?.risk
  const feed = today?.feed.overall ?? 'NO_FEED'
  const closeOut = closeOutText(today?.closeOutTimer)
  const manualFrom = `${location.pathname || '/'}${location.search || ''}`
  const feedDetail = error ? '· not watching' : FEED_INLINE_DETAIL[feed] ?? null

  useEffect(() => {
    if (!menuOpen && !alertsOpen && !statusOpen && !riskOpen) return undefined
    const onPointerDown = (e) => {
      if (menuOpen && menuWrapRef.current && !menuWrapRef.current.contains(e.target)) setMenuOpen(false)
      if (alertsOpen && alertsWrapRef.current && !alertsWrapRef.current.contains(e.target)) setAlertsOpen(false)
      if (statusOpen && statusWrapRef.current && !statusWrapRef.current.contains(e.target)) setStatusOpen(false)
      if (riskOpen && riskWrapRef.current && !riskWrapRef.current.contains(e.target)) setRiskOpen(false)
    }
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return
      if (menuOpen) {
        e.preventDefault()
        e.stopPropagation()
        setMenuOpen(false)
        menuBtnRef.current?.focus()
      } else if (alertsOpen) {
        e.preventDefault()
        e.stopPropagation()
        setAlertsOpen(false)
        alertsBtnRef.current?.focus()
      } else if (statusOpen) {
        e.preventDefault()
        e.stopPropagation()
        setStatusOpen(false)
        statusBtnRef.current?.focus()
      } else if (riskOpen) {
        e.preventDefault()
        e.stopPropagation()
        setRiskOpen(false)
        riskBtnRef.current?.focus()
      }
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [menuOpen, alertsOpen, statusOpen, riskOpen])

  async function handleLogout() {
    setMenuOpen(false)
    await logout()
    navigate('/login', { replace: true })
  }

  function handleToggleAlerts() {
    const next = !alertsOpen
    setMenuOpen(false)
    setStatusOpen(false)
    setRiskOpen(false)
    setAlertsOpen(next)
    if (next) onOpenAlerts()
  }

  function handleToggleStatus() {
    setMenuOpen(false)
    setAlertsOpen(false)
    setRiskOpen(false)
    setStatusOpen((o) => !o)
  }

  function handleToggleRisk() {
    setMenuOpen(false)
    setAlertsOpen(false)
    setStatusOpen(false)
    setRiskOpen((o) => !o)
  }

  const bPill = brokerPill(today?.broker, today?.now ?? new Date())
  const alpacaConnected = Boolean(today?.broker?.alpaca?.connected ?? (today?.broker?.connected && today?.broker?.provider !== 'schwab'))
  const alpacaAccount = alpacaConnected ? (today?.broker?.alpaca?.account ?? today?.broker?.account ?? null) : null
  const schwab = today?.broker?.schwab ?? (today?.broker?.provider === 'schwab' ? today.broker : null)
  const schwabConnected = Boolean(schwab?.connected)
  const schwabConfigured = Boolean(schwab?.configured)
  const schwabAccount = schwab?.account ?? null
  const isMarketClosed = Boolean(today && !today.marketOpen && !error)
  const statusShortLabel = error ? 'OFFLINE' : (isMarketClosed ? 'Closed' : FEED_LABEL[feed])
  const brokerShort = bPill?.text ? bPill.text.replace(/^Broker:\s*/i, '') : 'Reminders'

  return (
    <header className="topbar">
      <h1 className="brand">{BRAND.name}</h1>
      <nav className="segmented views" aria-label="View">
        {VIEWS.map(([k, label]) => (
          <button key={k} type="button" className={view === k ? 'on' : ''} aria-current={view === k ? 'page' : undefined} onClick={() => onView(k)}>{label}</button>
        ))}
      </nav>
      {onExpandRail && (
        <button type="button" className="btn ghost small rail-toggle-btn" aria-label="Expand sidebar" title="Show sidebar" onClick={onExpandRail}>Sidebar</button>
      )}
      <div className="spacer" />
      <div className="topbar-popover-wrap" ref={riskWrapRef}>
        <button
          ref={riskBtnRef}
          type="button"
          className={`budget budget-btn${risk?.locked ? ' locked' : ''}${riskOpen ? ' on' : ''}`}
          aria-expanded={riskOpen}
          aria-controls="topbar-risk-popover"
          title="View sizing rules and daily limits"
          onClick={handleToggleRisk}
        >
          {budgetText(risk)}
        </button>
        {riskOpen && (
          <section id="topbar-risk-popover" className="topbar-popover risk-popover" aria-label="Risk limits">
            <div className="alert-drawer-head">
              <strong>Sizing &amp; daily limits</strong>
            </div>
            <dl className="risk-popover-grid tabular-nums">
              <div><dt>Risk / trade</dt><dd>{risk ? dollars(risk.riskPerTradeCents) : '—'}</dd></div>
              <div><dt>Daily loss limit</dt><dd>{risk ? dollars(risk.dailyLossLimitCents) : '—'}</dd></div>
              <div><dt>Max trades</dt><dd>{risk ? `${risk.maxTradesPerDay} / day` : '—'}</dd></div>
              <div><dt>Close-out</dt><dd>{risk ? `${risk.closeOutMinutesBeforeClose ?? 5} min before bell` : '—'}</dd></div>
            </dl>
            <p className="muted tiny alert-empty">Share count is sized automatically from your risk per trade and stop distance.</p>
            <Link to="/settings/risk" className="btn outline small" onClick={() => setRiskOpen(false)}>Edit risk limits →</Link>
          </section>
        )}
      </div>
      {stepBackText(risk, today?.now) && <div className="step-back" role="status">{stepBackText(risk, today?.now)}</div>}
      {closeOut && (
        <div className={`closeout-pill closeout-${today.closeOutTimer.level}`}>{closeOut}</div>
      )}
      <div className="topbar-popover-wrap" ref={statusWrapRef}>
        <button
          ref={statusBtnRef}
          type="button"
          className={`feed-pill feed-${error ? 'STALE' : (isMarketClosed ? 'CLOSED' : feed)}${statusOpen ? ' on' : ''}`}
          aria-expanded={statusOpen}
          aria-controls="topbar-status-drawer"
          aria-label={`${statusShortLabel}${!error && !isMarketClosed && feedDetail ? ` ${feedDetail}` : ''} · ${brokerShort}`}
          title={error ? 'Can’t reach the server' : (isMarketClosed ? 'Market closed · Reminders active' : FEED_SENTENCE[feed])}
          onClick={handleToggleStatus}
        >
          <span className="dot" aria-hidden="true" />
          <span className="feed-state">{statusShortLabel}</span>
          {!error && !isMarketClosed && feedDetail && <span className="feed-detail">{feedDetail}</span>}
          <span className="feed-sep" aria-hidden="true">·</span>
          <span className="broker-inline">{brokerShort}</span>
        </button>
        {statusOpen && (
          <section id="topbar-status-drawer" className="topbar-popover broker-drawer status-drawer" aria-label="Feed and broker status">
            <div className="alert-drawer-head">
              <strong>Live prices · {today?.marketOpen ? FEED_LABEL[feed] : 'Market closed'}</strong>
            </div>
            <p className="muted tiny alert-empty">
              {today?.marketOpen
                ? FEED_SENTENCE[feed]
                : `Live prices stream ${minutesLabel(420)} – ${minutesLabel(960)} ${zoneLabel()} on trading days.`}
            </p>
            {(today?.feed?.symbols ?? []).length > 0 && (
              <ul className="feed-list">
                {today.feed.symbols.map((s) => (
                  <li key={s.symbol}>
                    <span className="sym">{s.symbol}</span>
                    <span className="px">{price(s.lastPrice)}</span>
                    <span className={`state feed-${s.state}`}>{FEED_LABEL[s.state]}{s.slot === 'polling' ? ' · 15 s' : ''}</span>
                    <span className="age muted small">{ageText(s.ageMs)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="status-drawer-sep" role="separator" />
            <div className="alert-drawer-head">
              <strong>Execution &amp; reminders</strong>
            </div>
            <ul className="broker-drawer-list">
              <li>
                <div>
                  <strong>Reminders</strong>
                  <span className="muted tiny">Desk, push &amp; webhooks</span>
                </div>
                <div className="broker-drawer-right">
                  <span className="badge pill-live">Active</span>
                  <Link to="/settings/alerts" className="tiny" onClick={() => setStatusOpen(false)}>Alerts</Link>
                </div>
              </li>
              <li>
                <div>
                  <strong>Alpaca</strong>
                  <span className="muted tiny">
                    {alpacaConnected
                      ? today?.broker?.paperRiskIsolated
                        ? 'Paper practice isolated from real-money limits · Routing disabled'
                        : `${alpacaAccount?.equity != null ? `Account value $${Math.round(alpacaAccount.equity).toLocaleString('en-US')}` : 'Broker confirmation connected'} · Routing disabled`
                      : 'Paper practice confirmation ready · Routing disabled'}
                  </span>
                </div>
                <div className="broker-drawer-right">
                  {alpacaConnected && onBrokerRefresh && (
                    <button type="button" className="btn ghost small" onClick={() => onBrokerRefresh()}>Refresh</button>
                  )}
                  <span className="badge pill-muted">Beta</span>
                  <Link to="/settings/connections" className="tiny" onClick={() => setStatusOpen(false)}>{alpacaConnected ? 'Manage' : 'Connect'}</Link>
                </div>
              </li>
              <li className={schwabConnected || schwabConfigured ? undefined : 'is-disabled'}>
                <div>
                  <strong>Charles Schwab</strong>
                  {schwabConnected && schwab?.accountLabel && (
                    <span className="muted tiny"> · {schwab.accountLabel}</span>
                  )}
                  <span className="muted tiny">
                    {schwabConnected
                      ? `${schwabAccount?.equity != null ? `Account value $${Math.round(schwabAccount.equity).toLocaleString('en-US')}` : 'Broker confirmation connected'} · Routing disabled`
                      : schwabConfigured
                        ? 'Read-only broker confirmation ready · Routing disabled'
                        : 'Commercial OAuth pending · Routing disabled'}
                  </span>
                </div>
                <div className="broker-drawer-right">
                  {schwabConnected && onBrokerRefresh && (
                    <button type="button" className="btn ghost small" onClick={() => onBrokerRefresh()}>Refresh</button>
                  )}
                  <span className="badge pill-muted">
                    {schwabConnected ? (schwab?.reconnectWarning ? 'Reconnect' : 'Beta') : schwabConfigured ? 'Beta' : 'Soon'}
                  </span>
                  {(schwabConnected || schwabConfigured) && (
                    <Link to="/settings/connections" className="tiny" onClick={() => setStatusOpen(false)}>{schwabConnected ? 'Manage' : 'Connect'}</Link>
                  )}
                </div>
              </li>
            </ul>
          </section>
        )}
      </div>
      {onToggleAi && (
        <button
          type="button"
          className={`btn ghost small ai-toggle-btn${aiOpen ? ' on' : ''}`}
          aria-expanded={aiOpen}
          onClick={onToggleAi}
        >
          Partner
          {/* While Partner is closed, a quiet dot says something there needs attention (the warning itself is in the feed). */}
          {!aiOpen && aiAttention > 0 && (
            <>
              <span className="ai-toggle-dot" aria-hidden="true" />
              <span className="sr-only">{`, ${aiAttention} ${aiAttention === 1 ? 'item needs' : 'items need'} your attention`}</span>
            </>
          )}
        </button>
      )}
      <div className="topbar-popover-wrap" ref={alertsWrapRef}>
        <button
          ref={alertsBtnRef}
          type="button"
          className={`btn ghost small alerts-btn${alertsError ? ' alerts-offline' : ''}${alertsOpen ? ' on' : ''}`}
          aria-expanded={alertsOpen}
          aria-controls="topbar-alert-history"
          onClick={handleToggleAlerts}
        >
          {alertsError ? 'Alerts offline' : soundMuted ? 'Alerts (muted)' : 'Alerts'}
          {!alertsError && unreadAlerts > 0 && <span className="unread-count" aria-label={`${unreadAlerts} unread`}>{unreadAlerts}</span>}
        </button>
        {alertsOpen && (
          <section id="topbar-alert-history" className="topbar-popover alert-drawer" aria-label="Alert history">
            <div className="alert-drawer-head">
              <strong>Recent alerts</strong>
              <div className="alert-drawer-head-actions">
                <button
                  type="button"
                  className={`btn ghost small sound-toggle-btn${soundMuted ? ' is-muted' : ''}`}
                  aria-label={soundMuted ? 'Unmute desk alert sounds' : 'Mute desk alert sounds'}
                  aria-pressed={soundMuted}
                  onClick={handleToggleSound}
                >
                  {soundMuted ? 'Unmute' : 'Mute'}
                </button>
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => playAlertSound('info', { force: true })}
                >
                  Test chime
                </button>
                {alertsError && <span className="down tiny">{alertsError}</span>}
              </div>
            </div>
            {alertHistory.length === 0 ? (
              <p className="muted tiny alert-empty">{alertsError ? 'Can’t reach /v2/alerts right now.' : 'No worker alerts fired this session yet.'}</p>
            ) : (
              <ul className="alert-history-list">
                {alertHistory.map((a) => (
                  <li key={a.id} className={`alert-history-item alert-kind-${a.kind}`}>
                    <button
                      type="button"
                      className="alert-history-btn"
                      onClick={() => {
                        setAlertsOpen(false)
                        onSelectAlert?.(a)
                      }}
                    >
                      <span className="muted tiny tabular-nums">{a.firedAt ? `${ctTime(a.firedAt)} ${zoneLabel()}` : '—'}</span>
                      <span className="alert-sentence">{a.sentence}</span>
                    </button>
                    {a.ticket && <CopyButton text={a.ticket} label="Copy order" />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
      <div className="topbar-popover-wrap" ref={menuWrapRef}>
        <button
          ref={menuBtnRef}
          type="button"
          className={`btn ghost small account-btn${menuOpen ? ' on' : ''}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title={user?.email}
          onClick={() => { setAlertsOpen(false); setStatusOpen(false); setRiskOpen(false); setMenuOpen((o) => !o) }}
        >
          Account <span aria-hidden="true">▾</span>
        </button>
        {menuOpen && (
          <div className="topbar-popover account-menu" role="menu" aria-label="Account menu">
            <Link to="/settings/risk" role="menuitem" className="menu-item" onClick={() => setMenuOpen(false)}>Risk limits</Link>
            <Link to="/settings/desk" role="menuitem" className="menu-item" onClick={() => setMenuOpen(false)}>Desk settings</Link>
            <Link to="/settings/alerts" role="menuitem" className="menu-item" onClick={() => setMenuOpen(false)}>Alerts</Link>
            <div className="menu-sep" role="separator" />
            <Link to="/settings/account" role="menuitem" className="menu-item" onClick={() => setMenuOpen(false)}>Account</Link>
            <Link to="/settings/connections" role="menuitem" className="menu-item" onClick={() => setMenuOpen(false)}>Connections</Link>
            <Link to="/settings/billing" role="menuitem" className="menu-item" onClick={() => setMenuOpen(false)}>Billing</Link>
            {isAdminUser(user) && (
              <Link to="/admin" role="menuitem" className="menu-item" onClick={() => setMenuOpen(false)}>Admin</Link>
            )}
            <div className="menu-sep" role="separator" />
            <Link to="/welcome" state={{ from: manualFrom }} role="menuitem" className="menu-item" onClick={() => setMenuOpen(false)}>Manual</Link>
            <button type="button" role="menuitem" className="menu-item menu-danger" onClick={handleLogout}>Sign out</button>
          </div>
        )}
      </div>
    </header>
  )
}
