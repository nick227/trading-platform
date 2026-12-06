import { useState } from 'react'
import { unsyncPersonality } from '../community/communityApi'
import { Link } from 'react-router-dom'
import StatusMark, { syncStatus } from '../community/relationship/StatusMark'
import { profilePath } from '../community/paths'
import { sessionDate } from '../../ui/format'

function Unsync({ handle, onDone }) {
  const [busy, setBusy] = useState(false)
  const stop = async () => {
    setBusy(true)
    try {
      await unsyncPersonality(handle)
      onDone(handle)
    } finally {
      setBusy(false)
    }
  }
  return <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" disabled={busy} onClick={stop}>{busy ? 'Saving…' : 'Unsync'}</button>
}

function syncDetail(sync) {
  if (!sync.broadcasting || sync.simulationStatus === 'not_broadcasting') {
    return 'Broadcasting paused on this profile.'
  }
  if (sync.sourceBotEnabled === false || sync.simulationStatus === 'source_paused') {
    return 'Source program is paused.'
  }
  if ((sync.pendingOrders ?? 0) > 0) {
    return `${sync.pendingOrders} synced ${sync.pendingOrders === 1 ? 'order' : 'orders'} queued for the next open.`
  }
  if (sync.latestEvaluation?.humanSummary) {
    return `${sessionDate(sync.latestEvaluation.session)}: ${sync.latestEvaluation.humanSummary}`
  }
  if (sync.latestRefusal?.reason) {
    return `Last synced order declined (${String(sync.latestRefusal.reason).replaceAll('_', ' ')}).`
  }
  if (sync.simulationStatus === 'simulated' && sync.lastSession) {
    return `Last simulated session: ${sessionDate(sync.lastSession)}.`
  }
  return 'Watching for the next confirmed paper fill.'
}

/** Paper-account participation in profiles that broadcast: one row each, which fits a phone. */
export default function SyncedSection({ syncs, onUnsync }) {
  const rows = [...syncs].sort((a, b) => String(a.displayName || a.handle).localeCompare(String(b.displayName || b.handle)))
  return (
    <section className="tl-section" id="synced" aria-labelledby="portfolio-synced-title">
      <h2 className="tl-section-title" id="portfolio-synced-title">Synced</h2>
      {rows.length === 0 ? <p className="tl-meta">No synced profiles.</p> : (
        <ul className="tl-synced" data-testid="synced-list">
          {rows.map(sync => {
            const status = syncStatus(sync)
            return (
              <li key={sync.handle}>
                <div className="tl-synced__who">
                  <Link to={profilePath(sync.handle)}>{sync.displayName || sync.handle}</Link>
                  <StatusMark kind={status.kind}>{status.label}</StatusMark>
                </div>
                <p className="tl-meta">{syncDetail(sync)}</p>
                <Unsync handle={sync.handle} onDone={onUnsync} />
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
