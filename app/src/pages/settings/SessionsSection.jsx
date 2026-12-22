import { useState } from 'react'
import { listSessions, revokeSession, revokeOtherSessions } from '../../api/shellClient.js'
import { useShellQuery } from '../../shell/useShellHelpers.js'

export function SessionsSection() {
  const { data, loading, error, reload, setData } = useShellQuery(listSessions)
  const [actionError, setActionError] = useState(null)
  const sessions = Array.isArray(data?.sessions) ? data.sessions : Array.isArray(data) ? data : []

  async function onRevoke(id) {
    setActionError(null)
    try {
      await revokeSession(id)
      setData((prev) => {
        const list = Array.isArray(prev?.sessions) ? prev.sessions : Array.isArray(prev) ? prev : []
        return { sessions: list.filter((s) => s.id !== id) }
      })
    } catch (err) {
      setActionError(err.message)
    }
  }

  async function onRevokeOthers() {
    setActionError(null)
    try {
      await revokeOtherSessions()
      setData((prev) => {
        const list = Array.isArray(prev?.sessions) ? prev.sessions : Array.isArray(prev) ? prev : []
        return { sessions: list.filter((s) => s.current) }
      })
    } catch (err) {
      setActionError(err.message)
    }
  }

  return (
    <section className="cd-section cd-stack-4" aria-labelledby="sessions-heading">
      <div className="cd-row-between">
        <h2 id="sessions-heading" className="cd-section-title">Active sessions</h2>
        <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={onRevokeOthers}>
          Sign out other devices
        </button>
      </div>
      {(actionError || error) && (
        <div className="cd-row-wrap">
          <p className="cd-field-error" role="alert">{actionError || error}</p>
          {error && !data && (
            <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => reload()}>Retry</button>
          )}
        </div>
      )}
      <div className="cd-table-wrap">
        <table className="cd-table">
          <thead>
            <tr>
              <th>Device</th>
              <th>IP</th>
              <th className="cd-num">Last active</th>
              <th className="cd-num">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} className="cd-muted cd-small tabular-nums">Loading…</td></tr>
            ) : sessions.length === 0 ? (
              <tr><td colSpan={4} className="cd-muted cd-small">No active session records available.</td></tr>
            ) : (
              sessions.map((s) => (
                <tr key={s.id}>
                  <td>
                    {s.device ?? s.userAgent ?? 'Browser session'}{' '}
                    {s.current && <span className="cd-tag">Current</span>}
                  </td>
                  <td className="cd-muted tabular-nums">{s.ipAddress ?? '—'}</td>
                  <td className="cd-num">{s.lastSeenAt ?? '—'}</td>
                  <td className="cd-num">
                    {!s.current && (
                      <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" onClick={() => onRevoke(s.id)}>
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
    </section>
  )
}
