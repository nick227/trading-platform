import { useState } from 'react'
import { changeAccountPassword } from '../../api/shellClient.js'
import { FeedbackNote } from '../../shell/ShellPrimitives.jsx'

export function PasswordSection() {
  const [currentPassword, setCurrentPassword] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)

  async function savePassword(e) {
    e.preventDefault()
    setMessage(null)
    setError(null)
    if (nextPassword.length < 12) {
      setError('Password must be at least 12 characters.')
      return
    }
    try {
      await changeAccountPassword(currentPassword, nextPassword)
      setCurrentPassword('')
      setNextPassword('')
      setMessage('Password updated. Other active sessions were signed out.')
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="cd-section cd-stack-4" aria-labelledby="password-heading">
      <h2 id="password-heading" className="cd-section-title">Password</h2>
      <form className="cd-stack-4" onSubmit={savePassword}>
        <label className="cd-field">
          <span className="cd-field-label">Current password</span>
          <input type="password" className="cd-input" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">New password</span>
          <input type="password" className="cd-input" autoComplete="new-password" minLength={12} value={nextPassword} onChange={(e) => setNextPassword(e.target.value)} required />
        </label>
        <FeedbackNote tone="green">{message}</FeedbackNote>
        {error && <p className="cd-field-error" role="alert">{error}</p>}
        <div>
          <button type="submit" className="cd-btn cd-btn-secondary">Update password</button>
        </div>
      </form>
    </section>
  )
}
