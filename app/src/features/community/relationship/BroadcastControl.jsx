import { useState } from 'react'
import { updateCommunityProfile } from '../communityApi'
import ActivityHistory from './ActivityHistory'

/** The broadcaster's opt-in. Followers and synced people stay separate audiences. */
export default function BroadcastControl({ profile, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const on = Boolean(profile.broadcasting)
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
    <div data-testid="broadcast-control">
      <p>{on
        ? 'You are broadcasting. Synced people receive your future paper trades on their own accounts.'
        : 'Broadcasting is off. Followers can see this profile. Sync stays unavailable until you turn broadcasting on.'}</p>
      {!canStart && !on && <p className="tl-muted">Add a paper portfolio to this profile before broadcasting.</p>}
      <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" disabled={busy || (!on && !canStart)} onClick={toggle}>
        {busy ? 'Saving…' : on ? 'Stop broadcasting' : 'Start broadcasting'}
      </button>
      {error && <p role="alert">{error}</p>}
      {on && <ActivityHistory items={profile.sharedActivity} empty="No paper trades have been shared yet." />}
    </div>
  )
}
