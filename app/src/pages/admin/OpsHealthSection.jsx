import { useState } from 'react'
import { searchAdminUsers, setAdminUserStatus } from '../../api/shellClient.js'
import { StatusBadge } from '../../shell/ShellPrimitives.jsx'

export function OpsHealthSection({ workers, loading, onError }) {
  const [userQuery, setUserQuery] = useState('')
  const [users, setUsers] = useState([])
  const workerList = Array.isArray(workers) ? workers : workers?.list ?? []

  async function onSearchUsers(e) {
    e.preventDefault()
    onError(null)
    try {
      const res = await searchAdminUsers(userQuery.trim())
      setUsers(Array.isArray(res?.users) ? res.users : Array.isArray(res) ? res : [])
    } catch (err) {
      onError(err.message)
    }
  }

  async function onToggleUser(u) {
    const nextStatus = u.status === 'suspended' ? 'active' : 'suspended'
    onError(null)
    try {
      await setAdminUserStatus(u.id, nextStatus)
      setUsers((prev) => prev.map((row) => (row.id === u.id ? { ...row, status: nextStatus } : row)))
    } catch (err) {
      onError(err.message)
    }
  }

  return (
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
                  <td><StatusBadge state={u.status} /></td>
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
            {loading ? (
              <tr><td colSpan={4} className="cd-muted cd-small tabular-nums">Loading…</td></tr>
            ) : workerList.length === 0 ? (
              <tr><td colSpan={4} className="cd-muted cd-small">No worker heartbeat rows loaded.</td></tr>
            ) : (
              workerList.map((w) => (
                <tr key={w.id}>
                  <td className="tabular-nums">{w.id}</td>
                  <td className="cd-num">{w.queueLagMs ?? '—'}</td>
                  <td className="cd-num">{w.lastSeen ?? '—'}</td>
                  <td className="cd-num">
                    {w.lastWsOkAt ?? (typeof w.isActive === 'boolean' ? (w.isActive ? 'Active' : 'Stale') : '—')}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
