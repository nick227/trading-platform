import { Fragment, useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  fetchAdminPlatformFleet,
  pauseAdminPlatformFleet,
  resumeAdminPlatformFleet,
  toggleAdminBot,
} from '../../../api/adminClient'
import { Button, Notice } from '../../../components/ui'
import { useAdminShell } from '../AdminLayout'
import { AdminPill, formatDateTime, formatMoney, ScopeBadge } from '../adminShared'

/** Operational state → label + tone. Order matches the server's severity order. */
export const FLEET_STATES = {
  stopped: { label: 'Stopped', tone: 'neg' },
  failed: { label: 'Failed', tone: 'neg' },
  blocked: { label: 'Blocked by risk', tone: 'warn' },
  paused: { label: 'Paused', tone: 'neutral' },
  waiting: { label: 'Waiting', tone: 'neutral' },
  active: { label: 'Active', tone: 'pos' },
}

const STATE_ORDER = Object.keys(FLEET_STATES)
const cents = (n) => (n == null ? '—' : formatMoney(Number(n) / 100))

function StatePill({ state }) {
  const meta = FLEET_STATES[state] ?? { label: state, tone: 'neutral' }
  return <AdminPill tone={meta.tone}>{meta.label}</AdminPill>
}

export default function AdminFleetPage() {
  const { isAdmin, actionLoading, setActionLoading, showFeedback, openConfirmDialog, closeConfirmDialog, refreshShell } = useAdminShell()
  const [fleet, setFleet] = useState(null)
  const [error, setError] = useState(null)
  const [expanded, setExpanded] = useState(null)

  const load = useCallback(async () => {
    try {
      const res = await fetchAdminPlatformFleet()
      setFleet(res?.data ?? res)
      setError(null)
    } catch (err) {
      setError(err?.message || 'Could not load the platform fleet')
    }
  }, [])

  useEffect(() => { load() }, [load])

  const runAction = async (fn, success) => {
    setActionLoading(true)
    try {
      await fn()
      showFeedback('success', success)
      closeConfirmDialog()
      await Promise.all([load(), refreshShell?.()])
    } catch (err) {
      showFeedback('error', err?.message || 'Action failed')
    } finally {
      setActionLoading(false)
    }
  }

  const confirmBulk = (resume) => openConfirmDialog({
    title: resume ? 'Resume all platform bots' : 'Pause all platform bots',
    message: resume
      ? 'Re-enables every paused TradeLoom platform bot (the AI bot and the strategy paper bots). Refused while an emergency stop is active.'
      : 'Pauses every TradeLoom platform bot. Queued orders are not cancelled; use the emergency stop to cancel them as well.',
    scope: 'internal',
    scopeLabel: 'All TradeLoom platform bots',
    consequence: resume ? 'Bots evaluate again on the next session close.' : 'No new platform paper orders until resumed.',
    confirmLabel: resume ? 'Resume all' : 'Pause all',
    confirmVariant: resume ? 'primary' : 'danger',
    onConfirm: () => runAction(resume ? resumeAdminPlatformFleet : pauseAdminPlatformFleet, resume ? 'Platform bots resumed' : 'Platform bots paused'),
  })

  const confirmToggle = (bot) => openConfirmDialog({
    title: `${bot.enabled ? 'Pause' : 'Resume'} ${bot.name}`,
    message: bot.enabled
      ? 'Pauses this platform bot. Its recorded history is kept.'
      : 'Resumes this platform bot. Refused while its account is emergency-stopped.',
    scope: 'internal',
    scopeLabel: `Platform bot (${bot.botId})`,
    confirmLabel: bot.enabled ? 'Pause bot' : 'Resume bot',
    confirmVariant: bot.enabled ? 'danger' : 'primary',
    onConfirm: () => runAction(() => toggleAdminBot(bot.botId), bot.enabled ? 'Bot paused' : 'Bot resumed'),
  })

  if (error) return <Notice tone="error">{error}</Notice>
  if (!fleet) return <p className="tl-admin-section-desc">Loading platform fleet…</p>

  const bots = [...(fleet.bots ?? [])].sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state))
  const spend = fleet.aiSpend ?? {}
  const stop = fleet.emergencyStop ?? {}

  return (
    <div data-testid="admin-fleet-page">
      <section className="tl-admin-section" aria-labelledby="fleet-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="fleet-heading">Platform paper bots</h2>
              <ScopeBadge scope="internal" label="TradeLoom platform" />
            </div>
            <p className="tl-admin-section-desc">
              TradeLoom’s own paper bots: one per published strategy plus the AI bot. Their recorded results are public.
            </p>
          </div>
          {isAdmin && (
            <div className="tl-admin-toolbar-filters">
              <Button variant="secondary" size="sm" disabled={actionLoading} onClick={() => confirmBulk(false)}>Pause all</Button>
              <Button variant="secondary" size="sm" disabled={actionLoading || stop.active} onClick={() => confirmBulk(true)}>Resume all</Button>
              <Link to="/admin/system#emergency-stop" className="tl-btn tl-btn--secondary tl-btn--sm">Emergency stop →</Link>
            </div>
          )}
        </div>

        {stop.active && (
          <Notice tone="error">
            Emergency stop active on {stop.accountsStopped} of {stop.accounts} platform accounts
            {stop.partial ? ' (partial)' : ''}{stop.reason ? ` · “${stop.reason}”` : ''}. Clear it in System before resuming.
          </Notice>
        )}

        <div className="tl-admin-kpi-grid">
          <div className="tl-admin-kpi">
            <span className="tl-admin-kpi-label">Platform bots</span>
            <div className="tl-admin-kpi-value">{fleet.total}</div>
            <div className="tl-admin-kpi-meta">
              {STATE_ORDER.filter((s) => fleet.counts?.[s]).map((s) => (
                <span key={s}>{fleet.counts[s]} {FLEET_STATES[s].label.toLowerCase()}</span>
              ))}
            </div>
          </div>
          <div className="tl-admin-kpi">
            <span className="tl-admin-kpi-label">Transactions</span>
            <div className="tl-admin-kpi-value">{bots.reduce((n, b) => n + (b.fillCount ?? 0), 0)}</div>
            <div className="tl-admin-kpi-meta"><span>{bots.reduce((n, b) => n + (b.pendingOrders ?? 0), 0)} orders pending</span></div>
          </div>
          <div className="tl-admin-kpi" data-testid="admin-fleet-ai-spend">
            <span className="tl-admin-kpi-label">AI spend · {spend.period ?? '—'}</span>
            <div className="tl-admin-kpi-value">{cents(spend.flagship?.spentCents)}</div>
            <div className="tl-admin-kpi-meta">
              <span>Flagship budget {cents(spend.flagship?.budgetCents)}</span>
              <span>AI Momentum ≈ ${Number(spend.momentum?.estimatedUsdLast30Days ?? 0).toFixed(4)} / 30 days ({spend.momentum?.cyclesLast30Days ?? 0} cycles)</span>
            </div>
          </div>
          <div className="tl-admin-kpi">
            <span className="tl-admin-kpi-label">AI provider</span>
            <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>{spend.providerConfigured ? 'Configured' : 'Not configured'}</div>
            <div className="tl-admin-kpi-meta">
              <span>Paid calls {spend.paidCallsEnabled ? 'on' : 'off'}</span>
              <span>Flagship {spend.flagshipEnabled ? 'on' : 'off'}</span>
            </div>
          </div>
        </div>

        <div className="tl-admin-table-card">
          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>Bot</th>
                  <th>State</th>
                  <th>Last evaluation</th>
                  <th>Last fill</th>
                  <th className="tl-num">Fills</th>
                  <th className="tl-num">Pending</th>
                  <th className="tl-num">Realized P&amp;L</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {bots.map((b) => (
                  <Fragment key={b.botId}>
                    <tr data-testid={`fleet-row-${b.botId}`}>
                      <td className="tl-admin-cell-primary">
                        <Button variant="link" aria-expanded={expanded === b.botId}
                          onClick={() => setExpanded(expanded === b.botId ? null : b.botId)}>
                          {b.name}
                        </Button>
                        <div className="tl-admin-cell-sub">{b.templateId}</div>
                      </td>
                      <td>
                        <StatePill state={b.state} />
                        {b.stateReason && <div className="tl-admin-cell-sub">{b.stateReason}</div>}
                      </td>
                      <td>
                        {formatDateTime(b.lastEvaluation?.createdAt)}
                        {b.lastEvaluation?.detail && <div className="tl-admin-cell-sub">{b.lastEvaluation.detail}</div>}
                      </td>
                      <td>{b.lastFill ? `${b.lastFill.direction} ${b.lastFill.ticker} · ${b.lastFill.simSession ?? formatDateTime(b.lastFill.filledAt)}` : '—'}</td>
                      <td className="tl-num">{b.fillCount ?? 0}</td>
                      <td className="tl-num">{b.pendingOrders ?? 0}</td>
                      <td className="tl-num">{formatMoney(b.realizedPnl)}</td>
                      <td>
                        {isAdmin && b.state !== 'stopped' && (
                          <Button variant="secondary" size="sm" disabled={actionLoading} onClick={() => confirmToggle(b)}>
                            {b.enabled ? 'Pause' : 'Resume'}
                          </Button>
                        )}
                      </td>
                    </tr>
                    {expanded === b.botId && (
                      <tr>
                        <td colSpan={8}>
                          <div className="tl-admin-dialog-facts">
                            <div><span>Started</span><strong>{formatDateTime(b.startedAt)}</strong></div>
                            <div><span>Portfolio cash</span><strong>{formatMoney(b.portfolio?.cash)}</strong></div>
                            <div><span>Open positions</span><strong>{Object.entries(b.openPositions ?? {}).map(([t, p]) => `${t} ×${p.quantity}`).join(', ') || 'None'}</strong></div>
                            <div><span>Last error</span><strong>{b.lastError ? `${b.lastError.detail} (${formatDateTime(b.lastError.createdAt)})` : 'None'}</strong></div>
                          </div>
                          {b.recentExecutions?.length ? (
                            <table className="tl-admin-table">
                              <thead><tr><th>Order</th><th>Session</th><th>Status</th><th>Reason</th></tr></thead>
                              <tbody>
                                {b.recentExecutions.map((x) => (
                                  <tr key={x.id}>
                                    <td>{x.direction} {x.quantity} {x.ticker}</td>
                                    <td>{x.simSession ?? '—'}</td>
                                    <td>{x.status}</td>
                                    <td>{x.refusalReason || x.cancelReason || '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : <p className="tl-admin-section-desc">No orders yet.</p>}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  )
}
