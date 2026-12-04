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

  const hint = on
    ? 'Broadcasting future settled paper fills; private balances stay private. You can pause at any time.'
    : 'Share future settled paper fills for one-click Sync. Private balances stay private; reversible anytime.'
  const button = (
    <button
      type="button"
      className={`tl-btn ${on ? 'tl-btn--secondary' : 'tl-btn--primary'}`}
      disabled={busy || (!on && !canStart)}
      title={hint}
      onClick={toggle}
    >
      {busy ? 'Saving…' : on ? 'Stop broadcasting' : 'Start broadcasting'}
    </button>
  )
  if (variant === 'inline') {
    return (
      <span data-testid="broadcast-control" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {button}
        {!canStart && !on && <span className="tl-meta">A paper portfolio is required.</span>}
        {error && <p role="alert">{error}</p>}
      </span>
    )
  }
  return (
    <section className="tl-card-shell" data-testid="broadcast-control">
      <StatusMark kind={status.kind}>{status.label}</StatusMark>
      <p className="tl-small tl-muted">{hint}</p>
      {!canStart && !on && <p className="tl-meta">A paper portfolio is required.</p>}
      {button}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
