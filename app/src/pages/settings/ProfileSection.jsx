import { useState } from 'react'
import { updateProfile } from '../../api/shellClient.js'
import { useShellAuth } from '../../shell/shellAuthContext.js'
import { FeedbackNote } from '../../shell/ShellPrimitives.jsx'

export function ProfileSection() {
  const { user, setShellUser } = useShellAuth()
  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [newEmail, setNewEmail] = useState(user?.email ?? '')
  const [profilePassword, setProfilePassword] = useState('')
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)

  async function saveProfile(e) {
    e.preventDefault()
    setMessage(null)
    setError(null)
    try {
      const payload = { fullName: fullName.trim() }
      if (newEmail.trim() && newEmail.trim() !== user?.email) {
        payload.email = newEmail.trim()
        payload.currentPassword = profilePassword
      }
      const updated = await updateProfile(payload)
      setShellUser({ ...(user ?? {}), ...(updated?.user ?? updated ?? { fullName: payload.fullName }) })
      setProfilePassword('')
      setMessage(
        payload.email
          ? 'Profile updated. Open the verification link sent to your new email to complete the address change.'
          : 'Profile saved.'
      )
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="cd-section cd-stack-4" aria-labelledby="profile-heading">
      <h2 id="profile-heading" className="cd-section-title">Profile and email</h2>
      <form className="cd-stack-4" onSubmit={saveProfile}>
        <label className="cd-field">
          <span className="cd-field-label">Full name</span>
          <input type="text" className="cd-input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">Email</span>
          <input type="email" className="cd-input" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
          <span className="cd-field-hint">Changing your email requires verification before the old address is replaced.</span>
        </label>
        {newEmail.trim() !== (user?.email ?? '') && (
          <label className="cd-field">
            <span className="cd-field-label">Current password (required for email change)</span>
            <input type="password" className="cd-input" value={profilePassword} onChange={(e) => setProfilePassword(e.target.value)} required />
          </label>
        )}
        <FeedbackNote tone="green">{message}</FeedbackNote>
        {error && <p className="cd-field-error" role="alert">{error}</p>}
        <div>
          <button type="submit" className="cd-btn cd-btn-secondary">Save profile</button>
        </div>
      </form>
    </section>
  )
}
