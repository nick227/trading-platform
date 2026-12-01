import { useState } from 'react'
import { syncPersonality, unsyncPersonality } from '../communityApi'

function SyncButton({ handle, synced, onChange }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toggle = async () => {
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
      <button className="tl-btn tl-btn--primary" type="button" data-testid="action-sync" disabled={busy} onClick={toggle}>
        {busy ? 'Saving…' : synced ? 'Unsync' : 'Sync'}
      </button>
      {error && <p role="alert" className="tl-neg tl-small">{error}</p>}
    </div>
  )
}

/** Follow and Sync. Save is not a relationship with a person. */
export default function RelationshipControls({ handle, following, synced, canFollow, canSync, followBusy, onFollow, onSynced }) {
  return (
    <div className="tl-profile-relationships" data-testid="profile-relationships" aria-label="Profile actions">
      {canFollow && (
        <button type="button" className="tl-btn tl-btn--secondary" data-testid="action-follow" disabled={followBusy} onClick={onFollow}>
          {followBusy ? 'Saving…' : following ? 'Following' : 'Follow'}
        </button>
      )}
      {canSync && <SyncButton handle={handle} synced={synced} onChange={onSynced} />}
    </div>
  )
}
