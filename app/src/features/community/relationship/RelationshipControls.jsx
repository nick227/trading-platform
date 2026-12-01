import { useState } from 'react'
import { syncPersonality, unsyncPersonality } from '../communityApi'

function SyncButton({ handle, synced, disabled, signedIn, onNeedAuth, onChange }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toggle = async () => {
    if (!signedIn) {
      onNeedAuth()
      return
    }
    setBusy(true)
    setError('')
    try {
      if (synced) await unsyncPersonality(handle)
      else await syncPersonality(handle, {})
      onChange(!synced)
    } catch (err) {
      setError(err.serverMessage || err.message || 'Sync could not be updated.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div data-testid="personality-sync">
      <button className={`tl-btn ${synced || disabled ? 'tl-btn--secondary' : 'tl-btn--primary'}`} type="button" data-testid="action-sync" disabled={disabled || busy} title={disabled ? 'Not broadcasting' : synced ? 'Stop syncing' : undefined} onClick={toggle}>
        {busy ? 'Saving…' : synced ? 'Synced' : 'Sync'}
      </button>
      {error && <p role="alert" className="tl-neg tl-small">{error}</p>}
    </div>
  )
}

/** Follow and Sync stay in the same place. Sync is unavailable until the profile is broadcasting. */
export default function RelationshipControls({ handle, following, synced, canFollow, showSync, syncDisabled, signedIn, followBusy, onFollow, onNeedAuth, onSynced }) {
  if (!canFollow && !showSync) return null
  return (
    <div className="tl-profile-relationships" data-testid="profile-relationships" aria-label="Profile actions">
      {canFollow && (
        <button type="button" className="tl-btn tl-btn--secondary" data-testid="action-follow" disabled={followBusy} onClick={onFollow}>
          {followBusy ? 'Saving…' : following ? 'Following' : 'Follow'}
        </button>
      )}
      {showSync && (
        <SyncButton handle={handle} synced={synced} disabled={syncDisabled} signedIn={signedIn} onNeedAuth={onNeedAuth} onChange={onSynced} />
      )}
    </div>
  )
}
