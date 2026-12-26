// Unified Portfolio & Trade History surface (MR 4 & MR 5 + integration audit).
// Keeps Portfolio (current open holdings) and Trade History (completed closed trades)
// under one primary navigation item with strict independence between lifecycle,
// verification, and environment axes.
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getV2 } from './api.js'
import { dollars, price } from './format.js'
import { environmentBadge, verificationBadge } from './brokerSync.js'
import { Gloss } from './Gloss.jsx'

const SUB_TABS = Object.freeze([
  ['portfolio', 'Open positions'],
  ['history', 'Trade History'],
])

const HISTORY_PAGE_SIZE = 25

const DATE_PRESETS = Object.freeze([
  ['all', 'All dates'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['90d', 'Last 90 days'],
  ['custom', 'Custom range'],
])

const isoDateUtc = (ms) => new Date(ms).toISOString().slice(0, 10)

const resolveDateRange = (preset, customFrom, customTo, nowIso = null) => {
  if (preset === 'all') return { from: null, to: null, invalid: false }
  if (preset === 'custom') {
    const from = customFrom || null
    const to = customTo || null
    const invalid = Boolean(from && to && from > to)
    return { from, to, invalid }
  }
  const days = preset === '7d' ? 7 : preset === '30d' ? 30 : preset === '90d' ? 90 : null
  if (!days) return { from: null, to: null, invalid: false }
  const anchorMs = nowIso && Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now()
  const today = isoDateUtc(anchorMs)
  const from = isoDateUtc(Date.parse(`${today}T12:00:00Z`) - (days - 1) * 86_400_000)
  return { from, to: today, invalid: false }
}

const formatExactUsd = (amount) => {
  if (amount == null || !Number.isFinite(Number(amount))) return null
  const n = Number(amount)
  return `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const formatExactSignedCents = (cents) => {
  if (cents == null || !Number.isFinite(Number(cents))) return '—'
  const n = Number(cents) / 100
  const sign = n > 0 ? '+' : n < 0 ? '−' : ''
  return `${sign}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const formatSignedCents = (cents) => {
  if (cents == null || !Number.isFinite(Number(cents))) return '—'
  return dollars(cents, { signed: true })
}

const formatQty = (qty) => {
  if (qty == null || !Number.isFinite(Number(qty))) return '—'
  const n = Number(qty)
  return Number.isInteger(n) ? String(n) : n.toFixed(6).replace(/\.?0+$/, '')
}

const shortDateFromSession = (session) => {
  if (!session || !/^\d{4}-\d{2}-\d{2}$/.test(session)) return '—'
  return new Date(`${session}T12:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  })
}

const formatSyncAge = (iso, nowIso) => {
  if (!iso) return null
  const nowMs = nowIso ? Date.parse(nowIso) : Date.now()
  const tsMs = Date.parse(iso)
  if (!Number.isFinite(tsMs) || !Number.isFinite(nowMs)) return null
  const s = Math.max(0, Math.round((nowMs - tsMs) / 1000))
  if (s < 60) return 'just now'
  if (s < 3600) {
    const m = Math.round(s / 60)
    return `${m} ${m === 1 ? 'minute' : 'minutes'} ago`
  }
  if (s < 86400) {
    const h = Math.round(s / 3600)
    return `${h} ${h === 1 ? 'hour' : 'hours'} ago`
  }
  const d = Math.round(s / 86400)
  return `${d} ${d === 1 ? 'day' : 'days'} ago`
}

// Account type labels — strictly distinct from verification (Recorded by you is NOT an account type).
const ENV_TAB_LABEL = {
  live: 'Real money',
  paper: 'Paper practice',
  unspecified: 'No account',
}

const PROVIDER_LABEL = {
  alpaca: 'Alpaca',
  schwab: 'Charles Schwab',
}

function describeAccount(account) {
  const provider = PROVIDER_LABEL[account.provider] ?? account.provider ?? 'brokerage'
  const rawLabel = account.accountLabel ? String(account.accountLabel).trim() : ''
  const cleanedLabel = rawLabel
    .replace(/^\b(paper|practice|live|real[- ]money)\b\s*/i, '')
    .trim()
  const typePhrase = account.environment === 'paper'
    ? 'paper practice account'
    : account.environment === 'live'
      ? 'real-money account'
      : 'account'
  return cleanedLabel ? `${provider} ${typePhrase} (${cleanedLabel})` : `${provider} ${typePhrase}`
}

function practiceHistoryNote(verifyFilter) {
  if (verifyFilter === 'confirmed') {
    return 'Showing completed trades confirmed by your paper practice account.'
  }
  if (verifyFilter === 'self_logged') {
    return 'Showing completed trades you recorded yourself.'
  }
  if (verifyFilter === 'partially_confirmed') {
    return 'Showing completed trades that mix broker-matched and recorded activity.'
  }
  return 'Showing completed trades from your paper practice account and any trades you recorded yourself.'
}

function SourceCell({ verification, environment, showEnvTag }) {
  const vb = verificationBadge({ verification })
  const eb = showEnvTag ? environmentBadge(environment) : null
  return (
    <span className="source-cell">
      {vb && <span className={`verify-pill verify-${vb.key}`}>{vb.text}</span>}
      {eb && <span className={`env-pill env-${eb.key}`}>{eb.text}</span>}
    </span>
  )
}

function EnvSwitcher({ availableEnvironments, value, onChange }) {
  const hasLiveAndPaper = availableEnvironments.includes('live') && availableEnvironments.includes('paper')
  if (!hasLiveAndPaper) return null
  return (
    <div className="seg small env-seg" role="group" aria-label="Account type">
      {availableEnvironments.map((env) => (
        <button
          key={env}
          type="button"
          aria-pressed={value === env}
          className={value === env ? 'on' : ''}
          onClick={() => onChange(env)}
        >
          {ENV_TAB_LABEL[env] ?? env}
        </button>
      ))}
    </div>
  )
}

function SyncStatusLine({ account, nowIso }) {
  if (!account) return null
  const accountDesc = describeAccount(account)
  const age = formatSyncAge(account.lastSyncedAt, nowIso)
  const updatedSentence = age
    ? `It was last updated ${age}.`
    : 'We are still waiting for the first update from your broker.'

  if (account.reconnectRequired) {
    return (
      <p className="sync-status-banner tone-down small" role="alert">
        Your {accountDesc} needs to be signed in again before balances and positions can update. {updatedSentence}{' '}
        <Link to="/settings/connections">Reconnect account</Link>
      </p>
    )
  }

  if (account.syncHealth === 'error') {
    return (
      <p className="sync-status-banner tone-down small" role="alert">
        We could not update your {accountDesc} right now. {updatedSentence}{' '}
        <Link to="/settings/connections">Check connection settings</Link>
      </p>
    )
  }

  if (account.syncHealth === 'stale') {
    return (
      <p className="sync-status-banner tone-warn small" role="status">
        Your {accountDesc} was last updated {age ?? 'some time ago'}, so balances and positions may be out of date.{' '}
        <Link to="/settings/connections">Check connection settings</Link>
      </p>
    )
  }

  return (
    <p className="muted small portfolio-hint" role="status">
      {age
        ? `Connected to your ${accountDesc}. Balances and positions were last updated ${age}.`
        : `Connected to your ${accountDesc}. Waiting for the first update from your broker.`}
    </p>
  )
}

function usePortfolioQuery(path, params, reloadKey, { paused = false } = {}) {
  const key = path ? `${path}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString()}` : null
  const [state, setState] = useState({ path: null, key: null, data: null, error: null, loading: Boolean(key && !paused) })

  useEffect(() => {
    if (!key || !path || paused) return undefined
    let active = true
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ''))
    setState((prev) => ({
      path,
      key,
      data: prev.path === path ? prev.data : null,
      error: null,
      loading: true,
    }))
    getV2(path, clean)
      .then((data) => {
        if (!active) return
        setState({ path, key, data, error: null, loading: false })
      })
      .catch((err) => {
        if (!active) return
        setState({ path, key, data: null, error: err?.message ?? 'Could not load data.', loading: false })
      })
    return () => { active = false }
  }, [key, path, reloadKey, paused]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    data: state.path === path ? state.data : null,
    error: state.key === key ? state.error : null,
    loading: !paused && (state.key !== key || state.loading),
  }
}

export function PortfolioView({
  selectedTradeId = null,
  selectedPositionId = null,
  onSelectTrade = null,
  onSelectPosition = null,
  onOpenLive = null,
  onBrokerRefresh = null,
  onClearSelection = null,
  revision = 0,
}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const subTab = searchParams.get('tab') === 'history' ? 'history' : 'portfolio'
  const [envFilter, setEnvFilter] = useState('all')
  const [portfolioVerifyFilter, setPortfolioVerifyFilter] = useState('all')
  const [verifyFilter, setVerifyFilter] = useState('all')
  const [symbolFilter, setSymbolFilter] = useState('')
  const [datePreset, setDatePreset] = useState('all')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [page, setPage] = useState(1)
  const [manualReload, setManualReload] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState(null)

  const reloadKey = `${revision}:${manualReload}`
  const dateRange = useMemo(
    () => resolveDateRange(datePreset, customFrom, customTo),
    [datePreset, customFrom, customTo],
  )

  const portfolio = usePortfolioQuery(
    subTab === 'portfolio' ? '/v2/portfolio' : null,
    {
      environment: envFilter !== 'all' ? envFilter : undefined,
      verification: portfolioVerifyFilter !== 'all' ? portfolioVerifyFilter : undefined,
    },
    reloadKey,
  )

  const history = usePortfolioQuery(
    subTab === 'history' ? '/v2/trades' : null,
    {
      verification: verifyFilter,
      environment: envFilter !== 'all' ? envFilter : undefined,
      symbol: symbolFilter || undefined,
      from: dateRange.from || undefined,
      to: dateRange.to || undefined,
      page,
      pageSize: HISTORY_PAGE_SIZE,
    },
    reloadKey,
    { paused: dateRange.invalid },
  )

  const activeAvailableEnvs = useMemo(() => (
    subTab === 'portfolio'
      ? (portfolio.data?.availableEnvironments ?? [])
      : (history.data?.availableEnvironments ?? [])
  ), [subTab, portfolio.data?.availableEnvironments, history.data?.availableEnvironments])

  const hasLiveAndPaper = activeAvailableEnvs.includes('live') && activeAvailableEnvs.includes('paper')

  // Never allow unfiltered live + paper aggregation in the UI.
  useEffect(() => {
    if (hasLiveAndPaper && envFilter === 'all') {
      setEnvFilter('live')
      setPage(1)
    }
  }, [hasLiveAndPaper, envFilter])

  const effectivePortfolio = portfolio.data
  const effectiveHistory = history.data

  const portfolioEnvsPresent = useMemo(() => {
    const envs = new Set((effectivePortfolio?.positions ?? []).map((p) => p.environment))
    return envs.has('live') && envs.has('paper')
  }, [effectivePortfolio?.positions])

  const historyEnvsPresent = useMemo(() => {
    const envs = new Set((effectiveHistory?.items ?? []).map((t) => t.environment))
    return envs.has('live') && envs.has('paper')
  }, [effectiveHistory?.items])

  const showPortfolioEnvTag = portfolioEnvsPresent
  const showHistoryEnvTag = historyEnvsPresent
  const hasMultipleAccounts = (effectivePortfolio?.accounts?.length ?? 0) > 1
  const showSinglePracticeHistoryNote = Boolean(
    effectiveHistory?.availableEnvironments?.includes('paper') && !hasLiveAndPaper,
  )

  const changeSubTab = (next) => {
    if (next === subTab) return
    onClearSelection?.()
    setPage(1)
    setRefreshError(null)
    const nextParams = new URLSearchParams(searchParams)
    if (next === 'history') nextParams.set('tab', 'history')
    else nextParams.delete('tab')
    setSearchParams(nextParams, { replace: false })
  }

  const changeEnv = (next) => {
    if (next !== envFilter) onClearSelection?.()
    setEnvFilter(next)
    setPage(1)
  }

  const handleRefresh = async () => {
    if (!onBrokerRefresh || refreshing) return
    setRefreshing(true)
    setRefreshError(null)
    try {
      await onBrokerRefresh()
      setManualReload((n) => n + 1)
    } catch {
      setRefreshError('We could not refresh your brokerage data right now. Please try again in a moment.')
    } finally {
      setRefreshing(false)
    }
  }

  const changeVerify = (next) => {
    setVerifyFilter(next)
    setPage(1)
  }

  const changeSymbol = (next) => {
    setSymbolFilter(next)
    setPage(1)
  }

  const changeDatePreset = (next) => {
    if (next !== datePreset) onClearSelection?.()
    setDatePreset(next)
    setPage(1)
  }

  const changeCustomFrom = (next) => {
    onClearSelection?.()
    setCustomFrom(next)
    setPage(1)
  }

  const changeCustomTo = (next) => {
    onClearSelection?.()
    setCustomTo(next)
    setPage(1)
  }

  const clearCustomDates = () => {
    onClearSelection?.()
    setCustomFrom('')
    setCustomTo('')
    setPage(1)
  }

  const handleRowClickPosition = (pos) => {
    if (pos.eventId && onSelectTrade) {
      onSelectTrade({ id: pos.eventId, session: pos.session, symbol: pos.symbol, kind: 'position' })
    } else if (onSelectPosition) {
      onSelectPosition(pos)
    } else if (pos.symbol && onOpenLive) {
      onOpenLive(pos.symbol)
    }
  }

  const handleRowClickTrade = (trade) => {
    if (onSelectTrade) {
      onSelectTrade({ id: trade.id, session: trade.session, symbol: trade.symbol, kind: 'closed' })
    }
  }

  const renderPortfolio = () => {
    if (portfolio.loading && !effectivePortfolio) {
      return <p className="muted small portfolio-state">Loading portfolio…</p>
    }
    if (portfolio.error && !effectivePortfolio) {
      return (
        <div className="retry-row portfolio-state" role="alert">
          <p className="muted small">{portfolio.error}</p>
          <button type="button" className="btn ghost small" onClick={() => setManualReload((n) => n + 1)}>Retry</button>
        </div>
      )
    }
    if (!effectivePortfolio) return null

    const { account, summary, positions, brokerConnected, countsByVerification, now } = effectivePortfolio
    const showBrokerBalances = portfolioVerifyFilter !== 'self_logged'
    const showEquity = showBrokerBalances && account != null && account.equity != null
    const showCash = showBrokerBalances && account != null && account.cash != null
    const openPnl = summary?.mixedLiveAndPaper ? null : summary?.openPnlCents
    const pnlClass = openPnl == null ? '' : openPnl > 0 ? 'up' : openPnl < 0 ? 'down' : ''
    const hasMultipleVerifyLevels = Boolean(
      countsByVerification && (
        [countsByVerification.confirmed, countsByVerification.partially_confirmed, countsByVerification.self_logged]
          .filter((c) => c > 0).length > 1
        || portfolioVerifyFilter !== 'all'
      ),
    )
    const hasPartialPositions = (countsByVerification?.partially_confirmed ?? 0) > 0 || portfolioVerifyFilter === 'partially_confirmed'
    const verifyTabs = [
      ['all', 'All'],
      ['confirmed', 'Confirmed'],
      ...(hasPartialPositions ? [['partially_confirmed', 'Partially confirmed']] : []),
      ['self_logged', 'Recorded by you'],
    ]

    return (
      <div className="portfolio-body">
        <div className="metric-strip" role="region" aria-label="Portfolio summary">
          {showEquity && (
            <div className="metric-card">
              <span className="metric-label">Account value <Gloss term="accountEquity" /></span>
              <strong className="metric-value tabular-nums">{formatExactUsd(account.equity)}</strong>
            </div>
          )}
          {showCash && (
            <div className="metric-card">
              <span className="metric-label">Available cash</span>
              <strong className="metric-value tabular-nums">{formatExactUsd(account.cash)}</strong>
            </div>
          )}
          {!showEquity && !showCash && (
            <div className="metric-card">
              <span className="metric-label">Open positions</span>
              <strong className="metric-value tabular-nums">{summary?.openPositions ?? 0}</strong>
            </div>
          )}
          <div className="metric-card">
            <span className="metric-label">Open profit / loss <Gloss term="openPnl" /></span>
            <strong className={`metric-value tabular-nums ${pnlClass}`}>
              {summary?.mixedLiveAndPaper ? '—' : formatExactSignedCents(openPnl)}
            </strong>
          </div>
        </div>

        {!brokerConnected && (
          <p className="muted small portfolio-hint">
            Showing the trades you recorded. <Link to="/settings/connections">Connect a broker</Link> to fill this in automatically.
          </p>
        )}

        {brokerConnected && account && <SyncStatusLine account={account} nowIso={now} />}

        {refreshError && (
          <p className="sync-status-banner tone-down small refresh-error-banner" role="alert">
            {refreshError}
          </p>
        )}

        {summary?.mixedLiveAndPaper && (
          <p className="muted small portfolio-hint">
            Real-money and paper practice accounts are never combined. Choose Real money or Paper practice above to view your totals.
          </p>
        )}

        <section className="portfolio-section" aria-labelledby="open-positions-heading">
          <div className="portfolio-section-head">
            <h3 id="open-positions-heading">Open positions</h3>
            <div className="portfolio-head-actions">
              {hasMultipleVerifyLevels && (
                <div className="seg small" role="group" aria-label="Filter positions by verification">
                  {verifyTabs.map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={portfolioVerifyFilter === k}
                      className={portfolioVerifyFilter === k ? 'on' : ''}
                      onClick={() => setPortfolioVerifyFilter(k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {brokerConnected && onBrokerRefresh && (
                <button
                  type="button"
                  className="btn ghost small"
                  disabled={refreshing}
                  aria-busy={refreshing || undefined}
                  onClick={handleRefresh}
                >
                  {refreshing ? 'Updating…' : 'Update from broker'}
                </button>
              )}
            </div>
          </div>

          {positions.length === 0 ? (
            <div className="card empty-table-card">
              <p>No open positions.</p>
              <p className="muted small">A trade shows here after you record a buy.</p>
              <Link to="/schedule" className="btn outline small empty-table-action">Go to Schedule</Link>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Symbol</th>
                    <th scope="col" className="num">Shares</th>
                    <th scope="col" className="num">Avg. buy price</th>
                    <th scope="col" className="num">Open profit / loss</th>
                    <th scope="col"><span className="th-with-gloss">Verification <Gloss term="verification" /></span></th>
                    <th scope="col" className="row-chevron-col" aria-label="Details" />
                  </tr>
                </thead>
                <tbody>
                  {positions.map((pos) => {
                    const isSelected = Boolean(
                      (pos.eventId && selectedTradeId === pos.eventId)
                      || (!pos.eventId && selectedPositionId === pos.id),
                    )
                    const rowPnlClass = pos.unrealizedPnlCents == null ? 'muted' : pos.unrealizedPnlCents > 0 ? 'up' : pos.unrealizedPnlCents < 0 ? 'down' : ''
                    const acctHint = hasMultipleAccounts && pos.accountLabel
                      ? `${PROVIDER_LABEL[pos.provider] ?? pos.provider ?? ''} ${pos.accountLabel}`.trim()
                      : null
                    return (
                      <tr
                        key={pos.id}
                        className={`is-clickable${isSelected ? ' is-selected' : ''}`}
                        onClick={() => handleRowClickPosition(pos)}
                      >
                        <td>
                          <button
                            type="button"
                            className="row-link-btn"
                            onClick={(e) => { e.stopPropagation(); handleRowClickPosition(pos) }}
                          >
                            <strong>{pos.symbol}</strong>
                            {pos.side === 'short' && <span className="muted tiny"> · Short</span>}
                            {acctHint && <span className="muted tiny row-sub">{acctHint}</span>}
                          </button>
                        </td>
                        <td className="num tabular-nums">{formatQty(pos.qty)}</td>
                        <td className="num tabular-nums">{pos.avgEntryPrice != null ? price(pos.avgEntryPrice) : '—'}</td>
                        <td className={`num tabular-nums ${rowPnlClass}`}>
                          {pos.unrealizedPnlCents != null ? formatSignedCents(pos.unrealizedPnlCents) : '—'}
                        </td>
                        <td>
                          <SourceCell
                            verification={pos.verification}
                            environment={pos.environment}
                            showEnvTag={showPortfolioEnvTag}
                          />
                        </td>
                        <td className="row-chevron-col" aria-hidden="true">›</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    )
  }

  const renderHistory = () => {
    if (history.loading && !effectiveHistory) {
      return <p className="muted small portfolio-state">Loading trade history…</p>
    }
    if (history.error && !effectiveHistory) {
      return (
        <div className="retry-row portfolio-state" role="alert">
          <p className="muted small">{history.error}</p>
          <button type="button" className="btn ghost small" onClick={() => setManualReload((n) => n + 1)}>Retry</button>
        </div>
      )
    }
    if (!effectiveHistory) return null

    const { summary, countsByVerification, symbols, pagination, items } = effectiveHistory
    const mixed = Boolean(summary?.mixedLiveAndPaper)
    const realized = mixed ? null : summary?.realizedPnlCents
    const pnlClass = realized == null ? '' : realized > 0 ? 'up' : realized < 0 ? 'down' : ''
    const hasPartial = (countsByVerification?.partially_confirmed ?? 0) > 0 || verifyFilter === 'partially_confirmed'
    const verifyTabs = [
      ['all', 'All'],
      ['confirmed', 'Confirmed'],
      ...(hasPartial ? [['partially_confirmed', 'Partially confirmed']] : []),
      ['self_logged', 'Recorded by you'],
    ]
    // With no completed trades at all, filters have nothing to narrow: show one plain line instead.
    const filtered = verifyFilter !== 'all' || datePreset !== 'all' || Boolean(symbolFilter)
    if (items.length === 0 && !filtered && !(summary?.closedTrades > 0)) {
      return (
        <div className="portfolio-body">
          <div className="card empty-table-card">
            <p>No completed trades yet.</p>
            <p className="muted small">A trade shows here after you sell all its shares.</p>
          </div>
        </div>
      )
    }

    return (
      <div className="portfolio-body">
        <div className="metric-strip" role="region" aria-label="Trade history summary">
          <div className="metric-card">
            <span className="metric-label">Completed profit / loss <Gloss term="realizedPnl" /></span>
            <strong className={`metric-value tabular-nums ${pnlClass}`}>
              {mixed ? '—' : summary?.closedTrades > 0 ? formatExactSignedCents(realized) : '—'}
            </strong>
          </div>
          <div className="metric-card">
            <span className="metric-label">Completed trades</span>
            <strong className="metric-value tabular-nums">{summary?.closedTrades ?? 0}</strong>
          </div>
          <div className="metric-card">
            <span className="metric-label">Win rate <Gloss term="winRate" /></span>
            <strong className="metric-value tabular-nums">
              {mixed ? '—' : summary?.winRatePct != null ? `${Math.round(summary.winRatePct)}%` : '—'}
            </strong>
          </div>
        </div>

        {summary?.adherence?.rated > 0 && (
          <p className="history-adherence small" aria-label="Followed the plan">
            <strong>Followed the plan in {summary.adherence.followed} of {summary.adherence.rated} checked-in trades.</strong>
            {!mixed && summary.adherence.followedPnlCents != null && <> {formatExactSignedCents(summary.adherence.followedPnlCents)} when followed.</>}
            {!mixed && summary.adherence.brokePnlCents != null && <> {formatExactSignedCents(summary.adherence.brokePnlCents)} when not.</>}
          </p>
        )}

        {mixed && (
          <p className="muted small portfolio-hint">
            Real-money and paper practice accounts are never combined. Choose Real money or Paper practice above to view your totals.
          </p>
        )}

        {showSinglePracticeHistoryNote && (
          <p className="muted small portfolio-hint">
            {practiceHistoryNote(verifyFilter)}
          </p>
        )}

        <div className="history-filters">
          <div className="seg small" role="group" aria-label="Filter by verification">
            {verifyTabs.map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={verifyFilter === k}
                className={verifyFilter === k ? 'on' : ''}
                onClick={() => changeVerify(k)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="history-filters-right">
            <label className="select small">
              <span className="sr-only">Filter by date range</span>
              <select aria-label="Filter by date range" value={datePreset} onChange={(e) => changeDatePreset(e.target.value)}>
                {DATE_PRESETS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
            {symbols.length > 0 && (
              <label className="select small">
                <span className="sr-only">Filter by symbol</span>
                <select aria-label="Filter by symbol" value={symbolFilter} onChange={(e) => changeSymbol(e.target.value)}>
                  <option value="">All symbols</option>
                  {symbols.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            )}
          </div>
        </div>

        {datePreset === 'custom' && (
          <div className="history-date-row">
            <label className="history-date-field">
              <span className="muted tiny">From</span>
              <input
                type="date"
                aria-label="From date"
                value={customFrom}
                onChange={(e) => changeCustomFrom(e.target.value)}
              />
            </label>
            <label className="history-date-field">
              <span className="muted tiny">To</span>
              <input
                type="date"
                aria-label="To date"
                value={customTo}
                onChange={(e) => changeCustomTo(e.target.value)}
              />
            </label>
            {(customFrom || customTo) && (
              <button type="button" className="btn ghost small" onClick={clearCustomDates}>
                Clear dates
              </button>
            )}
          </div>
        )}

        {dateRange.invalid && (
          <p className="sync-status-banner tone-down small refresh-error-banner" role="alert">
            Start date must be on or before the end date.
          </p>
        )}

        {items.length === 0 ? (
          <div className="card empty-table-card">
            <p>No completed trades match these filters.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Symbol</th>
                  <th scope="col" className="num">Shares</th>
                  <th scope="col" className="num">Profit / loss</th>
                  <th scope="col"><span className="th-with-gloss">Verification <Gloss term="verification" /></span></th>
                  <th scope="col" className="row-chevron-col" aria-label="Details" />
                </tr>
              </thead>
              <tbody>
                {items.map((trade) => {
                  const isSelected = selectedTradeId === trade.id
                  const rowPnlClass = trade.pnlCents > 0 ? 'up' : trade.pnlCents < 0 ? 'down' : ''
                  return (
                    <tr
                      key={trade.id}
                      className={`is-clickable${isSelected ? ' is-selected' : ''}`}
                      onClick={() => handleRowClickTrade(trade)}
                    >
                      <td className="tabular-nums muted">{shortDateFromSession(trade.session)}</td>
                      <td>
                        <button
                          type="button"
                          className="row-link-btn"
                          onClick={(e) => { e.stopPropagation(); handleRowClickTrade(trade) }}
                        >
                          <strong>{trade.symbol}</strong>
                        </button>
                      </td>
                      <td className="num tabular-nums">{formatQty(trade.qty)}</td>
                      <td className={`num tabular-nums ${rowPnlClass}`}>
                        {formatSignedCents(trade.pnlCents)}
                      </td>
                      <td>
                        <SourceCell
                          verification={trade.verification}
                          environment={trade.environment}
                          showEnvTag={showHistoryEnvTag}
                        />
                      </td>
                      <td className="row-chevron-col" aria-hidden="true">›</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {pagination && pagination.total > 0 && (() => {
          const start = (pagination.page - 1) * pagination.pageSize + 1
          const end = Math.min(pagination.total, start + items.length - 1)
          const countText = pagination.totalPages > 1
            ? `Showing ${start}–${end} of ${pagination.total} completed trades`
            : `Showing ${pagination.total} completed ${pagination.total === 1 ? 'trade' : 'trades'}`
          return (
            <div className="pagination-bar">
              <p className="muted tiny tabular-nums pagination-meta">{countText}</p>
              {pagination.totalPages > 1 && (
                <nav className="portfolio-head-actions" aria-label="Trade history pagination">
                  <button
                    type="button"
                    className="btn ghost small"
                    disabled={pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <span className="muted tiny tabular-nums">
                    Page {pagination.page} of {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn ghost small"
                    disabled={pagination.page >= pagination.totalPages}
                    onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  >
                    Next
                  </button>
                </nav>
              )}
            </div>
          )
        })()}
      </div>
    )
  }

  return (
    <section className="panel portfolio-view" aria-label={subTab === 'portfolio' ? 'Portfolio' : 'Trade History'}>
      <div className="panel-head portfolio-head">
        <div className="portfolio-head-left">
          <h2>Portfolio</h2>
          <div className="seg small" role="tablist" aria-label="Portfolio sections">
            {SUB_TABS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={subTab === k}
                className={subTab === k ? 'on' : ''}
                onClick={() => changeSubTab(k)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <EnvSwitcher
          availableEnvironments={activeAvailableEnvs}
          value={envFilter}
          onChange={changeEnv}
        />
      </div>
      {subTab === 'portfolio' ? renderPortfolio() : renderHistory()}
    </section>
  )
}
