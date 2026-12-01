import { useState } from 'react'
import { updateCommunityProfile } from '../communityApi'
import StatusMark, { broadcastStatus } from './StatusMark'
import '../list-detail.css'

/** The broadcaster turns sharing on or off. Stopping does not remove trades already recorded. */
export default function BroadcastControl({ profile, onSaved, variant = 'card' }) {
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

  const button = (
    <button type="button" className={`tl-btn ${on ? 'tl-btn--secondary' : 'tl-btn--primary'}`} disabled={busy || (!on && !canStart)} onClick={toggle}>
      {busy ? 'Saving…' : on ? 'Stop broadcasting' : 'Start broadcasting'}
    </button>
  )
  if (variant === 'inline') {
    return (
      <span data-testid="broadcast-control">
        {button}
        {!canStart && !on && <p className="tl-meta">A paper portfolio is required.</p>}
        {error && <p role="alert">{error}</p>}
      </span>
    )
  }
  return (
    <section className="tl-card-shell" data-testid="broadcast-control">
      <StatusMark kind={status.kind}>{status.label}</StatusMark>
      {!canStart && !on && <p className="tl-meta">A paper portfolio is required.</p>}
      {button}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
