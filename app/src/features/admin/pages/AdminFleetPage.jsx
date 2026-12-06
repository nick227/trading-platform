import { Fragment, useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  compareAdminFleetExperiments,
  fetchAdminPlatformFleet,
  pauseAdminPlatformFleet,
  resumeAdminPlatformFleet,
  runAdminPlatformBotDiagnostic,
  setAdminPlatformBotBroadcasting,
  toggleAdminBot,
  updateAdminPlatformBotConfig,
} from '../../../api/adminClient'
import { Button, Notice } from '../../../components/ui'
import { useAdminShell } from '../AdminLayout'
import { AdminPill, formatDateTime, formatMoney, ScopeBadge } from '../adminShared'

/** Operational state → label + tone. Order matches the server's severity order. */
export const FLEET_STATES = {
  stopped: { label: 'Stopped', tone: 'neg' },
  failed: { label: 'Check failed', tone: 'neg' },
  blocked: { label: 'Held by risk limits', tone: 'warn' },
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
  const [diagnostics, setDiagnostics] = useState({})
  const [configDrafts, setConfigDrafts] = useState({})
  const [experiments, setExperiments] = useState(null)
  const [experimentLoading, setExperimentLoading] = useState(false)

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

  const toggleExpand = (bot) => {
    if (expanded === bot.botId) {
      setExpanded(null)
      return
    }
    setExpanded(bot.botId)
    setConfigDrafts((prev) => prev[bot.botId] ? prev : {
      ...prev,
      [bot.botId]: {
        symbols: Array.isArray(bot.symbols) ? bot.symbols.join(', ') : '',
        maxOrderNotional: bot.maxOrderNotional ?? 2000,
      },
    })
  }

  const handleDryRun = async (botId) => {
    setActionLoading(true)
    try {
      const res = await runAdminPlatformBotDiagnostic(botId)
      const data = res?.data ?? res
      setDiagnostics((prev) => ({ ...prev, [botId]: data }))
      setExpanded(botId)
      showFeedback('success', `Dry run completed (${data.readiness}) — operational state unchanged`)
    } catch (err) {
      showFeedback('error', err?.message || 'Dry run failed')
    } finally {
      setActionLoading(false)
    }
  }

  const handleBroadcastingToggle = async (bot) => {
    const next = !bot.profile?.broadcasting
    await runAction(
      () => setAdminPlatformBotBroadcasting(bot.botId, next),
      next ? `Broadcasting enabled for @${bot.profile?.handle}` : `Broadcasting paused for @${bot.profile?.handle}`
    )
  }

  const handleConfigSubmit = async (e, botId) => {
    e.preventDefault()
    const draft = configDrafts[botId] ?? {}
    const symbols = String(draft.symbols ?? '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
    const maxOrderNotional = Number(draft.maxOrderNotional)
    await runAction(
      () => updateAdminPlatformBotConfig(botId, { symbols, maxOrderNotional }),
      'Platform bot configuration updated'
    )
  }

  const handleRunComparison = async () => {
    setExperimentLoading(true)
    try {
      const res = await compareAdminFleetExperiments({ sessionsCount: 30, baselineSessionsCount: 60 })
      setExperiments(res?.data ?? res)
    } catch (err) {
      showFeedback('error', err?.message || 'Experiment comparison failed')
    } finally {
      setExperimentLoading(false)
    }
  }

  if (error) return <Notice tone="error">{error}</Notice>
  if (!fleet) return <p className="tl-admin-section-desc">Loading platform fleet…</p>

  const bots = [...(fleet.bots ?? [])].sort((a, b) => STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state))
  const spend = fleet.aiSpend ?? {}
  const stop = fleet.emergencyStop ?? {}
  const deps = fleet.dependencies ?? {}
  const broadcastingCount = fleet.broadcastingCount ?? bots.filter((b) => b.profile?.broadcasting).length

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
              <span>{broadcastingCount} broadcasting</span>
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
            <span className="tl-admin-kpi-label">AI &amp; research dependencies</span>
            <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>{spend.providerConfigured ? 'Configured' : 'Not configured'}</div>
            <div className="tl-admin-kpi-meta">
              <span>Paid calls {spend.paidCallsEnabled ? 'on' : 'off'}</span>
              <span>Flagship {spend.flagshipEnabled ? 'on' : 'off'}</span>
              <span>Personal AI {deps.userAiTradersEnabled && deps.userAiBudgetConfigured ? 'on' : 'off'}</span>
              <span>Alpha pipeline {deps.alphaPipelineEnabled ? 'on' : 'off'}</span>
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
                {bots.map((b) => {
                  const diag = diagnostics[b.botId]
                  const draft = configDrafts[b.botId] ?? { symbols: (b.symbols ?? []).join(', '), maxOrderNotional: b.maxOrderNotional ?? 2000 }
                  return (
                  <Fragment key={b.botId}>
                    <tr data-testid={`fleet-row-${b.botId}`}>
                      <td className="tl-admin-cell-primary">
                        <Button variant="link" aria-expanded={expanded === b.botId}
                          onClick={() => toggleExpand(b)}>
                          {b.name}
                        </Button>
                        <div className="tl-admin-cell-sub">
                          {b.templateId}{b.symbols?.length ? ` · ${b.symbols.join(', ')}` : ''}
                        </div>
                      </td>
                      <td>
                        <StatePill state={b.state} />
                        {b.stateReason && <div className="tl-admin-cell-sub">{b.stateReason}</div>}
                        {b.blockDiagnostics && b.blockDiagnostics !== b.stateReason && (
                          <div className="tl-admin-cell-sub">{b.blockDiagnostics}</div>
                        )}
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
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <Button variant="secondary" size="sm" data-testid={`fleet-dryrun-${b.botId}`} disabled={actionLoading} onClick={() => handleDryRun(b.botId)}>
                            Dry run
                          </Button>
                          {isAdmin && b.profile && (
                            <Button variant="secondary" size="sm" data-testid={`fleet-broadcast-${b.botId}`} disabled={actionLoading} onClick={() => handleBroadcastingToggle(b)}>
                              {b.profile.broadcasting ? 'Pause broadcast' : 'Broadcast'}
                            </Button>
                          )}
                          {isAdmin && b.state !== 'stopped' && (
                            <Button variant="secondary" size="sm" disabled={actionLoading} onClick={() => confirmToggle(b)}>
                              {b.enabled ? 'Pause' : 'Resume'}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {expanded === b.botId && (
                      <tr>
                        <td colSpan={8}>
                          <div className="tl-admin-dialog-facts">
                            <div><span>Started</span><strong>{formatDateTime(b.startedAt)}</strong></div>
                            <div><span>Portfolio cash</span><strong>{formatMoney(b.portfolio?.cash)}</strong></div>
                            <div><span>Cadence / Cap</span><strong>{b.cadence ?? 'daily'} · {b.maxOrderNotional ? formatMoney(b.maxOrderNotional) : '—'}</strong></div>
                            <div><span>Broadcasting</span><strong>{b.profile ? `@${b.profile.handle} · ${b.profile.broadcasting ? 'On' : 'Paused'}` : 'No linked profile'}</strong></div>
                            <div><span>Open positions</span><strong>{Object.entries(b.openPositions ?? {}).map(([t, p]) => `${t} ×${p.quantity}`).join(', ') || 'None'}</strong></div>
                            <div><span>Last error</span><strong>{b.lastError ? `${b.lastError.detail} (${formatDateTime(b.lastError.createdAt)})` : 'None'}</strong></div>
                          </div>

                          {diag && (
                            <div className="tl-admin-dialog-facts" data-testid={`fleet-diagnostic-panel-${b.botId}`} style={{ marginTop: 8 }}>
                              <div><span>Dry run readiness</span><strong>{diag.readiness} (Non-mutating · 0 orders created)</strong></div>
                              <div><span>Diagnostic summary</span><strong>{diag.summary}</strong></div>
                            </div>
                          )}

                          {isAdmin && (
                            <form onSubmit={(e) => handleConfigSubmit(e, b.botId)} data-testid={`fleet-config-form-${b.botId}`} style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 10, marginBottom: 10 }}>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                                <span>Curated symbols</span>
                                <input
                                  aria-label={`Symbols for ${b.botId}`}
                                  value={draft.symbols}
                                  onChange={(e) => setConfigDrafts((prev) => ({ ...prev, [b.botId]: { ...draft, symbols: e.target.value } }))}
                                />
                              </label>
                              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                                <span>Max notional ($)</span>
                                <input
                                  type="number"
                                  aria-label={`Max notional for ${b.botId}`}
                                  value={draft.maxOrderNotional}
                                  onChange={(e) => setConfigDrafts((prev) => ({ ...prev, [b.botId]: { ...draft, maxOrderNotional: e.target.value } }))}
                                />
                              </label>
                              <Button type="submit" size="sm" variant="secondary" disabled={actionLoading}>Save config</Button>
                            </form>
                          )}

                          {b.recentEvaluations?.length ? (
                            <table className="tl-admin-table" style={{ marginBottom: 10 }}>
                              <thead><tr><th>Session</th><th>Kind</th><th>Outcome</th><th>Summary</th></tr></thead>
                              <tbody>
                                {b.recentEvaluations.map((ev) => (
                                  <tr key={ev.id}>
                                    <td>{ev.session}</td>
                                    <td>{ev.evaluationKind}</td>
                                    <td>{ev.outcome}{ev.reasonCode ? ` (${ev.reasonCode})` : ''}</td>
                                    <td>{ev.humanSummary}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          ) : null}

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
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="tl-admin-section" data-testid="admin-fleet-experiments" aria-labelledby="fleet-exp-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h3 className="tl-admin-section-title" id="fleet-exp-heading">Isolated historical experiment comparisons</h3>
              <ScopeBadge scope="internal" label="Hypothetical daily_session_v1 replay" />
            </div>
            <p className="tl-admin-section-desc">
              Hypothetical isolated replay comparison across all 15 programs. Never mutates operational portfolios.
            </p>
          </div>
          <Button variant="secondary" size="sm" disabled={experimentLoading} onClick={handleRunComparison}>
            {experimentLoading ? 'Running replay…' : 'Run 30 vs 60-session comparison'}
          </Button>
        </div>

        {experiments?.comparisons?.length ? (
          <div className="tl-admin-table-card">
            <div className="tl-admin-table-scroll">
              <table className="tl-admin-table">
                <thead>
                  <tr>
                    <th>Program</th>
                    <th className="tl-num">30s Fills</th>
                    <th className="tl-num">30s Fills/Sess</th>
                    <th className="tl-num">60s Fills</th>
                    <th className="tl-num">60s Fills/Sess</th>
                    <th>Top block / skip</th>
                    <th>Integrity</th>
                  </tr>
                </thead>
                <tbody>
                  {experiments.comparisons.map((row) => (
                    <tr key={row.programId}>
                      <td className="tl-admin-cell-primary">{row.name}</td>
                      <td className="tl-num">{row.current.fills}</td>
                      <td className="tl-num">{row.current.fillsPerSession}</td>
                      <td className="tl-num">{row.baseline ? row.baseline.fills : '—'}</td>
                      <td className="tl-num">{row.baseline ? row.baseline.fillsPerSession : '—'}</td>
                      <td>{row.current.topRejectionReason ?? '—'}</td>
                      <td>{row.current.accountingPass ? 'Pass' : 'Fail'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  )
}
