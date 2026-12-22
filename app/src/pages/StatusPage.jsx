import { useEffect, useState } from 'react'
import { getPublicStatus } from '../api/shellClient.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'

function dotClass(state) {
  const s = String(state || '').toUpperCase()
  if (['OPERATIONAL', 'LIVE', 'READY', 'HEALTHY', 'COMPLETED'].some((k) => s.includes(k))) return 'cd-dot cd-dot-green'
  if (['DEGRADED', 'DELAYED', 'STALE', 'WAITING', 'SLOW', 'PENDING'].some((k) => s.includes(k))) return 'cd-dot cd-dot-amber'
  if (['DOWN', 'NO FEED', 'NO_FEED', 'FAILED', 'OFFLINE'].some((k) => s.includes(k))) return 'cd-dot cd-dot-red'
  return 'cd-dot cd-dot-muted'
}

const DEFAULT_COMPONENTS = [
  { name: 'Web App and API', state: 'Unavailable', note: 'Status endpoint not connected yet' },
  { name: 'Live Quote Stream (Beta IEX)', state: 'NO FEED', note: 'Aggregate stream state' },
  { name: 'Morning Plan Ingest', state: 'Waiting', note: 'Scheduled pre-open job' },
  { name: 'Symbol Backfill Worker', state: 'Unavailable', note: 'Worker heartbeat' },
  { name: 'End-of-Day Official Check', state: 'Pending', note: 'Full-market SIP scoring after close' },
]

export function StatusPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    getPublicStatus()
      .then((res) => { if (active) setData(res) })
      .catch((err) => { if (active) setError(err.message) })
    return () => { active = false }
  }, [])

  const session = data?.session ?? null
  const components = Array.isArray(data?.components) ? data.components : DEFAULT_COMPONENTS
  const incidents = Array.isArray(data?.incidents) ? data.incidents : []

  return (
    <PublicLayout>
      <div className="cd-container-1120 cd-page-pad cd-stack-8">
        <header className="cd-container-640 cd-stack-3">
          <p className="cd-label-mono">System status</p>
          <h1 className="cd-page-title">Service and market session status</h1>
          <p className="cd-muted">
            Public health overview for core feeds, scheduled jobs, and the US equity session. No user account data is shown here.
          </p>
        </header>

        <section className="cd-session-banner" aria-label="Market session">
          <div className="cd-stack-2">
            <span className="cd-label-mono">XNYS session</span>
            <span className="tabular-nums">
              {session?.date ?? '—'} · {session?.state ?? 'Session state unavailable'}
            </span>
          </div>
          {session?.nextOpen && (
            <div className="cd-stack-2">
              <span className="cd-label-mono">Next open (ET)</span>
              <span className="tabular-nums">{session.nextOpen}</span>
            </div>
          )}
        </section>

        {error && (
          <p className="cd-note cd-note-amber">
            Live status data could not be loaded right now ({error}). Showing default placeholders.
          </p>
        )}

        <div className="cd-table-wrap">
          <table className="cd-table">
            <thead>
              <tr>
                <th>Component</th>
                <th>State</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {components.map((row) => (
                <tr key={row.name}>
                  <td>{row.name}</td>
                  <td>
                    <span className="cd-status">
                      <span className={dotClass(row.state)} aria-hidden="true" />
                      {row.state}
                    </span>
                  </td>
                  <td className="cd-muted cd-small">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section className="cd-stack-3" aria-labelledby="incidents-heading">
          <h2 id="incidents-heading" className="cd-section-title">Recent notices</h2>
          {incidents.length === 0 ? (
            <p className="cd-muted cd-small">No active incidents.</p>
          ) : (
            <ul className="cd-list-plain cd-small">
              {incidents.map((item) => (
                <li key={item.id ?? item.title} className="cd-row-between">
                  <span>{item.title}</span>
                  <span className="cd-muted tabular-nums">{item.at}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </PublicLayout>
  )
}
