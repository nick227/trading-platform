import { useState } from 'react'
import { updateCommunityProfile } from '../communityApi'
import StatusMark, { broadcastStatus } from './StatusMark'
import '../list-detail.css'

/** The broadcaster turns sharing on or off. Stopping does not remove trades already recorded. */
export default function BroadcastControl({ profile, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const on = Boolean(profile.broadcasting)
  const status = broadcastStatus(on)
  const canStart = Boolean(profile.hasFeaturedPortfolio)

  const toggle = async () => {
    setBusy(true)
    setError('')
    try {
      await updateCommunityProfile(profile.id, { expectedRevision: profile.revision, broadcasting: !on })
      onSaved()
    } catch (err) {
      setError(err.serverMessage || err.message || 'Broadcasting could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="tl-studio-card tl-list-preview" data-testid="broadcast-control">
      <StatusMark kind={status.kind}>{status.label}</StatusMark>
      {!canStart && !on && <p className="tl-muted">A paper portfolio is required.</p>}
      <button type="button" className={`tl-btn tl-list-action ${on ? 'tl-btn--secondary' : 'tl-btn--primary'}`} disabled={busy || (!on && !canStart)} onClick={toggle}>
        {busy ? 'Saving…' : on ? 'Stop broadcasting' : 'Start broadcasting'}
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
