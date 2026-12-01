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
                meta={<StatusMark kind={status.kind}>{status.label}</StatusMark>}
                href={profilePath(sync.handle)}
                action={<Unsync handle={sync.handle} onDone={onUnsync} />}
              />
            )
          })}
        </div>}
    </section>
  )
}
