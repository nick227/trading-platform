import { useState } from 'react'
import { syncPersonality, unsyncPersonality } from './communityApi'

export default function SyncPersonality({ handle, starter, synced }) {
  const [on, setOn] = useState(Boolean(synced))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const toggle = async () => {
    setBusy(true)
    setError('')
    try {
      if (on) {
        await unsyncPersonality(handle)
        setOn(false)
      } else {
        await syncPersonality(handle, {
          aggressiveness: starter.aggressiveness,
          riskTolerance: starter.riskTolerance
        })
        setOn(true)
      }
    } catch (err) {
      setError(err.serverMessage || err.message || 'Sync could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div data-testid="personality-sync">
      <button className="tl-btn" type="button" data-testid="action-sync" disabled={busy} onClick={toggle}>
        {busy ? 'Saving…' : on ? 'Unsync' : 'Sync'}
      </button>
      {error && <p role="alert" className="tl-neg tl-small">{error}</p>}
    </div>
  )
}
