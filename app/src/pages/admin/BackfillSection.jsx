import { retrySymbolBackfill } from '../../api/shellClient.js'

export function BackfillSection({ backfill, loading, onChanged, onMessage, onError }) {
  async function onRetry(symbol) {
    onError(null)
    try {
      await retrySymbolBackfill(symbol)
      onMessage(`Queued retry for ${symbol}.`)
      await onChanged()
    } catch (err) {
      onError(err.message)
    }
  }

  return (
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
            {loading ? (
              <tr><td colSpan={6} className="cd-muted cd-small tabular-nums">Loading…</td></tr>
            ) : backfill.rows.length === 0 ? (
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
                      <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => onRetry(row.symbol)}>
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
  )
}
