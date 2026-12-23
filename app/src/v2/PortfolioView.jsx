// Unified Portfolio & Trade History surface (MR 4 & MR 5 + integration audit).
// Keeps Portfolio (current open holdings) and Trade History (completed closed trades)
// under one primary navigation item with strict independence between lifecycle,
// verification, and environment axes.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getV2 } from './api.js'
import { dollars, price } from './format.js'
import { environmentBadge, verificationBadge } from './brokerSync.js'

const SUB_TABS = Object.freeze([
  ['portfolio', 'Portfolio'],
  ['history', 'Trade History'],
])

const HISTORY_PAGE_SIZE = 25

const formatExactUsd = (amount) => {
  if (amount == null || !Number.isFinite(Number(amount))) return null
  const n = Number(amount)
  return `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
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
  if (!iso) return 'never'
  const nowMs = nowIso ? Date.parse(nowIso) : Date.now()
  const tsMs = Date.parse(iso)
  if (!Number.isFinite(tsMs) || !Number.isFinite(nowMs)) return 'unknown'
  const s = Math.max(0, Math.round((nowMs - tsMs) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

// Environment axis labels — strictly distinct from verification (Self-logged is NOT an environment).
const ENV_TAB_LABEL = {
  live: 'Live',
  paper: 'Paper',
  unspecified: 'Unspecified',
}

const PROVIDER_LABEL = {
  alpaca: 'Alpaca',
  schwab: 'Schwab',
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
    <div className="seg small env-seg" role="group" aria-label="Account environment">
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
  const provider = PROVIDER_LABEL[account.provider] ?? account.provider ?? 'Broker'
  const envLabel = account.environment === 'live' ? 'Live' : account.environment === 'paper' ? 'Paper' : null
  const rawLabel = account.accountLabel ? String(account.accountLabel).trim() : null
  const labelHasEnv = Boolean(rawLabel && envLabel && new RegExp(`\\b${envLabel}\\b`, 'i').test(rawLabel))
  const title = [provider, labelHasEnv ? null : envLabel, rawLabel].filter(Boolean).join(' · ')
  const lastText = account.lastSyncedAt
    ? `Last synced ${formatSyncAge(account.lastSyncedAt, nowIso)}`
    : 'Waiting for first sync'

  if (account.syncHealth === 'error' || account.reconnectRequired) {
    return (
      <p className="sync-status-banner tone-down small" role="alert">
        <span>
          <strong>{title}</strong> — {account.reconnectRequired ? 'Reconnect required' : 'Sync error'}
          {account.lastError ? ` (${account.lastError})` : ''}. {lastText}.{' '}
          <Link to="/settings/connections">Manage connection</Link>
        </span>
      </p>
    )
  }

  if (account.syncHealth === 'stale') {
    return (
      <p className="sync-status-banner tone-warn small" role="status">
        <span>
          <strong>{title}</strong> — Sync data may be stale. {lastText}.{' '}
          <Link to="/settings/connections">Connections</Link>
        </span>
      </p>
    )
  }

  return (
    <p className="muted small portfolio-hint" role="status">
      {account.environment === 'paper' && <span className="env-pill env-paper">Paper</span>}
      <span>{[provider, rawLabel].filter(Boolean).join(' · ')} · {lastText}.</span>
    </p>
  )
}

function usePortfolioQuery(path, params, reloadKey) {
  const key = path ? `${path}?${new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString()}` : null
  const [state, setState] = useState({ key: null, data: null, error: null, loading: Boolean(key) })

  useEffect(() => {
    if (!key || !path) return undefined
    let active = true
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ''))
    setState((prev) => ({
      key,
      data: prev.key === key ? prev.data : null,
      error: null,
      loading: true,
    }))
    getV2(path, clean)
      .then((data) => {
        if (!active) return
        setState({ key, data, error: null, loading: false })
      })
      .catch((err) => {
        if (!active) return
        setState({ key, data: null, error: err?.message ?? 'Could not load data.', loading: false })
      })
    return () => { active = false }
  }, [key, path, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    data: state.key === key ? state.data : null,
    error: state.key === key ? state.error : null,
    loading: state.key !== key || state.loading,
  }
}

export function PortfolioView({
  selectedTradeId = null,
  selectedPositionId = null,
  onSelectTrade = null,
  onSelectPosition = null,
  onOpenLive = null,
  onBrokerRefresh = null,
  revision = 0,
}) {
  const [subTab, setSubTab] = useState('portfolio')
  const [envFilter, setEnvFilter] = useState('all')
  const [portfolioVerifyFilter, setPortfolioVerifyFilter] = useState('all')
  const [verifyFilter, setVerifyFilter] = useState('all')
  const [symbolFilter, setSymbolFilter] = useState('')
  const [page, setPage] = useState(1)
  const [manualReload, setManualReload] = useState(0)

  const reloadKey = `${revision}:${manualReload}`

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
      page,
      pageSize: HISTORY_PAGE_SIZE,
    },
    reloadKey,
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

  const showPortfolioEnvTag = Boolean(
    effectivePortfolio?.availableEnvironments?.includes('paper')
    && !hasLiveAndPaper,
  )
  const showHistoryEnvTag = Boolean(
    effectiveHistory?.availableEnvironments?.includes('paper')
    && !hasLiveAndPaper,
  )

  const changeEnv = (next) => {
    setEnvFilter(next)
    setPage(1)
  }

  const changeVerify = (next) => {
    setVerifyFilter(next)
    setPage(1)
  }

  const changeSymbol = (next) => {
    setSymbolFilter(next)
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
    const showEquity = account != null && account.equity != null
    const showCash = account != null && account.cash != null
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
      ['self_logged', 'Self-logged'],
    ]

    return (
      <div className="portfolio-body">
        <div className="metric-strip" role="region" aria-label="Portfolio summary">
          {showEquity && (
            <div className="metric-card">
              <span className="metric-label">Account equity</span>
              <strong className="metric-value tabular-nums">{formatExactUsd(account.equity)}</strong>
            </div>
          )}
          {showCash && (
            <div className="metric-card">
              <span className="metric-label">Cash</span>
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
            <span className="metric-label">Open P&amp;L</span>
            <strong className={`metric-value tabular-nums ${pnlClass}`}>
              {summary?.mixedLiveAndPaper ? 'Separated' : formatSignedCents(openPnl)}
            </strong>
          </div>
        </div>

        {!brokerConnected && (
          <p className="muted small portfolio-hint">
            No brokerage account connected. Tracking self-logged positions only.{' '}
            <Link to="/settings/connections">Connect a brokerage account</Link> to sync balances and confirm fills.
          </p>
        )}

        {brokerConnected && account && <SyncStatusLine account={account} nowIso={now} />}

        {summary?.mixedLiveAndPaper && (
          <p className="muted small portfolio-hint">
            Live and paper holdings are kept separate. Pick an environment above to view totals.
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
                <button type="button" className="btn ghost small" onClick={() => onBrokerRefresh()}>Refresh sync</button>
              )}
            </div>
          </div>

          {positions.length === 0 ? (
            <div className="card empty-table-card">
              <p>No open positions right now.</p>
              <p className="muted small">Scheduled reminders stay on your calendar until you record a fill or a broker execution syncs.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Symbol</th>
                    <th scope="col" className="num">Qty</th>
                    <th scope="col" className="num">Avg. entry</th>
                    <th scope="col" className="num">P&amp;L</th>
                    <th scope="col">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((pos) => {
                    const isSelected = Boolean(
                      (pos.eventId && selectedTradeId === pos.eventId)
                      || (!pos.eventId && selectedPositionId === pos.id),
                    )
                    const rowPnlClass = pos.unrealizedPnlCents == null ? 'muted' : pos.unrealizedPnlCents > 0 ? 'up' : pos.unrealizedPnlCents < 0 ? 'down' : ''
                    const acctHint = pos.accountLabel ? `${PROVIDER_LABEL[pos.provider] ?? pos.provider ?? ''} ${pos.accountLabel}`.trim() : null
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
      ['self_logged', 'Self-logged'],
    ]

    return (
      <div className="portfolio-body">
        <div className="metric-strip" role="region" aria-label="Trade history summary">
          <div className="metric-card">
            <span className="metric-label">Realized P&amp;L</span>
            <strong className={`metric-value tabular-nums ${pnlClass}`}>
              {mixed ? 'Separated' : summary?.closedTrades > 0 ? formatSignedCents(realized) : '—'}
            </strong>
          </div>
          <div className="metric-card">
            <span className="metric-label">Closed trades</span>
            <strong className="metric-value tabular-nums">{summary?.closedTrades ?? 0}</strong>
          </div>
          <div className="metric-card">
            <span className="metric-label">Win rate</span>
            <strong className="metric-value tabular-nums">
              {mixed ? 'Separated' : summary?.winRatePct != null ? `${Math.round(summary.winRatePct)}%` : '—'}
            </strong>
          </div>
        </div>

        {mixed && (
          <p className="muted small portfolio-hint">
            Live and paper results are kept separate. Pick an environment above to view totals.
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

        {items.length === 0 ? (
          <div className="card empty-table-card">
            <p>No completed trades match this view yet.</p>
            <p className="muted small">Completed trades appear here once every share is closed. Unfilled reminders never enter Trade History.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Symbol</th>
                  <th scope="col" className="num">Qty</th>
                  <th scope="col" className="num">P&amp;L</th>
                  <th scope="col">Source</th>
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
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {pagination && pagination.totalPages > 1 && (
          <nav className="pagination-bar" aria-label="Trade history pagination">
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
  }

  return (
    <section className="panel portfolio-view" aria-label={subTab === 'portfolio' ? 'Portfolio' : 'Trade History'}>
      <div className="panel-head portfolio-head">
        <div className="portfolio-head-left">
          <h2>{subTab === 'portfolio' ? 'Portfolio' : 'Trade History'}</h2>
          <div className="seg small" role="tablist" aria-label="Portfolio sections">
            {SUB_TABS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={subTab === k}
                className={subTab === k ? 'on' : ''}
                onClick={() => { setSubTab(k); setPage(1) }}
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
