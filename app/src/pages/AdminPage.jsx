import { useEffect, useState } from 'react'
import {
  getAdminOverview,
  createAdminInvite,
  revokeAdminInvite,
  approveWaitlistEntry,
  retrySymbolBackfill,
  searchAdminUsers,
  setAdminUserStatus,
} from '../api/shellClient.js'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'

export function AdminPage() {
  const [overview, setOverview] = useState(null)
  const [maxUses, setMaxUses] = useState('1')
  const [expiresAt, setExpiresAt] = useState('')
  const [note, setNote] = useState('')
  const [userQuery, setUserQuery] = useState('')
  const [users, setUsers] = useState([])
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)

  const loadOverview = async () => {
    try {
      const res = await getAdminOverview()
      setOverview(res)
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => {
    loadOverview()
  }, [])

  const invites = overview?.invites ?? []
  const waitlist = overview?.waitlist ?? []
  const iex = overview?.iexSlots ?? { used: 0, limit: 30, corePinned: 10, dynamicUsed: 0, overflowCount: 0, symbols: [] }
  const backfill = overview?.backfill ?? { ratePerMin: 0, rateLimit: 120, counts: {}, rows: [] }
  const workers = overview?.workers ?? []

  async function onCreateInvite(e) {
    e.preventDefault()
    setMessage(null)
    setError(null)
    try {
      await createAdminInvite({
        maxUses: Number(maxUses),
        expiresAt: expiresAt || null,
        note: note.trim() || null,
      })
      setNote('')
      setMessage('Invite code created.')
      await loadOverview()
    } catch (err) {
      setError(err.message)
    }
  }

  async function onRevokeInvite(id) {
    setError(null)
    try {
      await revokeAdminInvite(id)
      await loadOverview()
    } catch (err) {
      setError(err.message)
    }
  }

  async function onIssueWaitlist(id) {
    setError(null)
    try {
      await approveWaitlistEntry(id)
      setMessage('Invite issued for waitlist entry.')
      await loadOverview()
    } catch (err) {
      setError(err.message)
    }
  }

  async function onRetryBackfill(symbol) {
    setError(null)
    try {
      await retrySymbolBackfill(symbol)
      setMessage(`Queued retry for ${symbol}.`)
      await loadOverview()
    } catch (err) {
      setError(err.message)
    }
  }

  async function onSearchUsers(e) {
    e.preventDefault()
    setError(null)
    try {
      const res = await searchAdminUsers(userQuery.trim())
      setUsers(Array.isArray(res?.users) ? res.users : Array.isArray(res) ? res : [])
    } catch (err) {
      setError(err.message)
    }
  }

  async function onToggleUser(u) {
    const nextStatus = u.status === 'suspended' ? 'active' : 'suspended'
    setError(null)
    try {
      await setAdminUserStatus(u.id, nextStatus)
      setUsers((prev) => prev.map((row) => (row.id === u.id ? { ...row, status: nextStatus } : row)))
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <SettingsLayout wide>
      <div className="cd-admin-grid cd-stack-8">
        <header className="cd-stack-2">
          <p className="cd-label-mono">Operations</p>
          <h1 className="cd-page-title">Admin</h1>
          <p className="cd-muted cd-small">Beta invites, shared IEX slot usage, backfill queue health, and worker status.</p>
        </header>

        {message && <p className="cd-note cd-note-green" role="status">{message}</p>}
        {error && <p className="cd-note cd-note-red" role="alert">{error}</p>}

        {/* 1. Beta Invites & Waitlist */}
        <section className="cd-section cd-stack-4" aria-labelledby="invites-heading">
          <h2 id="invites-heading" className="cd-section-title">Beta invites and waitlist</h2>
          <form className="cd-invite-form" onSubmit={onCreateInvite}>
            <label className="cd-field">
              <span className="cd-field-label">Max uses</span>
              <input type="number" min={1} max={100} className="cd-input tabular-nums" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
            </label>
            <label className="cd-field">
              <span className="cd-field-label">Expires (optional)</span>
              <input type="date" className="cd-input tabular-nums" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </label>
            <label className="cd-field">
              <span className="cd-field-label">Cohort note</span>
              <input type="text" className="cd-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Week 1 cohort" />
            </label>
            <button type="submit" className="cd-btn cd-btn-primary">Create invite</button>
          </form>

          <div className="cd-table-wrap">
            <table className="cd-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Note</th>
                  <th className="cd-num">Uses</th>
                  <th>Expires</th>
                  <th className="cd-num">Action</th>
                </tr>
              </thead>
              <tbody>
                {invites.length === 0 ? (
                  <tr><td colSpan={5} className="cd-muted cd-small">No invite codes loaded.</td></tr>
                ) : (
                  invites.map((inv) => (
                    <tr key={inv.id}>
                      <td className="tabular-nums">{inv.code}</td>
                      <td className="cd-muted">{inv.note ?? '—'}</td>
                      <td className="cd-num">{inv.usesCount} / {inv.maxUses}</td>
                      <td className="tabular-nums cd-muted">{inv.expiresAt ?? 'None'}</td>
                      <td className="cd-num">
                        {!inv.revokedAt && (
                          <button type="button" className="cd-btn cd-btn-danger cd-btn-sm" onClick={() => onRevokeInvite(inv.id)}>
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {waitlist.length > 0 && (
            <div className="cd-table-wrap">
              <table className="cd-table">
                <thead>
                  <tr>
                    <th>Waitlist email</th>
                    <th>Broker</th>
                    <th>Status</th>
                    <th className="cd-num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {waitlist.map((w) => (
                    <tr key={w.id}>
                      <td>{w.email}</td>
                      <td className="cd-muted">{w.primaryBroker ?? '—'}</td>
                      <td className="cd-mono cd-small">{w.status}</td>
                      <td className="cd-num">
                        {w.status === 'waiting' && (
                          <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => onIssueWaitlist(w.id)}>
                            Issue invite
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* 2. IEX Slot Monitor */}
        <section className="cd-section cd-stack-4" aria-labelledby="iex-heading">
          <h2 id="iex-heading" className="cd-section-title">IEX stream slot monitor</h2>
          <div className="cd-capacity-line">
            <span className="cd-capacity-figure">{iex.used} / {iex.limit} slots active</span>
            <span className="cd-small cd-muted tabular-nums">{iex.corePinned} core pinned</span>
            <span className="cd-small cd-muted tabular-nums">{iex.dynamicUsed} / 20 dynamic</span>
            <span className="cd-small cd-muted tabular-nums">{iex.overflowCount} overflow (15s REST DELAYED)</span>
          </div>
          <div className="cd-table-wrap">
            <table className="cd-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Tier</th>
                  <th>Priority reason</th>
                  <th>Feed state</th>
                  <th className="cd-num">Watchers</th>
                </tr>
              </thead>
              <tbody>
                {iex.symbols.length === 0 ? (
                  <tr><td colSpan={5} className="cd-muted cd-small">No stream allocation rows loaded.</td></tr>
                ) : (
                  iex.symbols.map((row) => (
                    <tr key={row.symbol}>
                      <td className="tabular-nums">{row.symbol}</td>
                      <td className="cd-mono cd-small">{row.tier}</td>
                      <td className="cd-muted cd-small">{row.priorityReason ?? '—'}</td>
                      <td className="cd-mono cd-small">{row.feedState ?? 'NO_FEED'}</td>
                      <td className="cd-num">{row.watcherCount ?? 0}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* 3. Backfill Queue Status */}
        <section className="cd-section cd-stack-4" aria-labelledby="backfill-heading">
          <h2 id="backfill-heading" className="cd-section-title">Backfill queue status</h2>
          <div className="cd-capacity-line">
            <span className="cd-small tabular-nums">
              Rate limit bucket: {backfill.ratePerMin} / {backfill.rateLimit} req/min
            </span>
            <span className="cd-small cd-muted tabular-nums">queued: {backfill.counts?.queued ?? 0}</span>
            <span className="cd-small cd-muted tabular-nums">warming: {backfill.counts?.warming ?? 0}</span>
            <span className="cd-small cd-muted tabular-nums">ready: {backfill.counts?.ready ?? 0}</span>
            <span className="cd-small cd-muted tabular-nums">failed: {backfill.counts?.failed ?? 0}</span>
          </div>
          <div className="cd-table-wrap">
            <table className="cd-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Status</th>
                  <th className="cd-num">Sessions</th>
                  <th className="cd-num">Progress</th>
                  <th>Last error</th>
                  <th className="cd-num">Action</th>
                </tr>
              </thead>
              <tbody>
                {backfill.rows.length === 0 ? (
                  <tr><td colSpan={6} className="cd-muted cd-small">No queued or failed backfill rows.</td></tr>
                ) : (
                  backfill.rows.map((row) => (
                    <tr key={row.symbol}>
                      <td className="tabular-nums">{row.symbol}</td>
                      <td className="cd-mono cd-small">{row.status}</td>
                      <td className="cd-num">{row.storedSessions}</td>
                      <td className="cd-num">{row.progressPct}%</td>
                      <td className="cd-muted cd-small">{row.lastError ?? '—'}</td>
                      <td className="cd-num">
                        {row.status === 'failed' && (
                          <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => onRetryBackfill(row.symbol)}>
                            Retry
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* 4. Minimal User & Worker Health */}
        <section className="cd-section cd-stack-4" aria-labelledby="ops-heading">
          <h2 id="ops-heading" className="cd-section-title">User lookup and worker heartbeats</h2>
          <form className="cd-row" onSubmit={onSearchUsers}>
            <input
              type="text"
              className="cd-input"
              placeholder="Search user by email or ID"
              aria-label="Search user"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
            />
            <button type="submit" className="cd-btn cd-btn-secondary">Search</button>
          </form>
          {users.length > 0 && (
            <div className="cd-table-wrap">
              <table className="cd-table">
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Status</th>
                    <th>Onboarded</th>
                    <th className="cd-num">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.email}</td>
                      <td className="cd-mono cd-small">{u.status}</td>
                      <td className="cd-small cd-muted">{u.onboardingCompletedAt ? 'Yes' : 'No'}</td>
                      <td className="cd-num">
                        <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => onToggleUser(u)}>
                          {u.status === 'suspended' ? 'Restore' : 'Suspend'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="cd-table-wrap">
            <table className="cd-table">
              <thead>
                <tr>
                  <th>Worker ID</th>
                  <th className="cd-num">Queue lag (ms)</th>
                  <th className="cd-num">Last seen</th>
                  <th className="cd-num">Last WS ok</th>
                </tr>
              </thead>
              <tbody>
                {workers.length === 0 ? (
                  <tr><td colSpan={4} className="cd-muted cd-small">No worker heartbeat rows loaded.</td></tr>
                ) : (
                  workers.map((w) => (
                    <tr key={w.id}>
                      <td className="tabular-nums">{w.id}</td>
                      <td className="cd-num">{w.queueLagMs ?? '—'}</td>
                      <td className="cd-num">{w.lastSeen ?? '—'}</td>
                      <td className="cd-num">{w.lastWsOkAt ?? '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </SettingsLayout>
  )
}
