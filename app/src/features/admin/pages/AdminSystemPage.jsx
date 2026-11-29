import { useCallback, useEffect, useState } from 'react'
import {
  cleanupAdminWorkers,
  compactAdminEvidence,
  fetchAdminActivity,
  fetchAdminAuditLogs,
  fetchAdminEvidenceStorage,
  setAdminEmergencyStop,
} from '../../../api/adminClient'
import { Button, Disclosure, Select } from '../../../components/ui'
import { useAdminShell } from '../AdminLayout'
import { AdminPagination, AdminPill, formatDateTime } from '../adminShared'

export default function AdminSystemPage() {
  const {
    overview,
    isAdmin,
    actionLoading,
    setActionLoading,
    showFeedback,
    openConfirmDialog,
    closeConfirmDialog,
    refreshShell,
  } = useAdminShell()

  const [evidenceStorage, setEvidenceStorage] = useState(null)

  const [auditLogs, setAuditLogs] = useState([])
  const [auditTotal, setAuditTotal] = useState(0)
  const [auditPage, setAuditPage] = useState(0)

  const [activity, setActivity] = useState([])
  const [activityTotal, setActivityTotal] = useState(0)
  const [activityCategory, setActivityCategory] = useState('')
  const [activityPage, setActivityPage] = useState(0)

  const [loading, setLoading] = useState(true)

  const loadStorage = useCallback(async () => {
    try {
      const res = await fetchAdminEvidenceStorage()
      setEvidenceStorage(res?.data ?? res)
    } catch {
      // optional
    }
  }, [])

  const loadAudit = useCallback(
    async (page = 0) => {
      try {
        const data = await fetchAdminAuditLogs({ limit: 20, offset: page * 20 })
        setAuditLogs(data?.logs || [])
        setAuditTotal(data?.total || 0)
        setAuditPage(page)
      } catch (err) {
        showFeedback('error', `Could not load the change log: ${err.serverMessage || err.message}`)
      }
    },
    [showFeedback]
  )

  const loadEvents = useCallback(
    async (category = '', page = 0) => {
      try {
        const data = await fetchAdminActivity({
          limit: 20,
          offset: page * 20,
          category: category || null,
        })
        setActivity(data?.events || [])
        setActivityTotal(data?.total || 0)
        setActivityPage(page)
      } catch (err) {
        showFeedback('error', `Could not load bot and order events: ${err.serverMessage || err.message}`)
      }
    },
    [showFeedback]
  )

  const refreshSystem = useCallback(async () => {
    setLoading(true)
    await Promise.all([
      refreshShell(),
      loadStorage(),
      loadAudit(auditPage),
      loadEvents(activityCategory, activityPage),
    ])
    setLoading(false)
  }, [refreshShell, loadStorage, loadAudit, loadEvents, auditPage, activityCategory, activityPage])

  useEffect(() => {
    refreshSystem()
  }, [refreshSystem])

  const emergencyStop = overview?.emergencyStop || { active: false }
  const stopActive = Boolean(emergencyStop.active)

  const handleEmergencyStop = () => {
    openConfirmDialog(
      {
        title: stopActive ? 'Resume the paper bot' : 'Halt the paper bot',
        message: stopActive
          ? 'Allow paper orders again on every TradeLoom platform account. Bots that were paused stay paused until you resume each one.'
          : 'Pause the AI bot and the strategy paper bots on every TradeLoom platform account, and stop their new paper orders. Customer bots are not changed.',
        scope: 'internal',
        scopeLabel: 'Every TradeLoom platform account',
        consequence: stopActive
          ? 'New paper orders are allowed again. Paused bots stay paused.'
          : 'Paper bots pause and open paper orders are cancelled.',
        showInput: true,
        inputLabel: stopActive ? 'Note' : 'Why are you halting it?',
        inputPlaceholder: stopActive ? 'Why are you resuming?' : 'Why are you halting it?',
        confirmLabel: stopActive ? 'Resume' : 'Halt paper bot',
        confirmVariant: stopActive ? 'primary' : 'danger',
        onConfirm: async (reasonText) => {
          setActionLoading(true)
          try {
            await setAdminEmergencyStop({
              active: !stopActive,
              reason:
                reasonText?.trim() ||
                (stopActive ? 'Resumed the paper bot' : 'Halted the paper bot'),
            })
            showFeedback(
              'success',
              stopActive
                ? 'Paper orders are allowed again. Bots that were paused stay paused.'
                : 'Paper bot halted. Customer bots were not changed.'
            )
            await Promise.all([refreshShell(), loadAudit(0)])
            closeConfirmDialog()
          } catch (err) {
            showFeedback('error', `Could not update the halt: ${err.serverMessage || err.message}`)
          } finally {
            setActionLoading(false)
          }
        },
      },
      stopActive ? 'Issue resolved — clearing internal trading stop' : 'Operator activated emergency stop'
    )
  }

  const handlePruneWorkers = () => {
    openConfirmDialog({
      title: 'Clear quiet workers',
      message:
        'Removes records that have not checked in for 10 minutes. Jobs that are running stay up.',
      scope: 'infra',
      scopeLabel: 'Worker records',
      consequence: 'The quiet count drops. Running jobs stay up.',
      confirmLabel: 'Clear quiet workers',
      confirmVariant: 'primary',
      onConfirm: async () => {
        setActionLoading(true)
        try {
          const res = await cleanupAdminWorkers(10)
          const deleted = res?.data?.deleted ?? res?.result?.deleted ?? res?.deleted ?? 0
          showFeedback('success', `Cleared ${deleted} quiet worker records.`)
          await Promise.all([refreshShell(), loadAudit(0)])
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Worker cleanup failed: ${err.serverMessage || err.message}`)
        } finally {
          setActionLoading(false)
        }
      },
    })
  }

  const handleCompactEvidence = () => {
    openConfirmDialog({
      title: 'Shrink old charts',
      message:
        'Removes chart lines from older research snapshots. The latest charts stay, along with return, drawdown, and trade counts.',
      scope: 'infra',
      scopeLabel: 'Stored research charts',
      consequence: 'Old chart lines go away. The numbers stay.',
      confirmLabel: 'Shrink old charts',
      confirmVariant: 'primary',
      onConfirm: async () => {
        setActionLoading(true)
        try {
          const res = await compactAdminEvidence()
          const count = res?.data?.compactedRows ?? res?.result?.compactedRows ?? res?.compactedRows ?? 0
          showFeedback('success', `Shrunk ${count} old charts.`)
          await Promise.all([loadStorage(), loadAudit(0)])
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Evidence compaction failed: ${err.serverMessage || err.message}`)
        } finally {
          setActionLoading(false)
        }
      },
    })
  }

  const workersList = overview?.workers?.list || []

  return (
    <>
      <header className="tl-admin-page-head">
        <div>
          <h1>Halt</h1>
          <p className="tl-admin-page-sub">
            Stops new orders from TradeLoom&apos;s paper account. Customer bots keep running. Worker records and the change log are below.
          </p>
        </div>
        <div className="tl-admin-head-actions">
          <Button variant="secondary" onClick={refreshSystem} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </header>

      {/* 1. Prominent Emergency Stop Controls */}
      <section className="tl-admin-section" id="emergency-stop" aria-labelledby="safety-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="safety-heading">
                Paper bot
              </h2>
              <AdminPill tone={stopActive ? 'neg' : 'pos'}>
                {stopActive ? 'Halted' : 'Running'}
              </AdminPill>
            </div>
            <p className="tl-admin-section-desc">
              This switch covers every TradeLoom platform account: the AI bot and the strategy paper bots. Customer bots are not changed.
            </p>
          </div>
        </div>

        <div className={`tl-admin-action-card ${!stopActive ? 'tl-admin-action-card--danger' : ''}`.trim()}>
          <div>
            <p>
              {stopActive
                ? `Halted ${emergencyStop.activatedAt ? formatDateTime(emergencyStop.activatedAt) : 'recently'}${
                    emergencyStop.reason ? ` — "${emergencyStop.reason}"` : ''
                  }. Paper orders stay blocked on every TradeLoom platform account until you resume. Bots that were paused stay paused.`
                : 'Halting pauses the AI bot and the strategy paper bots on every TradeLoom platform account and cancels their open paper orders. Customer bots are not changed.'}
            </p>
            <div className="tl-admin-kv-inline">
              <span>Target scope: <strong>Every TradeLoom platform account</strong></span>
              <span>Authorization: <strong>Administrator (logged in Audit History)</strong></span>
            </div>
          </div>
          <div>
            {isAdmin ? (
              <Button
                variant={stopActive ? 'primary' : 'danger-solid'}
                onClick={handleEmergencyStop}
                disabled={actionLoading}
              >
                {stopActive ? 'Resume…' : 'Halt paper bot…'}
              </Button>
            ) : (
              <span className="tl-small tl-muted">Only an administrator can halt or resume.</span>
            )}
          </div>
        </div>
      </section>

      {/* 2. Worker Infrastructure & Evidence Storage Maintenance */}
      <section className="tl-admin-section" id="workers" aria-labelledby="infra-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="infra-heading">
                Workers and stored charts
              </h2>
            </div>
            <p className="tl-admin-section-desc">
              Clear workers that stopped reporting, or shrink old research charts.
            </p>
          </div>
        </div>

        <div className="tl-admin-cards-2">
          <div className="tl-admin-action-card">
            <div>
              <h3>Workers that stopped reporting</h3>
              <p>
                Removes records that have been quiet for 10 minutes. Running workers stay up.
              </p>
              <div className="tl-admin-kv-inline">
                <span>Running: <strong>{overview?.workers?.activeCount ?? 0}</strong></span>
                <span>Quiet: <strong>{overview?.workers?.staleCount ?? 0}</strong></span>
                <span>Delay: <strong>{overview?.workers?.avgQueueLagMs ?? 0} ms</strong></span>
              </div>
            </div>
            {isAdmin && (
              <div>
                <Button variant="secondary" size="sm" onClick={handlePruneWorkers} disabled={actionLoading}>
                  Clear quiet workers
                </Button>
              </div>
            )}
          </div>

          <div className="tl-admin-action-card">
            <div>
              <h3>Old research charts</h3>
              <p>
                Drops old chart series and keeps the return, drawdown, and trade numbers.
              </p>
              {evidenceStorage && (
                <div className="tl-admin-kv-inline">
                  <span>Saved: <strong>{evidenceStorage.totalRows}</strong></span>
                  <span>Trading days: <strong>{evidenceStorage.distinctSessions}</strong></span>
                  <span>Shrunk: <strong>{evidenceStorage.compactedRows}</strong></span>
                  <span>Size: <strong>{evidenceStorage.estimatedStorageKb} KB</strong></span>
                </div>
              )}
            </div>
            {isAdmin && (
              <div>
                <Button variant="secondary" size="sm" onClick={handleCompactEvidence} disabled={actionLoading}>
                  Shrink old charts
                </Button>
              </div>
            )}
          </div>
        </div>

        <div className="tl-admin-table-card">
          <div className="tl-admin-toolbar">
            <strong style={{ fontSize: '13.5px' }}>Workers</strong>
          </div>
          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>Worker ID</th>
                  <th>Status</th>
                  <th>Delay</th>
                  <th>Started</th>
                  <th>Last check-in</th>
                </tr>
              </thead>
              <tbody>
                {workersList.length > 0 ? (
                  workersList.map((w) => (
                    <tr key={w.id}>
                      <td>
                        <code className="tl-admin-code">{w.id}</code>
                      </td>
                      <td>
                        <AdminPill tone={w.isActive ? 'pos' : 'warn'}>
                          {w.isActive ? 'Running' : 'Quiet'}
                        </AdminPill>
                      </td>
                      <td className="tl-num">{w.queueLagMs != null ? `${w.queueLagMs} ms` : '—'}</td>
                      <td className="tl-num tl-nowrap">{formatDateTime(w.startedAt)}</td>
                      <td className="tl-num tl-nowrap">{formatDateTime(w.lastSeen)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="tl-admin-empty">
                      No workers are reporting.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 3. Administrative Audit History & System Events */}
      <section className="tl-admin-section" id="audit" aria-labelledby="audit-heading">
        <div className="tl-admin-section-head">
          <div>
            <div className="tl-admin-section-title-row">
              <h2 className="tl-admin-section-title" id="audit-heading">
                Change log
              </h2>
            </div>
            <p className="tl-admin-section-desc">
              What administrators changed, and what the paper bot did.
            </p>
          </div>
        </div>

        <div className="tl-admin-table-card">
          <div className="tl-admin-toolbar">
            <strong style={{ fontSize: '13.5px' }}>Changes</strong>
          </div>
          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Details</th>
                  <th>IP Address</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.length > 0 ? (
                  auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="tl-num tl-nowrap">{formatDateTime(log.createdAt)}</td>
                      <td>
                        <span className="tl-admin-cell-primary">
                          {log.admin?.fullName || log.admin?.email || log.adminId}
                        </span>
                        {log.admin?.email && (
                          <span className="tl-admin-cell-sub">{log.admin.email}</span>
                        )}
                      </td>
                      <td>
                        <AdminPill tone="accent">{log.action}</AdminPill>
                      </td>
                      <td>
                        <span className="tl-admin-code">{log.targetType}</span>
                        {log.targetId && (
                          <span className="tl-admin-cell-sub">{log.targetId}</span>
                        )}
                      </td>
                      <td>
                        {log.payload ? (
                          <Disclosure label="Show details">
                            <pre className="tl-admin-pre">
                              {JSON.stringify(log.payload, null, 2)}
                            </pre>
                          </Disclosure>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="tl-num">{log.ipAddress || 'internal'}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="tl-admin-empty">
                      No changes yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <AdminPagination
            page={auditPage}
            pageSize={20}
            total={auditTotal}
            itemLabel="changes"
            onPageChange={(nextPage) => loadAudit(nextPage)}
          />
        </div>

        <div className="tl-admin-table-card">
          <div className="tl-admin-toolbar">
            <strong style={{ fontSize: '13.5px' }}>Bot and order events</strong>
            <div className="tl-admin-toolbar-filters" style={{ flex: '0 1 auto' }}>
              <Select
                aria-label="Filter events"
                value={activityCategory}
                onChange={(e) => {
                  setActivityCategory(e.target.value)
                  loadEvents(e.target.value, 0)
                }}
              >
                <option value="">All sources</option>
                <option value="bot_event">Bot events</option>
                <option value="execution_audit">Orders</option>
              </Select>
            </div>
          </div>
          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Source</th>
                  <th>What happened</th>
                  <th>Summary</th>
                  <th>Reference</th>
                </tr>
              </thead>
              <tbody>
                {activity.length > 0 ? (
                  activity.map((item) => (
                    <tr key={item.id}>
                      <td className="tl-num tl-nowrap">{formatDateTime(item.timestamp)}</td>
                      <td>
                        <AdminPill tone={item.source === 'bot_event' ? 'neutral' : 'accent'}>
                          {item.source === 'bot_event' ? 'Bot' : 'Order'}
                        </AdminPill>
                      </td>
                      <td>
                        <span className="tl-admin-code">{item.type}</span>
                      </td>
                      <td>{item.detail || '—'}</td>
                      <td>
                        <span className="tl-admin-code">{item.refId || '—'}</span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="tl-admin-empty">
                      No bot or order events yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <AdminPagination
            page={activityPage}
            pageSize={20}
            total={activityTotal}
            itemLabel="events"
            onPageChange={(nextPage) => loadEvents(activityCategory, nextPage)}
          />
        </div>
      </section>
    </>
  )
}
