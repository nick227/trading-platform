import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  getMyMemberProfile,
  createMyMemberProfile,
  updateMyMemberProfile,
  updateMyMemberPrivacy,
} from '../../api/memberProfilesClient.js'
import {
  MemberProfilePrivacyPanel,
  DEFAULT_MEMBER_PRIVACY,
} from '../../v2/components/MemberProfilePrivacyPanel.jsx'

export function MemberProfileSettingsSection() {
  const [loading, setLoading] = useState(true)
  const [profile, setProfile] = useState(null)
  const [privacy, setPrivacy] = useState({ ...DEFAULT_MEMBER_PRIVACY })
  const [verification, setVerification] = useState(null)
  const [handleInput, setHandleInput] = useState('')
  const [displayNameInput, setDisplayNameInput] = useState('')
  const [headlineInput, setHeadlineInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedMessage, setSavedMessage] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true
    getMyMemberProfile()
      .then((res) => {
        if (!active) return
        const prof = res?.profile ?? null
        setProfile(prof)
        setVerification(res?.verification ?? null)
        if (prof) {
          setDisplayNameInput(prof.displayName ?? '')
          setHeadlineInput(prof.headline ?? '')
          setPrivacy({
            ...DEFAULT_MEMBER_PRIVACY,
            ...(res?.privacy ?? {}),
            visibility: prof.visibility === 'public' ? 'public' : 'private',
          })
        }
      })
      .catch(() => {
        if (active) setProfile(null)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  async function handleCreate(e) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    setSavedMessage(null)
    try {
      const res = await createMyMemberProfile({
        handle: handleInput.trim(),
        displayName: displayNameInput.trim(),
        headline: headlineInput.trim() || null,
      })
      const prof = res?.profile ?? null
      setProfile(prof)
      setPrivacy({
        ...DEFAULT_MEMBER_PRIVACY,
        ...(res?.privacy ?? {}),
        visibility: prof?.visibility === 'public' ? 'public' : 'private',
      })
      setSavedMessage('Member profile created (private by default).')
    } catch (err) {
      setError(err?.serverMessage ?? 'Could not create member profile.')
    } finally {
      setSaving(false)
    }
  }

  async function handleSavePrivacy(next) {
    setSaving(true)
    setError(null)
    setSavedMessage(null)
    try {
      const { visibility, ...privacyPayload } = next
      if (profile && visibility !== profile.visibility) {
        const updated = await updateMyMemberProfile({ visibility })
        if (updated?.profile) setProfile((prev) => ({ ...prev, ...updated.profile }))
      }
      const res = await updateMyMemberPrivacy(privacyPayload)
      setPrivacy({
        ...DEFAULT_MEMBER_PRIVACY,
        ...(res?.privacy ?? privacyPayload),
        visibility,
      })
      setSavedMessage('Privacy settings saved.')
    } catch (err) {
      setError(err?.serverMessage ?? 'Could not save privacy settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="cd-section cd-stack-4" aria-labelledby="member-profile-heading">
      <div className="cd-stack-2">
        <h2 id="member-profile-heading" className="cd-section-title">Public member profile</h2>
        <p className="cd-muted cd-small">
          Optional closed-only profile for sharing process discipline. Everything starts private.
        </p>
      </div>

      {loading && <p className="cd-muted cd-small">Loading member profile…</p>}

      {!loading && !profile && (
        <form className="cd-stack-4" onSubmit={handleCreate}>
          <label className="cd-field">
            <span className="cd-field-label">Handle</span>
            <input
              type="text"
              className="cd-input"
              placeholder="alex_day"
              value={handleInput}
              onChange={(e) => setHandleInput(e.target.value)}
              required
            />
          </label>
          <label className="cd-field">
            <span className="cd-field-label">Display name</span>
            <input
              type="text"
              className="cd-input"
              placeholder="Alex"
              value={displayNameInput}
              onChange={(e) => setDisplayNameInput(e.target.value)}
              required
            />
          </label>
          <label className="cd-field">
            <span className="cd-field-label">Short headline (optional)</span>
            <input
              type="text"
              className="cd-input"
              placeholder="Morning breakout setups, fixed risk."
              value={headlineInput}
              onChange={(e) => setHeadlineInput(e.target.value)}
            />
          </label>
          {error && <p className="cd-field-error" role="alert">{error}</p>}
          <div>
            <button type="submit" className="cd-btn cd-btn-secondary" disabled={saving}>
              {saving ? 'Creating…' : 'Create member profile'}
            </button>
          </div>
        </form>
      )}

      {!loading && profile && (
        <div className="cd-stack-4">
          <p className="cd-small cd-muted">
            Handle: <strong className="mp-mono">@{profile.handle}</strong> ·{' '}
            <Link to={`/profiles/${profile.handle}`}>Preview profile view</Link>
          </p>
          <MemberProfilePrivacyPanel
            value={privacy}
            verification={verification}
            onChange={setPrivacy}
            onSave={handleSavePrivacy}
            saving={saving}
            savedMessage={savedMessage}
            error={error}
          />
        </div>
      )}
    </section>
  )
}
