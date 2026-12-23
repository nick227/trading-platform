const when = (iso) => (iso ? new Date(iso).toLocaleString([], { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' }) : 'never')

function feedLabel(feed) {
  if (!feed?.status) return 'No feed check yet'
  if (feed.status === 'failed' || feed.result === 'fail') return `Failed · ${when(feed.at)}`
  if (feed.stale) return `Stale · ${when(feed.at)}`
  return `${feed.status} · ${when(feed.at)}`
}

function brokerLabel(broker) {
  if (!broker?.connected) return 'Not connected'
  if (broker.lastError || broker.syncStatus === 'error') return `Error · ${broker.lastError ?? broker.syncStatus}`
  if (broker.stale) return `Stale · last synced ${when(broker.lastSyncedAt)}`
  return `${broker.syncStatus ?? 'idle'} · last synced ${when(broker.lastSyncedAt)}`
}

function shadowLabel(shadow) {
  if (!shadow?.on) return 'Off'
  return shadow.lastSweepAt ? `On · last sweep ${when(shadow.lastSweepAt)}` : 'On'
}

/** Flat dark readout of recorded sync, feed, stop-alert and SHADOW state. */
export function SyncFeedHealthCard({ health, loading = false }) {
  const pending = loading ? 'Loading…' : 'Unavailable'
  const rows = [
    ['Feed health', health ? feedLabel(health.feed) : pending],
    ['Broker sync', health ? brokerLabel(health.broker) : pending],
    ['Missing-stop alerts', health ? String(health.missingStopCount ?? 0) : pending],
    ['SHADOW execution', health ? shadowLabel(health.shadow) : pending],
  ]
  return (
    <section className="cd-health-card" aria-label="Sync and feed health" data-testid="sync-feed-health">
      <h2 className="cd-health-card-title">Sync & feed health</h2>
      <dl className="cd-health-card-grid">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
