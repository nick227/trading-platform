import { useState } from 'react'
import { updateCommunityProfile } from './communityApi'

export default function ProfileOwnerFields({ profile, onSaved }) {
  const [displayName, setDisplayName] = useState(profile.displayName || '')
  const [headline, setHeadline] = useState(profile.headline || '')
  const [philosophy, setPhilosophy] = useState(profile.philosophy || '')
  const [visibility, setVisibility] = useState(profile.visibility || 'public')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const save = async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await updateCommunityProfile(profile.id, {
        expectedRevision: profile.revision,
        displayName,
        visibility,
        headline: headline || null,
        philosophy: philosophy || null
      })
      onSaved()
    } catch (err) {
      setError(err.serverMessage || err.message || 'The profile could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="tl-studio-form" onSubmit={save} data-testid="profile-inline-edit">
      <label className="tl-studio-field">Name
        <input value={displayName} onChange={event => setDisplayName(event.target.value)} required />
      </label>
      <label className="tl-studio-field">Headline
        <input value={headline} onChange={event => setHeadline(event.target.value)} />
      </label>
      <label className="tl-studio-field">Approach
        <textarea rows={4} value={philosophy} onChange={event => setPhilosophy(event.target.value)} />
      </label>
      <label className="tl-studio-field">Visibility
        <select value={visibility} onChange={event => setVisibility(event.target.value)}>
          <option value="public">Public</option>
          <option value="private">Private</option>
        </select>
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="tl-btn tl-btn--primary tl-btn--sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
    </form>
  )
}
