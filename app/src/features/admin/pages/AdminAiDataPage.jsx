import MarketDataHealthPanel from './MarketDataHealthPanel'
import { useCallback, useEffect, useState } from 'react'
import {
  fetchAdminAiCycleDetail,
  fetchAdminAiCycles,
  fetchAdminAiDecisions,
  fetchAdminMarketDataDiagnostics,
  fetchAdminResearchDiagnostics,
  revalidateAdminMarketFeed,
  runAdminAiResearch,
  runAdminEvidenceSync,
  runAdminMarketOpen,
} from '../../../api/adminClient'
import { Button, Disclosure, Input, Notice, Select, Sheet } from '../../../components/ui'
import { useAdminShell } from '../AdminLayout'
import { AdminPagination, AdminPill, formatDateTime } from '../adminShared'

export default function AdminAiDataPage() {
  const {
    isAdmin,
    actionLoading,
    setActionLoading,
    showFeedback,
    openConfirmDialog,
    closeConfirmDialog,
    refreshShell,
    setFeedSummary,
  } = useAdminShell()

  const [marketData, setMarketData] = useState(null)
  const [revalidating, setRevalidating] = useState(false)

  const [researchDiag, setResearchDiag] = useState(null)
  const [researchLoading, setResearchLoading] = useState(false)

  const [cycles, setCycles] = useState([])
  const [cyclesTotal, setCyclesTotal] = useState(0)
  const [cyclesMetrics, setCyclesMetrics] = useState(null)
  const [cyclesPage, setCyclesPage] = useState(0)
  const [selectedCycle, setSelectedCycle] = useState(null)
  const [cycleDetailLoading, setCycleDetailLoading] = useState(false)

  const [decisions, setDecisions] = useState([])
  const [decisionsTotal, setDecisionsTotal] = useState(0)
  const [symbolFilter, setSymbolFilter] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [decisionsPage, setDecisionsPage] = useState(0)

  const [loading, setLoading] = useState(true)

  const loadFeeds = useCallback(async () => {
    try {
      const res = await fetchAdminMarketDataDiagnostics()
      const data = res?.data ?? res
      setMarketData(data)
      if (data) setFeedSummary(data)
    } catch (err) {
      showFeedback('error', `Failed to load market feed diagnostics: ${err.serverMessage || err.message}`)
    }
  }, [setFeedSummary, showFeedback])

  const loadSignalGate = useCallback(async () => {
    setResearchLoading(true)
    try {
      const res = await fetchAdminResearchDiagnostics()
      setResearchDiag(res?.data ?? res)
    } catch (err) {
      showFeedback('error', `Failed to load signal diagnostics: ${err.serverMessage || err.message}`)
    } finally {
      setResearchLoading(false)
    }
  }, [showFeedback])

  const loadCycles = useCallback(
    async (page = 0) => {
      try {
        const data = await fetchAdminAiCycles({ limit: 20, offset: page * 20 })
        setCycles(data?.cycles || [])
        setCyclesTotal(data?.total || 0)
        setCyclesMetrics(data?.metrics || null)
        setCyclesPage(page)
      } catch (err) {
        showFeedback('error', `Could not load research runs: ${err.serverMessage || err.message}`)
      }
    },
    [showFeedback]
  )

  const loadDecisions = useCallback(
    async (sym = '', act = '', page = 0) => {
      try {
        const data = await fetchAdminAiDecisions({
          symbol: sym || null,
          action: act || null,
          limit: 20,
          offset: page * 20,
        })
        setDecisions(data?.decisions || [])
        setDecisionsTotal(data?.total || 0)
        setDecisionsPage(page)
      } catch (err) {
        showFeedback('error', `Could not load decisions: ${err.serverMessage || err.message}`)
      }
    },
    [showFeedback]
  )

  const refreshAll = useCallback(async () => {
    setLoading(true)
    await Promise.all([
      loadFeeds(),
      loadSignalGate(),
      loadCycles(cyclesPage),
      loadDecisions(symbolFilter, actionFilter, decisionsPage),
    ])
    setLoading(false)
  }, [loadFeeds, loadSignalGate, loadCycles, loadDecisions, cyclesPage, symbolFilter, actionFilter, decisionsPage])

  useEffect(() => {
    refreshAll()
  }, [refreshAll])

  const handleRevalidateFeeds = async () => {
    setRevalidating(true)
    try {
      const res = await revalidateAdminMarketFeed({ session: marketData?.session })
      const data = res?.data ?? res
      setMarketData(data)
      setFeedSummary(data)
      showFeedback(
        'success',
        `Prices checked for ${data?.session || 'the latest trading day'}: ${data?.summary?.healthy ?? 0} of ${data?.summary?.total ?? 10} symbols are usable.`
      )
    } catch (err) {
      showFeedback('error', `Could not check prices: ${err.serverMessage || err.message}`)
    } finally {
      setRevalidating(false)
    }
  }

  const handleRunMarketOpen = () => {
    openConfirmDialog({
      title: 'Fill queued orders',
      message:
        'Fills paper orders that were waiting for the open, using that morning’s prices. Skips weekends and holidays. Customer orders are not changed.',
      scope: 'internal',
      scopeLabel: 'TradeLoom paper account',
      consequence: 'Queued paper orders can fill. Customer orders are not changed.',
      confirmLabel: 'Fill queued orders',
      confirmVariant: 'primary',
      onConfirm: async () => {
        setActionLoading(true)
        try {
          const res = await runAdminMarketOpen()
          const data = res?.data ?? res
          if (data?.skipped) {
            showFeedback('success', `Skipped. ${data.reason || 'The market is closed.'}`)
          } else {
            showFeedback('success', `${data?.filledCount ?? 0} queued orders filled.`)
          }
          await Promise.all([refreshAll(), refreshShell()])
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Could not fill queued orders: ${err.serverMessage || err.message}`)
        } finally {
          setActionLoading(false)
        }
      },
    })
  }

  const handleRunAiResearch = () => {
    openConfirmDialog({
      title: 'Run today’s research',
      message:
        'Runs the momentum bot’s 6:30 p.m. ET research if it missed. It reads 10 symbols, can spend on the model, and may queue paper orders for the next open. Customer bots are not changed.',
      scope: 'internal',
      scopeLabel: 'TradeLoom paper account',
      consequence: 'Can spend on the model and queue paper orders.',
      confirmLabel: 'Run today’s research',
      confirmVariant: 'primary',
      onConfirm: async () => {
        setActionLoading(true)
        try {
          await runAdminAiResearch()
          showFeedback('success', 'Today’s research finished.')
          await Promise.all([refreshAll(), refreshShell()])
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Research did not finish: ${err.serverMessage || err.message}`)
        } finally {
          setActionLoading(false)
        }
      },
    })
  }

  const handleSyncEvidence = () => {
    openConfirmDialog({
      title: 'Update public pages',
      message:
        'Refreshes the 5-year, 1-year, holdout, and forward results shown on the public strategy pages. Customer accounts are not changed.',
      scope: 'internal',
      scopeLabel: 'Public strategy pages',
      consequence: 'Public strategy pages show the refreshed results.',
      confirmLabel: 'Update public pages',
      confirmVariant: 'primary',
      onConfirm: async () => {
        setActionLoading(true)
        try {
          await runAdminEvidenceSync()
          showFeedback('success', 'Public pages updated.')
          await Promise.all([refreshAll(), refreshShell()])
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Could not update public pages: ${err.serverMessage || err.message}`)
        } finally {
          setActionLoading(false)
        }
      },
    })
  }

  const handleInspectCycle = async (cycleId) => {
    setCycleDetailLoading(true)
    try {
      const data = await fetchAdminAiCycleDetail(cycleId)
      setSelectedCycle(data)
    } catch (err) {
      showFeedback('error', `Could not open this run: ${err.serverMessage || err.message}`)
    } finally {
      setCycleDetailLoading(false)
    }
  }

  const verdictEligible = researchDiag?.summary?.tradingEligibilityVerdict === 'ELIGIBLE'

  return (
    <>
      <MarketDataHealthPanel />
      <header className="tl-admin-page-head">
        <div>
          <h1>Paper bot</h1>
          <p className="tl-admin-page-sub">TradeLoom&apos;s own paper account. Customer bots are not changed here.</p>
        </div>
        <div className="tl-admin-head-actions">
          <Button variant="secondary" onClick={refreshAll} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </header>

      {/* 3. Internal AI Research Cycles & Contextual Controls */}
      <section className="tl-admin-section" id="pipeline" aria-labelledby="cycles-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="cycles-heading">
                Research runs
              </h2>
            </div>
            <p className="tl-admin-section-desc">
              Each run reads prices, writes a decision, and can queue the next paper order.
            </p>
          </div>
        </div>

        {isAdmin && (
          <div className="tl-admin-cards-2">
            <div className="tl-admin-action-card">
              <div>
                <h3>Run today&apos;s research</h3>
                <p>
                  Use this if the momentum bot’s 6:30 p.m. ET run did not finish. It reads 10 symbols, can spend on the model, and may queue paper orders for the next open.
                </p>
                <div className="tl-admin-kv-inline">
                  <span>Runs: <strong>{cyclesTotal}</strong></span>
                  <span>
                    Model spend: <strong>${Number(cyclesMetrics?.totalCostUsd || 0).toFixed(4)}</strong> (
                    {Number(cyclesMetrics?.totalTokens || 0).toLocaleString()} tokens)
                  </span>
                </div>
              </div>
              <div>
                <Button variant="primary" size="sm" onClick={handleRunAiResearch} disabled={actionLoading}>
                  Run today’s research
                </Button>
              </div>
            </div>

            <div className="tl-admin-action-card">
              <div>
                <h3>Missed jobs</h3>
                <p>
                  Fill queued orders runs the momentum bot’s 9:50 a.m. ET fill. The scheduled 9:50 a.m. pass also fills the flagship and personal bots. Update public pages refreshes the numbers on the public strategy pages.
                </p>
              </div>
              <div className="tl-admin-row-actions">
                <Button variant="secondary" size="sm" onClick={handleRunMarketOpen} disabled={actionLoading}>
                  Fill queued orders
                </Button>
                <Button variant="secondary" size="sm" onClick={handleSyncEvidence} disabled={actionLoading}>
                  Update public pages
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="tl-admin-table-card">
          <div className="tl-admin-toolbar">
            <strong style={{ fontSize: '13.5px' }}>Past runs</strong>
            <Button variant="secondary" size="sm" onClick={() => loadCycles(cyclesPage)}>
              Refresh runs
            </Button>
          </div>
          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>Trading day</th>
                  <th>Orders fill on</th>
                  <th>Kind</th>
                  <th>Summary</th>
                  <th>Decisions</th>
                  <th>Cost</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {cycles.length > 0 ? (
                  cycles.map((c) => (
                    <tr key={c.id}>
                      <td className="tl-num tl-nowrap">
                        <span className="tl-admin-cell-primary">{c.session || '—'}</span>
                        <span className="tl-admin-cell-sub">
                          {c.createdAt ? new Date(c.createdAt).toLocaleTimeString() : ''}
                        </span>
                      </td>
                      <td className="tl-num tl-nowrap">{c.intendedSession || 'Next open'}</td>
                      <td>
                        <AdminPill tone={c.isReplay ? 'warn' : 'pos'}>
                          {c.isReplay ? 'Replay' : 'Live'}
                        </AdminPill>
                      </td>
                      <td style={{ maxWidth: '280px' }}>{c.marketSummary || '—'}</td>
                      <td>
                        <div className="tl-admin-row-actions">
                          <AdminPill tone="pos">{c.decisionCounts?.buy ?? 0} BUY</AdminPill>
                          <AdminPill tone="neutral">{c.decisionCounts?.hold ?? 0} HOLD</AdminPill>
                          <AdminPill tone="neg">{c.decisionCounts?.sell ?? 0} SELL</AdminPill>
                        </div>
                      </td>
                      <td className="tl-num">
                        <div>{c.model}</div>
                        <span className="tl-admin-cell-sub">
                          ${Number(c.estimatedCostUsd || 0).toFixed(4)} · {c.usage?.total_tokens || 0} tokens
                        </span>
                      </td>
                      <td>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleInspectCycle(c.id)}
                          disabled={cycleDetailLoading}
                        >
                          Open
                        </Button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7} className="tl-admin-empty">
                      No research runs yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <AdminPagination
            page={cyclesPage}
            pageSize={20}
            total={cyclesTotal}
            itemLabel="runs"
            onPageChange={(nextPage) => loadCycles(nextPage)}
          />
        </div>

        {/* Symbol-Level Decision Search */}
        <div className="tl-admin-table-card">
          <div className="tl-admin-toolbar">
            <div className="tl-admin-toolbar-filters">
              <Input
                placeholder="Filter decisions by symbol (e.g. AAPL)…"
                aria-label="Filter decisions by symbol"
                value={symbolFilter}
                onChange={(e) => setSymbolFilter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadDecisions(symbolFilter, actionFilter, 0)
                }}
              />
              <Select
                aria-label="Filter decisions by action"
                value={actionFilter}
                onChange={(e) => {
                  setActionFilter(e.target.value)
                  loadDecisions(symbolFilter, e.target.value, 0)
                }}
              >
                <option value="">All actions</option>
                <option value="BUY">BUY</option>
                <option value="HOLD">HOLD</option>
                <option value="SELL">SELL</option>
              </Select>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => loadDecisions(symbolFilter, actionFilter, 0)}
              >
                Search
              </Button>
            </div>
          </div>
          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>Trading day</th>
                  <th>Symbol</th>
                  <th>Action</th>
                  <th>Confidence</th>
                  <th>Exit plan</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {decisions.length > 0 ? (
                  decisions.map((d, idx) => (
                    <tr key={`${d.cycleId}-${d.symbol}-${idx}`}>
                      <td className="tl-num tl-nowrap">{d.session}</td>
                      <td className="tl-admin-cell-primary">{d.symbol}</td>
                      <td>
                        <AdminPill tone={d.action === 'BUY' ? 'pos' : d.action === 'SELL' ? 'neg' : 'neutral'}>
                          {d.action}
                        </AdminPill>
                      </td>
                      <td className="tl-num">{Math.round((d.confidence || 0) * 100)}%</td>
                      <td className="tl-num tl-nowrap">
                        {d.exitRule?.stopLossPct
                          ? `Stop −${d.exitRule.stopLossPct}% · Target +${d.exitRule.takeProfitPct}% · ${d.exitRule.timeStopDays} days`
                          : '—'}
                      </td>
                      <td>{d.thesis}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="tl-admin-empty">
                      No decisions match.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <AdminPagination
            page={decisionsPage}
            pageSize={20}
            total={decisionsTotal}
            itemLabel="decisions"
            onPageChange={(nextPage) => loadDecisions(symbolFilter, actionFilter, nextPage)}
          />
        </div>
      </section>

      {/* 1. 10-Symbol Market Data Feeds */}
      <section className="tl-admin-section" id="market-feeds" aria-labelledby="feeds-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="feeds-heading">
                Prices
              </h2>
              {marketData?.status && (
                <AdminPill tone={marketData.status === 'healthy' ? 'pos' : 'warn'}>
                  {marketData.status === 'healthy'
                    ? `${marketData.summary?.healthy ?? 10} of ${marketData.summary?.total ?? 10} usable`
                    : `${marketData.summary?.healthy ?? 0} of ${marketData.summary?.total ?? 10} usable`}
                </AdminPill>
              )}
            </div>
            <p className="tl-admin-section-desc">
              Trading day <strong>{marketData?.session || 'latest'}</strong>. These are the prices the paper bot uses.
            </p>
          </div>
          {isAdmin && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleRevalidateFeeds}
              disabled={revalidating || actionLoading}
            >
              {revalidating ? 'Checking…' : 'Check prices'}
            </Button>
          )}
        </div>

        <div className="tl-admin-table-card">
          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Status</th>
                  <th>Trading day</th>
                  <th>Open / Close</th>
                  <th>Low – High</th>
                  <th>Volume</th>
                  <th>Days on file</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {marketData?.symbols?.length > 0 ? (
                  marketData.symbols.map((s) => {
                    const tone = s.status === 'healthy' ? 'pos' : s.status === 'stale' ? 'warn' : 'neg'
                    return (
                      <tr key={s.symbol}>
                        <td className="tl-admin-cell-primary">{s.symbol}</td>
                        <td>
                          <AdminPill tone={tone}>
                            {s.status === 'healthy' ? 'Usable' : s.status === 'stale' ? 'Old' : 'Missing'}
                          </AdminPill>
                        </td>
                        <td className="tl-num">{s.session || '—'}</td>
                        <td className="tl-num">
                          <div>Close: {s.close != null ? `$${s.close.toFixed(2)}` : '—'}</div>
                          <span className="tl-admin-cell-sub">
                            Open: {s.open != null ? `$${s.open.toFixed(2)}` : '—'}
                          </span>
                        </td>
                        <td className="tl-num">
                          {s.low != null && s.high != null
                            ? `$${s.low.toFixed(2)} – $${s.high.toFixed(2)}`
                            : '—'}
                        </td>
                        <td className="tl-num">
                          {s.volume != null ? Number(s.volume).toLocaleString() : '—'}
                        </td>
                        <td className="tl-num">{s.barsCount ?? '—'}</td>
                        <td>{s.reason || 'Verified'}</td>
                      </tr>
                    )
                  })
                ) : (
                  <tr>
                    <td colSpan={8} className="tl-admin-empty">
                      {loading ? 'Loading prices…' : 'No prices loaded.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
      {/* 2. Strategy Signal Safety Gate */}
      <section className="tl-admin-section" id="signals" aria-labelledby="signals-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="signals-heading">
                Research check
              </h2>
              <AdminPill
                tone={
                  researchDiag?.status === 'healthy'
                    ? 'pos'
                    : researchDiag?.status === 'degraded'
                    ? 'warn'
                    : 'neutral'
                }
              >
                {researchDiag?.status === 'healthy'
                  ? 'Usable'
                  : researchDiag?.status === 'degraded'
                  ? 'Needs review'
                  : 'Not running'}
              </AdminPill>
            </div>
            <p className="tl-admin-section-desc">
              Whether today&apos;s published research is allowed to place paper orders.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={loadSignalGate} disabled={researchLoading}>
            {researchLoading ? 'Checking…' : 'Check research'}
          </Button>
        </div>

        <Notice tone={verdictEligible ? 'info' : 'warn'} className={verdictEligible ? 'tl-notice--success' : ''}>
          <div>
            <strong>
              {verdictEligible
                ? 'Paper orders are allowed.'
                : 'Paper orders are blocked. This research did not beat buy-and-hold.'}
            </strong>
            <p style={{ margin: '4px 0 0' }}>
              {researchDiag?.summary?.explanation ||
                'The paper bot only trades research that beat buy-and-hold on data it had not seen.'}
            </p>
          </div>
        </Notice>

        <div className="tl-admin-kpi-grid">
          <div className="tl-admin-kpi">
            <span className="tl-admin-kpi-label">Model</span>
            <div className="tl-admin-kpi-value" style={{ fontSize: '18px' }}>
              {researchDiag?.publication?.model || 'trend_momentum_v1'}
            </div>
            <div className="tl-admin-kpi-meta">
              <span>Trading day {researchDiag?.publication?.marketDate || '—'}</span>
            </div>
          </div>
          <div className="tl-admin-kpi">
            <span className="tl-admin-kpi-label">Symbols that can trade</span>
            <div className="tl-admin-kpi-value">
              {researchDiag?.summary?.tradingEligibleCount ?? 0} / {researchDiag?.summary?.symbolsEvaluated ?? 10}
            </div>
            <div className="tl-admin-kpi-meta">
              <span>{researchDiag?.summary?.signalsCount ?? 0} symbols with a view</span>
            </div>
          </div>
          <div className="tl-admin-kpi">
            <span className="tl-admin-kpi-label">Beat buy-and-hold?</span>
            <div className="tl-admin-kpi-value" style={{ fontSize: '18px' }}>
              {researchDiag?.quality?.edgeOverBaseline ? 'Yes' : 'No'}
            </div>
            <div className="tl-admin-kpi-meta">
              <span>
                Unseen data: {researchDiag?.quality?.genuineOutOfSample ? 'Checked' : 'Not checked'}
              </span>
            </div>
          </div>
          <div className="tl-admin-kpi">
            <span className="tl-admin-kpi-label">Checks passed</span>
            <div className="tl-admin-kpi-value" style={{ fontSize: '18px' }}>
              {researchDiag?.gates?.length
                ? `${researchDiag.gates.filter((g) => g.status === 'pass').length} of ${researchDiag.gates.length}`
                : '—'}
            </div>
            <div className="tl-admin-kpi-meta">
              <span>Signing key {researchDiag?.publication?.publisherKeyId || '—'}</span>
            </div>
          </div>
        </div>

        {researchDiag?.gates?.length > 0 && (
          <Disclosure label="Show the checks">
            <div className="tl-admin-gate-list" style={{ marginBottom: '10px' }}>
              {researchDiag.gates.map((g) => (
                <AdminPill key={g.gate} tone={g.status === 'pass' ? 'pos' : 'neg'}>
                  {g.status === 'pass' ? '✓' : '✗'} {g.gate}
                </AdminPill>
              ))}
            </div>
            <div className="tl-small tl-muted">
              Record <code className="tl-admin-code">{researchDiag?.publication?.id || 'None'}</code> · Job{' '}
              <code className="tl-admin-code">{researchDiag?.publication?.workerId || 'scheduled'}</code>
            </div>
          </Disclosure>
        )}

        <div className="tl-admin-table-card">
          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Signal</th>
                  <th>Direction</th>
                  <th>Score</th>
                  <th>Beat holding</th>
                  <th>Can trade</th>
                </tr>
              </thead>
              <tbody>
                {researchDiag?.symbols?.length > 0 ? (
                  researchDiag.symbols.map((s) => (
                    <tr key={s.symbol}>
                      <td className="tl-admin-cell-primary">{s.symbol}</td>
                      <td>{s.status === 'signal' ? 'Published' : 'No signal'}</td>
                      <td>
                        {s.direction ? (
                          <AdminPill tone={s.direction === 'BUY' ? 'pos' : s.direction === 'SELL' ? 'neg' : 'neutral'}>
                            {s.direction}
                          </AdminPill>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="tl-num">{s.score != null ? Number(s.score).toFixed(4) : '—'}</td>
                      <td>{s.edgeOverBaseline ? 'Yes' : 'No'}</td>
                      <td>
                        <AdminPill tone={s.eligibleForTrading ? 'pos' : 'warn'}>
                          {s.eligibleForTrading ? 'Yes' : 'No'}
                        </AdminPill>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="tl-admin-empty">
                      {researchLoading ? 'Loading…' : 'No research for these symbols.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Pattern 3: AI Cycle Detail Drawer */}
      {selectedCycle && (
        <Sheet
          title={`Run ${selectedCycle.session || ''}`}
          className="sheet--admin-drawer"
          onClose={() => setSelectedCycle(null)}
        >
          <div className="tl-admin-drawer-meta">
            <span>Model: <strong>{selectedCycle.model}</strong></span>
            <span>Provider: <strong>{selectedCycle.provider}</strong></span>
            <span>Kind: <strong>{selectedCycle.isReplay ? 'Replay' : 'Live'}</strong></span>
          </div>

          <Notice tone="info">
            <div>
              <strong>Summary</strong>
              <p style={{ margin: '4px 0 0' }}>
                {selectedCycle.marketSummary || 'No summary for this run.'}
              </p>
            </div>
          </Notice>

          <div className="tl-admin-drawer-section">
            <h3>Symbols ({selectedCycle.symbolEvaluations?.length || 0})</h3>
            <div style={{ display: 'grid', gap: '10px' }}>
              {selectedCycle.symbolEvaluations?.map((ev) => (
                <div key={ev.symbol} className="tl-card-shell tl-card-shell--compact">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '8px',
                      marginBottom: '6px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <strong style={{ fontSize: '15px' }}>{ev.symbol}</strong>
                      <AdminPill tone={ev.action === 'BUY' ? 'pos' : ev.action === 'SELL' ? 'neg' : 'neutral'}>
                        {ev.action}
                      </AdminPill>
                      <span className="tl-small tl-muted tl-num">
                        Confidence: {Math.round((ev.confidence || 0) * 100)}%
                      </span>
                    </div>
                    {ev.exitRule?.stopLossPct && (
                      <span className="tl-small tl-muted tl-num">
                        SL -{ev.exitRule.stopLossPct}% · TP +{ev.exitRule.takeProfitPct}% · {ev.exitRule.timeStopDays}d
                      </span>
                    )}
                  </div>
                  <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.5 }}>{ev.thesis}</p>
                </div>
              ))}
            </div>
          </div>
        </Sheet>
      )}
    </>
  )
}
