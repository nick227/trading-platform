import { useState } from 'react'
import { unsyncPersonality } from '../community/communityApi'
import ManagementRow from '../community/relationship/ManagementRow'

function statusText(sync) {
  if (sync.broadcasting === false || sync.simulationStatus === 'not_broadcasting') return 'Not broadcasting'
  if (sync.simulationStatus === 'simulated') return sync.lastSession ? `Mirroring · last paper trade ${sync.lastSession}` : 'Mirroring'
  return 'Waiting for their next paper trade'
}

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

/** Portfolio management for broadcasts the account participates in. */
export default function MirroringSection({ syncs, onUnsync }) {
  return (
    <section className="tl-section" id="following" aria-labelledby="portfolio-following-title">
      <h2 className="tl-section-title" id="portfolio-following-title">Mirroring</h2>
      {syncs.length === 0
        ? <p className="tl-muted">You are not following anyone. Sync a profile from Community when it is broadcasting.</p>
        : syncs.map(sync => (
          <ManagementRow
            key={sync.handle}
            title={sync.displayName || sync.handle}
            meta={statusText(sync)}
            href={`/u/${encodeURIComponent(sync.handle)}`}
            action={<Unsync handle={sync.handle} onDone={onUnsync} />}
          />
        ))}
    </section>
  )
}
