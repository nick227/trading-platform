import { useCallback, useEffect, useState } from 'react'
import {
  cancelAdminExecution,
  fetchAdminBotDetail,
  fetchAdminBots,
  fetchAdminBrokerFleetStatus,
  fetchAdminExecutions,
  toggleAdminBot,
  triggerAdminBrokerReconcileAll,
} from '../../../api/adminClient'
import { Button, Disclosure, Input, Notice, Select, Sheet } from '../../../components/ui'
import { useAdminShell } from '../AdminLayout'
import {
  AdminPagination,
  AdminPill,
  formatDateTime,
  formatMoney,
  isPlatformAccount,
} from '../adminShared'

export default function AdminTradingPage() {
  const {
    isAdmin,
    actionLoading,
    setActionLoading,
    showFeedback,
    openConfirmDialog,
    closeConfirmDialog,
    refreshShell,
    setBrokerSummary,
  } = useAdminShell()

  // Broker Sync state
  const [brokerFleet, setBrokerFleet] = useState(null)
  const [reconciling, setReconciling] = useState(false)

  // Orders & Fills state
  const [executions, setExecutions] = useState([])
  const [executionsTotal, setExecutionsTotal] = useState(0)
  const [executionStatus, setExecutionStatus] = useState('')
  const [executionTicker, setExecutionTicker] = useState('')
  const [ordersPage, setOrdersPage] = useState(0)

  // Bots state
  const [bots, setBots] = useState([])
  const [botsTotal, setBotsTotal] = useState(0)
  const [botSearch, setBotSearch] = useState('')
  const [botStatus, setBotStatus] = useState('')
  const [botType, setBotType] = useState('')
  const [botsPage, setBotsPage] = useState(0)
  const [selectedBot, setSelectedBot] = useState(null)
  const [botDetailLoading, setBotDetailLoading] = useState(false)

  const [loading, setLoading] = useState(true)

  const loadBroker = useCallback(async () => {
    try {
      const res = await fetchAdminBrokerFleetStatus()
      const data = res?.data ?? res
      if (data) {
        setBrokerFleet(data)
        setBrokerSummary(data)
      }
    } catch {
      // optional
    }
  }, [setBrokerSummary])

  const loadExecutions = useCallback(
    async (status = '', ticker = '', page = 0) => {
      try {
        const data = await fetchAdminExecutions({
          limit: 20,
          offset: page * 20,
          status: status || null,
          ticker: ticker || null,
        })
        setExecutions(data?.executions || [])
        setExecutionsTotal(data?.total || 0)
        setOrdersPage(page)
      } catch (err) {
        showFeedback('error', `Failed to load orders: ${err.serverMessage || err.message}`)
      }
    },
    [showFeedback]
  )

  const loadBots = useCallback(
    async (search = '', status = '', type = '', page = 0) => {
      try {
        const data = await fetchAdminBots({
          limit: 20,
          offset: page * 20,
          search,
          status: status || null,
          botType: type || null,
        })
        setBots(data?.bots || [])
        setBotsTotal(data?.total || 0)
        setBotsPage(page)
      } catch (err) {
        showFeedback('error', `Failed to load trading bots: ${err.serverMessage || err.message}`)
      }
    },
    [showFeedback]
  )

  const refreshTrading = useCallback(async () => {
    setLoading(true)
    await Promise.all([
      loadBroker(),
      loadExecutions(executionStatus, executionTicker, ordersPage),
      loadBots(botSearch, botStatus, botType, botsPage),
    ])
    setLoading(false)
  }, [
    loadBroker,
    loadExecutions,
    loadBots,
    executionStatus,
    executionTicker,
    ordersPage,
    botSearch,
    botStatus,
    botType,
    botsPage,
  ])

  useEffect(() => {
    refreshTrading()
  }, [refreshTrading])

  const handleReconcileFleet = () => {
    openConfirmDialog({
      title: 'Check broker accounts',
      message: brokerFleet?.simulatedMode
        ? 'Brokerage is simulated right now. This refreshes the saved check and does not call Alpaca.'
        : 'Compare recorded share counts with the connected Alpaca accounts.',
      scope: 'customer',
      scopeLabel: 'Customer brokerage accounts',
      consequence: 'Updates the saved position check.',
      confirmLabel: 'Check accounts',
      confirmVariant: 'primary',
      onConfirm: async () => {
        setReconciling(true)
        setActionLoading(true)
        try {
          const res = await triggerAdminBrokerReconcileAll()
          const data = res?.data ?? res
          showFeedback(
            'success',
            `Checked ${data?.succeeded ?? 0} accounts. ${data?.failed ?? 0} could not be checked.`
          )
          await Promise.all([loadBroker(), refreshShell()])
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Fleet reconciliation failed: ${err.serverMessage || err.message}`)
        } finally {
          setReconciling(false)
          setActionLoading(false)
        }
      },
    })
  }

  const handleCancelOrder = (ex) => {
    const internal = isPlatformAccount(ex.userId, ex.user?.email)
    openConfirmDialog(
      {
        title: `Cancel ${ex.ticker}`,
        message:
          'Marks this unfilled order cancelled here. If it was already sent to a live broker, cancel it there too.',
        scope: internal ? 'internal' : 'customer',
        scopeLabel: internal ? 'TradeLoom paper account' : (ex.user?.email || 'This customer'),
        consequence: 'The order is marked cancelled.',
        showInput: true,
        inputLabel: 'Cancellation reason',
        inputPlaceholder: 'Reason for administrative cancellation…',
        confirmLabel: 'Confirm Order Cancellation',
        confirmVariant: 'danger',
        onConfirm: async (reason) => {
          setActionLoading(true)
          try {
            await cancelAdminExecution(ex.id, reason || 'Admin cancelled order')
            showFeedback('success', `Order ${ex.id} (${ex.ticker}) marked cancelled.`)
            await Promise.all([
              loadExecutions(executionStatus, executionTicker, ordersPage),
              refreshShell(),
            ])
            closeConfirmDialog()
          } catch (err) {
            showFeedback('error', `Failed to cancel order: ${err.serverMessage || err.message}`)
          } finally {
            setActionLoading(false)
          }
        },
      },
      'Admin manual cancellation from Trading workspace'
    )
  }

  const handleToggleBot = (bot) => {
    const internal = isPlatformAccount(bot.userId, bot.user?.email)
    openConfirmDialog({
      title: bot.enabled ? `Pause Bot: ${bot.name}` : `Resume Bot: ${bot.name}`,
      message: bot.enabled
        ? `Pause '${bot.name}'? Automated signal evaluations and new order submissions for this bot will stop until resumed.`
        : `Resume automated trading evaluations for '${bot.name}'?`,
      scope: internal ? 'internal' : 'customer',
      scopeLabel: internal ? `Paper account · ${bot.name}` : (bot.user?.email || bot.name),
      consequence: bot.enabled
        ? 'Sets bot to Paused; does not cancel orders already in flight.'
        : 'Re-enables scheduled evaluations for this bot.',
      confirmLabel: bot.enabled ? 'Pause Bot' : 'Resume Bot',
      confirmVariant: bot.enabled ? 'danger' : 'primary',
      onConfirm: async () => {
        setActionLoading(true)
        try {
          await toggleAdminBot(bot.id)
          showFeedback('success', `Bot '${bot.name}' ${bot.enabled ? 'paused' : 'resumed'}.`)
          await Promise.all([
            loadBots(botSearch, botStatus, botType, botsPage),
            refreshShell(),
          ])
          if (selectedBot?.bot?.id === bot.id) {
            const detailRes = await fetchAdminBotDetail(bot.id)
            setSelectedBot(detailRes?.data || detailRes)
          }
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Failed to update bot state: ${err.serverMessage || err.message}`)
        } finally {
          setActionLoading(false)
        }
      },
    })
  }

  const handleInspectBot = async (botId) => {
    setBotDetailLoading(true)
    try {
      const res = await fetchAdminBotDetail(botId)
      setSelectedBot(res?.data || res)
    } catch (err) {
      showFeedback('error', `Failed to load bot details: ${err.serverMessage || err.message}`)
    } finally {
      setBotDetailLoading(false)
    }
  }

  const driftedCount = Number(brokerFleet?.fleet?.driftedAccountsCount || 0)

  return (
    <>
      <header className="tl-admin-page-head">
        <div>
          <h1>Orders</h1>
          <p className="tl-admin-page-sub">Every order, including the paper bot. Open a customer to see only theirs.</p>
        </div>
        <div className="tl-admin-head-actions">
          <Button variant="secondary" onClick={refreshTrading} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </header>

      <section className="tl-admin-section" id="orders" aria-labelledby="orders-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="orders-heading">
                All orders
              </h2>
            </div>
            <p className="tl-admin-section-desc">
              Target is the price when the decision was made. Executed is the fill.
            </p>
          </div>
        </div>

        <div className="tl-admin-table-card">
          <div className="tl-admin-toolbar">
            <div className="tl-admin-toolbar-filters">
              <Input
                placeholder="Filter by symbol (e.g. AAPL)…"
                aria-label="Filter orders by symbol"
                value={executionTicker}
                onChange={(e) => setExecutionTicker(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadExecutions(executionStatus, executionTicker, 0)
                }}
              />
              <Select
                aria-label="Filter orders by status"
                value={executionStatus}
                onChange={(e) => {
                  setExecutionStatus(e.target.value)
                  loadExecutions(e.target.value, executionTicker, 0)
                }}
              >
                <option value="">All statuses</option>
                <option value="queued">Queued</option>
                <option value="pending_fill">Pending fill</option>
                <option value="filled">Filled</option>
                <option value="cancelled">Cancelled</option>
                <option value="failed">Failed</option>
                <option value="refused">Refused</option>
              </Select>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => loadExecutions(executionStatus, executionTicker, 0)}
              >
                Apply Filter
              </Button>
            </div>
          </div>

          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>Created</th>
                  <th>Order</th>
                  <th>Owner</th>
                  <th>Target Price vs. Executed Price</th>
                  <th>Status</th>
                  <th>Reason / Notes</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {executions.length > 0 ? (
                  executions.map((ex) => {
                    const cancellable = ['queued', 'pending_fill', 'processing'].includes(ex.status)
                    const internal = isPlatformAccount(ex.userId, ex.user?.email)
                    const statusTone =
                      ex.status === 'filled'
                        ? 'pos'
                        : ['cancelled', 'failed', 'refused'].includes(ex.status)
                        ? 'neg'
                        : 'warn'

                    return (
                      <tr key={ex.id}>
                        <td className="tl-num tl-nowrap">{formatDateTime(ex.createdAt)}</td>
                        <td>
                          <span className="tl-admin-cell-primary">
                            {ex.direction?.toUpperCase()} {ex.quantity} {ex.ticker}
                          </span>
                          <span className="tl-admin-cell-sub">{ex.id}</span>
                        </td>
                        <td>
                          <span className="tl-admin-cell-primary">
                            {ex.bot?.name || ex.botId || 'Manual order'}
                          </span>
                          <span className="tl-admin-cell-sub">
                            {ex.user?.email || ex.userId}
                            {internal ? ' · Paper account' : ''}
                          </span>
                        </td>
                        <td className="tl-num">
                          <div>Target: {ex.price ? formatMoney(ex.price) : 'Market'}</div>
                          <span className="tl-admin-cell-sub">
                            {ex.filledPrice != null
                              ? `Executed: ${formatMoney(ex.filledPrice)}`
                              : 'Executed: Pending'}
                          </span>
                        </td>
                        <td>
                          <AdminPill tone={statusTone}>{ex.status}</AdminPill>
                        </td>
                        <td>{ex.diagnostics || '—'}</td>
                        <td>
                          {cancellable && isAdmin && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => handleCancelOrder(ex)}
                              disabled={actionLoading}
                            >
                              Cancel
                            </Button>
                          )}
                        </td>
                      </tr>
                    )
                  })
                ) : (
                  <tr>
                    <td colSpan={7} className="tl-admin-empty">
                      No orders match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={ordersPage}
            pageSize={20}
            total={executionsTotal}
            itemLabel="orders"
            onPageChange={(nextPage) => loadExecutions(executionStatus, executionTicker, nextPage)}
          />
        </div>
      </section>

      <section className="tl-admin-section" id="broker-sync" aria-labelledby="broker-sync-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="broker-sync-heading">
                Brokerage accounts
              </h2>
            </div>
            <p className="tl-admin-section-desc">
              {driftedCount > 0
                ? `${driftedCount} ${driftedCount === 1 ? 'account does' : 'accounts do'} not match recorded shares.`
                : brokerFleet?.simulatedMode
                  ? 'Simulated. Recorded shares are not checked against Alpaca.'
                  : 'Recorded shares match connected accounts.'}
            </p>
          </div>
          {isAdmin && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleReconcileFleet}
              disabled={reconciling || actionLoading}
            >
              {reconciling ? 'Checking…' : 'Check accounts'}
            </Button>
          )}
        </div>

        {brokerFleet?.driftedAccounts?.length > 0 && (
          <div className="tl-admin-table-card">
            <div className="tl-admin-toolbar">
              <strong style={{ fontSize: '13.5px', color: 'var(--tl-neg)' }}>
                Shares do not match for {brokerFleet.driftedAccounts.length} customer{' '}
                {brokerFleet.driftedAccounts.length === 1 ? 'account' : 'accounts'}
              </strong>
            </div>
            <div className="tl-admin-table-scroll">
              <table className="tl-admin-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Account Mode</th>
                    <th>Mismatches</th>
                    <th>Symbol Discrepancies (Recorded vs. Broker)</th>
                  </tr>
                </thead>
                <tbody>
                  {brokerFleet.driftedAccounts.map((d, idx) => (
                    <tr key={`${d.userId}-${idx}`}>
                      <td className="tl-admin-cell-primary">{d.userEmail}</td>
                      <td>{d.paper ? 'Paper' : 'Live'}</td>
                      <td className="tl-num">
                        <AdminPill tone="neg">{d.mismatchCount}</AdminPill>
                      </td>
                      <td>
                        {d.mismatchDetails
                          ?.map((m) => `${m.symbol}: recorded ${m.localQty}, broker ${m.brokerQty}`)
                          .join(' · ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* 3. Trading Bots */}
      <section className="tl-admin-section" id="bots" aria-label="Bots">
        <Disclosure label="Bots">
        <div className="tl-admin-table-card">
          <div className="tl-admin-toolbar">
            <div className="tl-admin-toolbar-filters">
              <Input
                placeholder="Search by bot name or ID…"
                aria-label="Search bots"
                value={botSearch}
                onChange={(e) => setBotSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadBots(botSearch, botStatus, botType, 0)
                }}
              />
              <Select
                aria-label="Filter bots by status"
                value={botStatus}
                onChange={(e) => {
                  setBotStatus(e.target.value)
                  loadBots(botSearch, e.target.value, botType, 0)
                }}
              >
                <option value="">All statuses</option>
                <option value="active">Running</option>
                <option value="paused">Paused</option>
              </Select>
              <Select
                aria-label="Filter bots by type"
                value={botType}
                onChange={(e) => {
                  setBotType(e.target.value)
                  loadBots(botSearch, botStatus, e.target.value, 0)
                }}
              >
                <option value="">All types</option>
                <option value="ai">AI strategies</option>
                <option value="rule">Rule-based</option>
              </Select>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => loadBots(botSearch, botStatus, botType, 0)}
              >
                Search
              </Button>
            </div>
          </div>

          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>Bot</th>
                  <th>Owner</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Portfolio Equity</th>
                  <th>Filled Trades</th>
                  <th>Latest Event</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {bots.length > 0 ? (
                  bots.map((b) => {
                    const isAi = b.botType?.includes('ai') || b.templateId?.startsWith('tmpl_ai_')
                    const internal = isPlatformAccount(b.userId, b.user?.email)
                    return (
                      <tr key={b.id}>
                        <td>
                          <span className="tl-admin-cell-primary">{b.name}</span>
                          <span className="tl-admin-cell-sub">
                            {b.id} {b.templateId ? `· ${b.templateId}` : ''}
                          </span>
                        </td>
                        <td>
                          <span>
                            {b.user?.fullName || b.user?.email || b.userId}
                            {internal ? ' · Paper account' : ''}
                          </span>
                          {b.user?.email && <span className="tl-admin-cell-sub">{b.user.email}</span>}
                        </td>
                        <td>
                          <AdminPill tone={isAi ? 'accent' : 'neutral'}>
                            {isAi ? 'AI Strategy' : 'Rule-based'}
                          </AdminPill>
                        </td>
                        <td>
                          <AdminPill tone={b.enabled ? 'pos' : 'warn'}>
                            {b.enabled ? 'Running' : 'Paused'}
                          </AdminPill>
                        </td>
                        <td className="tl-num">
                          {b.portfolio ? (
                            <>
                              <span className="tl-admin-cell-primary">
                                {formatMoney(b.portfolio.totalValue)}
                              </span>
                              <span className="tl-admin-cell-sub">
                                Cash: {formatMoney(b.portfolio.cashBalance)}
                              </span>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="tl-num">{b.filledExecutionsCount ?? 0}</td>
                        <td>
                          {b.lastEvent ? (
                            <>
                              <span className="tl-admin-code">{b.lastEvent.type}</span>
                              <span className="tl-admin-cell-sub">
                                {formatDateTime(b.lastEvent.createdAt)}
                              </span>
                            </>
                          ) : (
                            <span className="tl-muted tl-small">No events</span>
                          )}
                        </td>
                        <td>
                          <div className="tl-admin-row-actions">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleInspectBot(b.id)}
                              disabled={botDetailLoading}
                            >
                              Inspect
                            </Button>
                            {isAdmin && (
                              <Button
                                variant={b.enabled ? 'danger' : 'primary'}
                                size="sm"
                                onClick={() => handleToggleBot(b)}
                                disabled={actionLoading}
                              >
                                {b.enabled ? 'Pause' : 'Resume'}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                ) : (
                  <tr>
                    <td colSpan={8} className="tl-admin-empty">
                      No bots match the current filter.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={botsPage}
            pageSize={20}
            total={botsTotal}
            itemLabel="bots"
            onPageChange={(nextPage) => loadBots(botSearch, botStatus, botType, nextPage)}
          />
        </div>
        </Disclosure>
      </section>

      {/* Pattern 3: Bot Detail Drawer */}
      {selectedBot && (
        <Sheet
          title={selectedBot.bot?.name || 'Bot'}
          className="sheet--admin-drawer"
          onClose={() => setSelectedBot(null)}
        >
          <div className="tl-admin-drawer-meta">
            {isPlatformAccount(selectedBot.bot?.userId, selectedBot.user?.email) && <span>Paper account</span>}
            <span>Owner: <strong>{selectedBot.user?.email || selectedBot.bot?.userId}</strong></span>
            <span>ID: <code className="tl-admin-code">{selectedBot.bot?.id}</code></span>
            <span>Template: <strong>{selectedBot.bot?.templateId || 'Custom'}</strong></span>
          </div>

          <div className="tl-admin-kpi-grid">
            <div className="tl-admin-kpi">
              <span className="tl-admin-kpi-label">Status</span>
              <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>
                {selectedBot.bot?.enabled ? 'Running' : 'Paused'}
              </div>
            </div>
            <div className="tl-admin-kpi">
              <span className="tl-admin-kpi-label">Portfolio Value</span>
              <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>
                {formatMoney(selectedBot.portfolio?.totalValue)}
              </div>
            </div>
            <div className="tl-admin-kpi">
              <span className="tl-admin-kpi-label">Available Cash</span>
              <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>
                {formatMoney(selectedBot.portfolio?.cashBalance)}
              </div>
            </div>
            <div className="tl-admin-kpi">
              <span className="tl-admin-kpi-label">Rules</span>
              <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>
                {selectedBot.rules?.length ?? 0}
              </div>
            </div>
          </div>

          <div className="tl-admin-drawer-section">
            <Disclosure label="View technical bot configuration (JSON)">
              <pre className="tl-admin-pre">
                {JSON.stringify(selectedBot.bot?.config ?? {}, null, 2)}
              </pre>
            </Disclosure>
          </div>

          <div className="tl-admin-drawer-section">
            <h3>Recent orders</h3>
            {selectedBot.recentExecutions?.length > 0 ? (
              <div className="tl-admin-table-card">
                <div className="tl-admin-table-scroll">
                  <table className="tl-admin-table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Symbol</th>
                        <th>Side / Qty</th>
                        <th>Status</th>
                        <th>Executed Price</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedBot.recentExecutions.map((e) => (
                        <tr key={e.id}>
                          <td className="tl-num tl-nowrap">{formatDateTime(e.createdAt)}</td>
                          <td className="tl-admin-cell-primary">{e.ticker}</td>
                          <td className="tl-num">
                            {e.direction?.toUpperCase()} {e.quantity}
                          </td>
                          <td>
                            <AdminPill tone={e.status === 'filled' ? 'pos' : 'neutral'}>
                              {e.status}
                            </AdminPill>
                          </td>
                          <td className="tl-num">
                            {e.filledPrice != null ? formatMoney(e.filledPrice) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <Notice tone="info">No executions recorded for this bot.</Notice>
            )}
          </div>

          <div className="tl-admin-drawer-section">
            <h3>Recent event history</h3>
            {selectedBot.recentEvents?.length > 0 ? (
              <div className="tl-admin-table-card">
                <div className="tl-admin-table-scroll">
                  <table className="tl-admin-table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Type</th>
                        <th>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedBot.recentEvents.map((ev) => (
                        <tr key={ev.id}>
                          <td className="tl-num tl-nowrap">{formatDateTime(ev.createdAt)}</td>
                          <td>
                            <span className="tl-admin-code">{ev.type}</span>
                          </td>
                          <td>{ev.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="tl-small tl-muted m0">No recent events recorded.</p>
            )}
          </div>
        </Sheet>
      )}
    </>
  )
}
