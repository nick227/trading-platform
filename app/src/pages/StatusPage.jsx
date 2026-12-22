import { getPublicStatus } from '../api/shellClient.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { PageHeader, StatusBadge, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { usePageTitle, useShellQuery } from '../shell/useShellHelpers.js'

const DEFAULT_COMPONENTS = [
  { name: 'Web App and API', state: 'Unavailable', note: 'Status endpoint not connected yet' },
  { name: 'Live Quote Stream (Beta IEX)', state: 'NO FEED', note: 'Live IEX stream (15s poll when delayed)' },
  { name: 'Morning Plan Ingest', state: 'Waiting', note: 'Scheduled pre-open ingest' },
  { name: 'Symbol Backfill Worker', state: 'Unavailable', note: '1-year 1-minute bar history worker' },
  { name: 'End-of-Day Official Check', state: 'Pending', note: 'Full-market SIP scoring after market close' },
]

export function StatusPage() {
  usePageTitle('Status')
  const { data, loading, error, reload } = useShellQuery(getPublicStatus)

  const session = data?.session ?? null
  const unavailable = Boolean(error && !data)
  const components = Array.isArray(data?.components) ? data.components : unavailable ? [] : DEFAULT_COMPONENTS
  const incidents = Array.isArray(data?.incidents) ? data.incidents : []

  return (
    <PublicLayout>
      <div className="cd-container-1120 cd-page-pad cd-stack-8">
        <PageHeader
          eyebrow="System status"
          title="Service and market session status"
          description="Public health overview for core feeds, scheduled jobs, and the US equity session. No user account data is shown here."
        />

        <section className="cd-session-banner" aria-label="Market session">
          <div className="cd-stack-2">
            <span className="cd-label-mono">US equity session (NYSE)</span>
            <span className="tabular-nums">
              {loading
                ? 'Loading…'
                : `${session?.date ?? '—'} · ${session?.state ?? 'Session state unavailable'}`}
            </span>
          </div>
          {!loading && session?.nextOpen && (
            <div className="cd-stack-2">
              <span className="cd-label-mono">Next open (ET)</span>
              <span className="tabular-nums">{session.nextOpen}</span>
            </div>
          )}
        </section>

        {error && (
          <div className="cd-stack-3">
            <FeedbackNote tone="amber" role="alert">
              Live status data could not be reached right now. Try again in a moment.
            </FeedbackNote>
            <div>
              <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => reload()}>
                Retry
              </button>
            </div>
          </div>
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
              {loading ? (
                <tr><td colSpan={3} className="cd-muted cd-small tabular-nums">Loading…</td></tr>
              ) : unavailable ? (
                <tr><td colSpan={3} className="cd-muted cd-small">Status details are unavailable until the status check succeeds.</td></tr>
              ) : (
                components.map((row) => (
                  <tr key={row.name}>
                    <td>{row.name}</td>
                    <td><StatusBadge state={row.state} /></td>
                    <td className="cd-muted cd-small">{row.note}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <section className="cd-stack-3" aria-labelledby="incidents-heading">
          <h2 id="incidents-heading" className="cd-section-title">Recent notices</h2>
          {loading ? (
            <p className="cd-muted cd-small tabular-nums">Loading…</p>
          ) : incidents.length === 0 ? (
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
