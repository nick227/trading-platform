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
import { useResource } from '../../../data/useResource'
import { useTimeout } from '../../../hooks/useTimeout'
import { useLastDefined } from '../../../hooks/useLastDefined'
import { Button, Disclosure, Input, Notice, Select, Sheet } from '../../../components/ui'
import { useAdminShell } from '../AdminLayout'
import {
  AdminPagination,
  AdminPill,
  formatDateTime,
  formatMoney,
  isPlatformAccount,
} from '../adminShared'

function orderStatusLabel(status) {
  const labels = {
    queued: 'Queued',
    pending_fill: 'Waiting to fill',
    processing: 'Working',
    filled: 'Filled',
    cancelled: 'Cancelled',
    failed: 'Failed',
    refused: 'Refused',
    partially_filled: 'Partly filled',
  }
  return labels[status] || status || '—'
}

const PAGE_SIZE = 20
const TYPING_MS = 300
const unwrap = res => res?.data ?? res

export default function AdminTradingPage() {
  const {
    isAdmin,
    actionLoading,
    setActionLoading,
    showFeedback,
    openConfirmDialog,
    closeConfirmDialog,
    refreshShell,
  } = useAdminShell()

  // Broker Sync state
  const [reconciling, setReconciling] = useState(false)

  // Each table reads the store under its applied query: changing one filter or page reloads only
  // that table, and a superseded request is cancelled. Typed text applies once typing pauses;
  // Enter or the button applies it at once.
  const [executionTicker, setExecutionTicker] = useState('')
  const [ordersQuery, setOrdersQuery] = useState({ status: '', ticker: '', page: 0 })
  const [botSearch, setBotSearch] = useState('')
  const [botsQuery, setBotsQuery] = useState({ search: '', status: '', type: '', page: 0 })
  const [selectedBot, setSelectedBot] = useState(null)
  const [botDetailLoading, setBotDetailLoading] = useState(false)

  const ordersTyping = useTimeout()
  const botsTyping = useTimeout()
  const applyOrders = (change = {}) => setOrdersQuery(q => ({ ...q, ticker: executionTicker.trim(), page: 0, ...change }))
  const applyBots = (change = {}) => setBotsQuery(q => ({ ...q, search: botSearch.trim(), page: 0, ...change }))
  const typeTicker = value => {
    setExecutionTicker(value)
    ordersTyping(() => setOrdersQuery(q => (q.ticker === value.trim() ? q : { ...q, ticker: value.trim(), page: 0 })), TYPING_MS)
  }
  const typeBotSearch = value => {
    setBotSearch(value)
    botsTyping(() => setBotsQuery(q => (q.search === value.trim() ? q : { ...q, search: value.trim(), page: 0 })), TYPING_MS)
  }

  const brokerRes = useResource('admin/broker/fleet-status', ({ signal }) => fetchAdminBrokerFleetStatus({ signal }).then(unwrap), { scope: 'account' })
  const ordersRes = useResource(
    `admin/executions?${new URLSearchParams(ordersQuery)}`,
    ({ signal }) => fetchAdminExecutions({ limit: PAGE_SIZE, offset: ordersQuery.page * PAGE_SIZE, status: ordersQuery.status || null, ticker: ordersQuery.ticker || null, signal }),
    { scope: 'account' }
  )
  const botsRes = useResource(
    `admin/bots?${new URLSearchParams(botsQuery)}`,
    ({ signal }) => fetchAdminBots({ limit: PAGE_SIZE, offset: botsQuery.page * PAGE_SIZE, search: botsQuery.search, status: botsQuery.status || null, botType: botsQuery.type || null, signal }),
    { scope: 'account' }
  )
  const brokerFleet = brokerRes.data ?? null
  // While the next page or filter loads, the table keeps the rows it shows.
  const ordersData = useLastDefined(ordersRes.data)
  const botsData = useLastDefined(botsRes.data)
  const executions = ordersData?.executions || []
  const executionsTotal = ordersData?.total || 0
  const bots = botsData?.bots || []
  const botsTotal = botsData?.total || 0
  const ordersPage = ordersQuery.page
  const botsPage = botsQuery.page
  const executionStatus = ordersQuery.status
  const botStatus = botsQuery.status
  const botType = botsQuery.type
  const loading = ordersRes.loading || botsRes.loading || ordersRes.refreshing || botsRes.refreshing || brokerRes.refreshing

  const ordersError = ordersRes.error
  const botsError = botsRes.error
  useEffect(() => {
    if (ordersError) showFeedback('error', `Failed to load orders: ${ordersError.serverMessage || ordersError.message}`)
  }, [ordersError, showFeedback])
  useEffect(() => {
    if (botsError) showFeedback('error', `Failed to load trading bots: ${botsError.serverMessage || botsError.message}`)
  }, [botsError, showFeedback])

  const { refresh: refreshOrders } = ordersRes
  const { refresh: refreshBots } = botsRes
  const { refresh: refreshBroker } = brokerRes
  const refreshTrading = useCallback(
    () => Promise.all([refreshBroker(), refreshOrders(), refreshBots()]),
    [refreshBroker, refreshOrders, refreshBots]
  )

  const handleReconcileFleet = () => {
    openConfirmDialog({
      title: 'Compare shares',
      message: brokerFleet?.simulatedMode
        ? 'Brokerage is simulated right now. This refreshes the saved check and does not call the broker.'
        : 'Compare the shares we recorded with the connected brokerage accounts.',
      scope: 'customer',
      scopeLabel: 'Customer brokerage accounts',
      consequence: 'Updates the saved share check.',
      confirmLabel: 'Compare shares',
      confirmVariant: 'primary',
      onConfirm: async () => {
        setReconciling(true)
        setActionLoading(true)
        try {
          const res = await triggerAdminBrokerReconcileAll()
          const data = res?.data ?? res
          showFeedback(
            'success',
            `Compared ${data?.succeeded ?? 0} accounts. ${data?.failed ?? 0} could not be compared.`
          )
          await Promise.all([refreshBroker(), refreshShell()])
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Could not compare shares: ${err.serverMessage || err.message}`)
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
        inputLabel: 'Why are you cancelling it?',
        inputPlaceholder: 'Reason for the change log…',
        confirmLabel: 'Cancel order',
        confirmVariant: 'danger',
        onConfirm: async (reason) => {
          setActionLoading(true)
          try {
            await cancelAdminExecution(ex.id, reason || 'Admin cancelled order')
            showFeedback('success', `${ex.ticker} order cancelled.`)
            await Promise.all([
              refreshOrders(),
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
      'Cancelled from Orders'
    )
  }

  const handleToggleBot = (bot) => {
    const internal = isPlatformAccount(bot.userId, bot.user?.email)
    openConfirmDialog({
      title: bot.enabled ? `Pause ${bot.name}` : `Resume ${bot.name}`,
      message: bot.enabled
        ? `Pause ${bot.name}? It will not place new orders until you resume it. Orders already sent stay as they are.`
        : `Let ${bot.name} place orders again?`,
      scope: internal ? 'internal' : 'customer',
      scopeLabel: internal ? `Paper account · ${bot.name}` : (bot.user?.email || bot.name),
      consequence: bot.enabled
        ? 'The bot pauses. Orders already sent are not cancelled.'
        : 'The bot can place orders again.',
      confirmLabel: bot.enabled ? 'Pause' : 'Resume',
      confirmVariant: bot.enabled ? 'danger' : 'primary',
      onConfirm: async () => {
        setActionLoading(true)
        try {
          await toggleAdminBot(bot.id)
          showFeedback('success', `Bot '${bot.name}' ${bot.enabled ? 'paused' : 'resumed'}.`)
          await Promise.all([
            refreshBots(),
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
          <p className="tl-admin-page-sub">
            Every order, including the paper bot. Target is the price at the decision. Executed is the price it traded at.
          </p>
        </div>
        <div className="tl-admin-head-actions">
          <Button variant="secondary" onClick={refreshTrading} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </header>

      <section className="tl-admin-section" id="orders" aria-labelledby="orders-heading">
        <h2 className="tl-visually-hidden" id="orders-heading">All orders</h2>

        <div className="tl-admin-table-card">
          <div className="tl-admin-toolbar">
            <div className="tl-admin-toolbar-filters">
              <Input
                placeholder="Filter by symbol (e.g. AAPL)…"
                aria-label="Filter orders by symbol"
                value={executionTicker}
                onChange={(e) => typeTicker(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyOrders()
                }}
              />
              <Select
                aria-label="Filter orders by status"
                value={executionStatus}
                onChange={(e) => {
                  applyOrders({ status: e.target.value })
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
                onClick={() => applyOrders()}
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
                  <th>Price</th>
                  <th>Status</th>
                  <th>Reason</th>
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
                              : 'Not filled yet'}
                          </span>
                        </td>
                        <td>
                          <AdminPill tone={statusTone}>{orderStatusLabel(ex.status)}</AdminPill>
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
            onPageChange={(nextPage) => setOrdersQuery(q => ({ ...q, page: nextPage }))}
          />
        </div>
      </section>

      <section className="tl-admin-section" id="broker-sync" aria-labelledby="broker-sync-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="broker-sync-heading">
                Share check
              </h2>
            </div>
            <p className="tl-admin-section-desc">
              {driftedCount > 0
                ? `${driftedCount} ${driftedCount === 1 ? 'account’s shares don’t match' : 'accounts’ shares don’t match'}.`
                : brokerFleet?.simulatedMode
                  ? 'Simulated. Shares are not compared with a live broker.'
                  : 'Recorded shares match the brokerage accounts.'}
            </p>
          </div>
          {isAdmin && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleReconcileFleet}
              disabled={reconciling || actionLoading}
            >
              {reconciling ? 'Comparing…' : 'Compare shares'}
            </Button>
          )}
        </div>

        {brokerFleet?.driftedAccounts?.length > 0 && (
          <div className="tl-admin-table-card">
            <div className="tl-admin-toolbar">
              <strong style={{ fontSize: '13.5px', color: 'var(--tl-neg)' }}>
                Shares differ for {brokerFleet.driftedAccounts.length} customer{' '}
                {brokerFleet.driftedAccounts.length === 1 ? 'account' : 'accounts'}
              </strong>
            </div>
            <div className="tl-admin-table-scroll">
              <table className="tl-admin-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Account</th>
                    <th>Differences</th>
                    <th>What differs</th>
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
                onChange={(e) => typeBotSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyBots()
                }}
              />
              <Select
                aria-label="Filter bots by status"
                value={botStatus}
                onChange={(e) => {
                  applyBots({ status: e.target.value })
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
                  applyBots({ type: e.target.value })
                }}
              >
                <option value="">All types</option>
                <option value="ai">AI strategies</option>
                <option value="rule">Rule-based</option>
              </Select>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => applyBots()}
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
                  <th>Value</th>
                  <th>Filled orders</th>
                  <th>Last event</th>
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
                            {isAi ? 'AI' : 'Rules'}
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
            onPageChange={(nextPage) => setBotsQuery(q => ({ ...q, page: nextPage }))}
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
              <Notice tone="info">No orders for this bot.</Notice>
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
