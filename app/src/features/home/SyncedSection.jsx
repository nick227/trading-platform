import { useState } from 'react'
import { unsyncPersonality } from '../community/communityApi'
import ManagementRow from '../community/relationship/ManagementRow'
import StatusMark, { syncStatus } from '../community/relationship/StatusMark'
import { profilePath } from '../community/paths'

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
    return `${sync.pendingOrders} synced ${sync.pendingOrders === 1 ? 'order' : 'orders'} queued for next eligible open.`
  }
  if (sync.latestEvaluation?.humanSummary) {
    return `Last check (${sync.latestEvaluation.session}): ${sync.latestEvaluation.humanSummary}`
  }
  if (sync.latestRefusal?.reason) {
    return `Last synced order declined (${sync.latestRefusal.reason}).`
  }
  if (sync.simulationStatus === 'simulated' && sync.lastSession) {
    return `Last simulated session: ${sync.lastSession}.`
  }
  return 'Watching for the next confirmed paper fill.'
}

/** Paper-account participation in profiles that broadcast. */
export default function SyncedSection({ syncs, onUnsync }) {
  return (
    <section className="tl-section" id="synced" aria-labelledby="portfolio-synced-title">
      <h2 className="tl-section-title" id="portfolio-synced-title">Synced</h2>
      {syncs.length === 0
        ? <p className="tl-muted">No synced profiles.</p>
        : <div className="tl-studio-card tl-synced-list">
          {syncs.map(sync => {
            const status = syncStatus(sync)
            return (
              <ManagementRow
                key={sync.handle}
                title={sync.displayName || sync.handle}
                meta={
                  <>
                    <StatusMark kind={status.kind}>{status.label}</StatusMark>{' '}
                    <span>{syncDetail(sync)}</span>
                  </>
                }
                href={profilePath(sync.handle)}
                action={<Unsync handle={sync.handle} onDone={onUnsync} />}
              />
            )
          })}
        </div>}
    </section>
  )
}
