import { StatusBadge } from '../../shell/ShellPrimitives.jsx'

export function IexSlotsSection({ iex, loading }) {
  return (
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
            {loading ? (
              <tr><td colSpan={5} className="cd-muted cd-small tabular-nums">Loading…</td></tr>
            ) : iex.symbols.length === 0 ? (
              <tr><td colSpan={5} className="cd-muted cd-small">No stream allocation rows loaded.</td></tr>
            ) : (
              iex.symbols.map((row) => (
                <tr key={row.symbol}>
                  <td className="tabular-nums">{row.symbol}</td>
                  <td className="cd-mono cd-small">{row.tier}</td>
                  <td className="cd-muted cd-small">{row.priorityReason ?? '—'}</td>
                  <td><StatusBadge state={row.feedState ?? 'NO_FEED'} /></td>
                  <td className="cd-num">{row.watcherCount ?? 0}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
