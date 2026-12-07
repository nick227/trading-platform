import { fetchAdminMarketDataHealth } from '../../../api/adminClient'
import { useResource } from '../../../data/useResource'
import { formatDateTime } from '../adminShared'

const LISTS = ['missing', 'stale', 'providerErrors', 'workers', 'missingHistory', 'missingResearch', 'symbols']

export default function MarketDataHealthPanel() {
  const res = useResource('admin/market-data/health', ({ signal }) => fetchAdminMarketDataHealth({ signal }).then((r) => r?.data ?? r), {
    scope: 'account',
    refreshMs: 60_000
  })
  // A partial answer shows as empty lists rather than taking the whole admin page down.
  const raw = res.data ?? null
  const health = raw && {
    ...raw,
    ...Object.fromEntries(LISTS.map(key => [key, Array.isArray(raw[key]) ? raw[key] : []])),
  }
  const error = res.error?.message ?? null
  return <section className="tl-admin-card" aria-label="Shared market data health">
    <h2>Shared market data</h2>
    {error && <p role="alert">Health unavailable: {error}</p>}
    {!health ? <p>Loading market data health…</p> : <>
      <p>{health.monitored} monitored · {health.missing.length} missing prices · {health.stale.length} stale or unverified · {health.providerErrors.length} update errors</p>
      <p>Last complete background update: {health.job?.lastSuccessAt ? formatDateTime(health.job.lastSuccessAt) : 'No successful update recorded'}</p>
      <p>Last attempt: {health.job?.lastStartedAt ? formatDateTime(health.job.lastStartedAt) : 'Not started'} · {health.workers.length} workers reporting</p>
      {health.job?.lastError && <p role="status">Background update: {health.job.lastError}</p>}
      {health.workers.map(worker => <p key={worker.id}>Worker {worker.id}: {worker.health?.marketData?.stream?.connected ? 'stream connected' : 'stream unavailable'}{worker.health?.marketData?.stream?.lastError ? ` · ${worker.health.marketData.stream.lastError}` : ''}{worker.health?.marketData?.lastError ? ` · persistence: ${worker.health.marketData.lastError}` : ''}</p>)}
      {health.job?.engineHealth && <p>Alpha Engine history schedule: {health.job.engineHealth.marketDataEnabled || health.job.engineHealth.researchLifecycleEnabled ? 'enabled' : 'disabled'} · Last run: {health.job.engineHealth.lastMarketDataRun?.state ?? 'not recorded'} · Live-universe schedule: {health.job.engineHealth.liveBarsEnabled ? 'enabled' : 'disabled'}</p>}
      <p>{health.missingHistory.length} missing required history · {health.missingResearch.length} missing required research profiles</p>
      <p>Price age includes market closures. A successful cache check does not make an old market observation fresh.</p>
      <details><summary>Monitored securities and coverage</summary>
        <div style={{ overflowX: 'auto' }}><table>
          <thead><tr><th>Symbol</th><th>Coverage reason</th><th>Price / freshness</th><th>Observed</th><th>Source</th><th>History through</th><th>Last successful check</th><th>Error</th></tr></thead>
          <tbody>{health.symbols.map(row => <tr key={row.ticker}>
            <td>{row.ticker}</td><td>{['core', 'holdings', 'programs', 'watchlists'].filter(k => row[k]).join(', ')}</td>
            <td>{row.quote?.price ?? 'Missing'} / {row.quote?.freshness ?? 'missing'}</td>
            <td>{row.quote?.observedAt ? formatDateTime(row.quote.observedAt) : 'Unknown'}</td>
            <td>{row.quote ? `${row.quote.source} / ${row.quote.feed}` : '—'}</td>
            <td>{row.historyThrough ? formatDateTime(row.historyThrough) : 'Missing'}</td>
            <td>{row.lastSuccessAt ? formatDateTime(row.lastSuccessAt) : 'Never'}</td><td>{row.lastError ?? row.providerHealth?.lastError ?? '—'}</td>
          </tr>)}</tbody>
        </table></div>
      </details>
    </>}
  </section>
}
