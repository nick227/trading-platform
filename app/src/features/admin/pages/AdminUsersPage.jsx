import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  fetchAdminUserDrilldown,
  fetchAdminUsers,
  updateAdminUserRole,
  updateAdminUserStatus,
} from '../../../api/adminClient'
import { useResource } from '../../../data/useResource'
import { useTimeout } from '../../../hooks/useTimeout'
import { useLastDefined } from '../../../hooks/useLastDefined'
import { Button, Input, Select, Sheet } from '../../../components/ui'
import { useAdminShell } from '../AdminLayout'
import {
  AdminPagination,
  AdminPill,
  formatDateTime,
  formatMoney,
  isPlatformAccount,
} from '../adminShared'

function roleLabel(role) {
  if (role === 'admin') return 'an admin'
  if (role === 'operator') return 'an operator'
  return 'a customer'
}

export default function AdminUsersPage() {
  const { user: currentUser, isAdmin, actionLoading, setActionLoading, showFeedback, openConfirmDialog, closeConfirmDialog, refreshShell } = useAdminShell()
  const { userId: routeUserId } = useParams()
  const navigate = useNavigate()

  // The list reads the store under its applied query: typing applies once it pauses, a superseded
  // request is cancelled, and the table keeps its rows while the next page loads.
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState({ search: '', page: 0 })
  const typing = useTimeout()
  const typeSearch = value => {
    setSearch(value)
    typing(() => setQuery(q => (q.search === value.trim() ? q : { search: value.trim(), page: 0 })), 300)
  }
  const usersRes = useResource(
    `admin/users?${new URLSearchParams(query)}`,
    ({ signal }) => fetchAdminUsers({ limit: 20, offset: query.page * 20, search: query.search, signal }),
    { scope: 'account' }
  )
  const listed = useLastDefined(usersRes.data)
  const users = listed?.users || []
  const usersTotal = listed?.total || 0
  const page = query.page
  const loading = usersRes.loading || usersRes.refreshing
  const loadError = usersRes.error
  useEffect(() => {
    if (loadError) showFeedback('error', `Failed to load users: ${loadError.serverMessage || loadError.message}`)
  }, [loadError, showFeedback])
  const { refresh: refreshUsers } = usersRes

  const [selectedUser, setSelectedUser] = useState(null)
  const [drilldownLoading, setDrilldownLoading] = useState(false)
  // Opening another account while one loads: only the latest answer opens.
  const drilldownSeq = useRef(0)

  const inspectUser = useCallback(
    async (targetId) => {
      setDrilldownLoading(true)
      try {
        const seq = ++drilldownSeq.current
        const res = await fetchAdminUserDrilldown(targetId)
        if (seq === drilldownSeq.current) setSelectedUser(res?.data || res)
      } catch (err) {
        showFeedback('error', `Failed to load account details: ${err.serverMessage || err.message}`)
      } finally {
        setDrilldownLoading(false)
      }
    },
    [showFeedback]
  )

  useEffect(() => {
    if (routeUserId) {
      inspectUser(routeUserId)
    }
  }, [routeUserId, inspectUser])

  const closeDrawer = () => {
    setSelectedUser(null)
    if (routeUserId) {
      navigate('/admin/users', { replace: true })
    }
  }

  const handleRoleChange = (targetUser, newRole) => {
    if (newRole === (targetUser.role || 'user')) return
    openConfirmDialog({
      title: `Change role for ${targetUser.email}`,
      message: `Change ${targetUser.email} from ${roleLabel(targetUser.role)} to ${roleLabel(newRole)}?`,
      scope: 'customer',
      scopeLabel: targetUser.email,
      consequence:
        newRole === 'admin'
          ? 'They can change accounts, orders, and the paper bot.'
          : newRole === 'operator'
          ? 'They can look, but not change anything.'
          : 'They lose admin access.',
      confirmLabel: `Make ${roleLabel(newRole)}`,
      confirmVariant: 'primary',
      onConfirm: async () => {
        setActionLoading(true)
        try {
          await updateAdminUserRole(targetUser.id, newRole)
          showFeedback('success', `${targetUser.email} is now ${roleLabel(newRole)}.`)
          await Promise.all([refreshUsers(), refreshShell()])
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Failed to update role: ${err.serverMessage || err.message}`)
        } finally {
          setActionLoading(false)
        }
      },
    })
  }

  const handleToggleStatus = (targetUser) => {
    const currentStatus = targetUser.status || 'active'
    const newStatus = currentStatus === 'suspended' ? 'active' : 'suspended'
    openConfirmDialog({
      title: newStatus === 'suspended' ? `Suspend ${targetUser.email}` : `Restore ${targetUser.email}`,
      message:
        newStatus === 'suspended'
          ? `${targetUser.email} will be signed out and cannot sign in. Their bots keep running until you pause them on Orders.`
          : `${targetUser.email} can sign in again.`,
      scope: 'customer',
      scopeLabel: targetUser.email,
      consequence:
        newStatus === 'suspended'
          ? 'Sign-in stops. Bots are not paused.'
          : 'They can sign in again.',
      confirmLabel: newStatus === 'suspended' ? 'Suspend' : 'Restore',
      confirmVariant: newStatus === 'suspended' ? 'danger' : 'primary',
      onConfirm: async () => {
        setActionLoading(true)
        try {
          await updateAdminUserStatus(targetUser.id, newStatus)
          showFeedback(
            'success',
            newStatus === 'suspended'
              ? `${targetUser.email} is suspended.`
              : `${targetUser.email} can sign in again.`
          )
          await Promise.all([refreshUsers(), refreshShell()])
          if (selectedUser?.user?.id === targetUser.id) {
            await inspectUser(targetUser.id)
          }
          closeConfirmDialog()
        } catch (err) {
          showFeedback('error', `Failed to update account status: ${err.serverMessage || err.message}`)
        } finally {
          setActionLoading(false)
        }
      },
    })
  }

  return (
    <>
      <header className="tl-admin-page-head">
        <div>
          <h1>Customers</h1>
          <p className="tl-admin-page-sub">Find a person, then open their account.</p>
        </div>
        <div className="tl-admin-head-actions">
          <Button variant="secondary" onClick={() => refreshUsers()} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh'}
          </Button>
        </div>
      </header>

      <section className="tl-admin-section" aria-label="Customers">
        <div className="tl-admin-table-card">
          <div className="tl-admin-toolbar">
            <div className="tl-admin-toolbar-filters">
              <Input
                placeholder="Search by email or name…"
                aria-label="Search users by email or name"
                value={search}
                onChange={(e) => typeSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') setQuery({ search: search.trim(), page: 0 })
                }}
              />
            </div>
            <span className="tl-small tl-muted tl-num">
              <strong>{usersTotal}</strong> accounts
            </span>
          </div>

          <div className="tl-admin-table-scroll">
            <table className="tl-admin-table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Plan</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.length > 0 ? (
                  users.map((u) => {
                    const isSuspended = u.status === 'suspended'
                    const isSystem = isPlatformAccount(u.id, u.email)
                    const isSelf = u.id === currentUser?.id
                    const roleTone =
                      u.role === 'admin' ? 'accent' : u.role === 'operator' ? 'warn' : 'neutral'

                    return (
                      <tr key={u.id}>
                        <td>
                          <span className="tl-admin-cell-primary">{u.fullName || '—'}</span>
                          <span className="tl-admin-cell-sub">
                            {u.email}
                            {isSystem ? ' · Paper account' : ''}
                          </span>
                        </td>
                        <td>
                          <AdminPill tone={roleTone}>
                            {u.role === 'admin' ? 'Admin' : u.role === 'operator' ? 'Operator' : 'Customer'}
                          </AdminPill>
                        </td>
                        <td>
                          <AdminPill tone={isSuspended ? 'neg' : 'pos'}>
                            {isSuspended ? 'Suspended' : 'Active'}
                          </AdminPill>
                        </td>
                        <td>
                          <span>{u.subscription?.plan || 'BASIC'}</span>
                          <span className="tl-admin-cell-sub">
                            {u.subscription?.status || 'INACTIVE'}
                          </span>
                        </td>
                        <td className="tl-num tl-nowrap">
                          {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                        </td>
                        <td>
                          <div className="tl-admin-row-actions">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => inspectUser(u.id)}
                              disabled={drilldownLoading}
                            >
                              Open
                            </Button>
                            {isAdmin && !isSystem && !isSelf && (
                              <>
                                <Button
                                  variant={isSuspended ? 'primary' : 'danger'}
                                  size="sm"
                                  onClick={() => handleToggleStatus(u)}
                                  disabled={actionLoading}
                                >
                                  {isSuspended ? 'Restore' : 'Suspend'}
                                </Button>
                                <Select
                                  aria-label={`Change role for ${u.email}`}
                                  className="tl-input--inline"
                                  value={u.role || 'user'}
                                  onChange={(e) => handleRoleChange(u, e.target.value)}
                                >
                                  <option value="user">Customer</option>
                                  <option value="operator">Operator</option>
                                  <option value="admin">Admin</option>
                                </Select>
                              </>
                            )}
                            {isSystem && <span className="tl-small tl-muted">Protected</span>}
                            {isSelf && <span className="tl-small tl-muted">You</span>}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="tl-admin-empty">
                      {loading ? 'Loading accounts…' : 'No accounts match your search.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={page}
            pageSize={20}
            total={usersTotal}
            itemLabel="accounts"
            onPageChange={(nextPage) => setQuery(q => ({ ...q, page: nextPage }))}
          />
        </div>
      </section>

      {/* Pattern 3: Customer Support Detail Drawer */}
      {selectedUser && (
        <Sheet
          title={selectedUser.user?.fullName || selectedUser.user?.email || 'Account'}
          className="sheet--admin-drawer"
          onClose={closeDrawer}
        >
          <div className="tl-admin-drawer-meta">
            {isPlatformAccount(selectedUser.user?.id, selectedUser.user?.email) && (
              <span>Paper account</span>
            )}
            <span>Email: <strong>{selectedUser.user?.email}</strong></span>
            <span>ID: <code className="tl-admin-code">{selectedUser.user?.id}</code></span>
            <span>Role: <strong>{selectedUser.user?.role || 'user'}</strong></span>
          </div>

          <div className="tl-admin-kpi-grid">
            <div className="tl-admin-kpi">
              <span className="tl-admin-kpi-label">Status</span>
              <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>
                {selectedUser.user?.status === 'suspended' ? 'Suspended' : 'Active'}
              </div>
            </div>
            <div className="tl-admin-kpi">
              <span className="tl-admin-kpi-label">Subscription</span>
              <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>
                {selectedUser.user?.subscription?.plan || 'Free'}
              </div>
              <div className="tl-admin-kpi-meta">
                <span>{selectedUser.user?.subscription?.status || 'Active'}</span>
              </div>
            </div>
            <div className="tl-admin-kpi">
              <span className="tl-admin-kpi-label">Portfolios</span>
              <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>
                {selectedUser.portfolios?.length || 0}
              </div>
            </div>
            <div className="tl-admin-kpi">
              <span className="tl-admin-kpi-label">Bots</span>
              <div className="tl-admin-kpi-value" style={{ fontSize: '20px' }}>
                {selectedUser.bots?.length || 0}
              </div>
            </div>
          </div>

          <div className="tl-admin-drawer-section">
            <h3>Portfolios</h3>
            {selectedUser.portfolios?.length > 0 ? (
              <div className="tl-admin-table-card">
                <div className="tl-admin-table-scroll">
                  <table className="tl-admin-table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Cash Balance</th>
                        <th>Total Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedUser.portfolios.map((p) => (
                        <tr key={p.id}>
                          <td>
                            <span className="tl-admin-cell-primary">{p.name}</span>
                            <span className="tl-admin-cell-sub">{p.id}</span>
                          </td>
                          <td className="tl-num">{formatMoney(p.cashBalance)}</td>
                          <td className="tl-num">{formatMoney(p.totalValue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="tl-small tl-muted m0">No portfolios recorded for this account.</p>
            )}
          </div>

          <div className="tl-admin-drawer-section">
            <h3>Bots</h3>
            {selectedUser.bots?.length > 0 ? (
              <div className="tl-admin-table-card">
                <div className="tl-admin-table-scroll">
                  <table className="tl-admin-table">
                    <thead>
                      <tr>
                        <th>Bot</th>
                        <th>Type</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedUser.bots.map((b) => (
                        <tr key={b.id}>
                          <td>
                            <span className="tl-admin-cell-primary">{b.name}</span>
                            <span className="tl-admin-cell-sub">{b.templateId || 'Custom'}</span>
                          </td>
                          <td>{b.botType}</td>
                          <td>
                            <AdminPill tone={b.enabled ? 'pos' : 'warn'}>
                              {b.enabled ? 'Running' : 'Paused'}
                            </AdminPill>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="tl-small tl-muted m0">No bots configured.</p>
            )}
          </div>

          <div className="tl-admin-drawer-section">
            <h3>Recent orders</h3>
            {selectedUser.recentExecutions?.length > 0 ? (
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
                      {selectedUser.recentExecutions.map((ex) => (
                        <tr key={ex.id}>
                          <td className="tl-num tl-nowrap">{formatDateTime(ex.createdAt)}</td>
                          <td className="tl-admin-cell-primary">{ex.ticker}</td>
                          <td className="tl-num">
                            {ex.direction?.toUpperCase()} {ex.quantity}
                          </td>
                          <td>
                            <AdminPill tone={ex.status === 'filled' ? 'pos' : ex.status === 'cancelled' || ex.status === 'failed' ? 'neg' : 'warn'}>
                              {ex.status}
                            </AdminPill>
                          </td>
                          <td className="tl-num">
                            {ex.filledPrice != null ? formatMoney(ex.filledPrice) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="tl-small tl-muted m0">No recent orders recorded.</p>
            )}
          </div>
        </Sheet>
      )}
    </>
  )
}
