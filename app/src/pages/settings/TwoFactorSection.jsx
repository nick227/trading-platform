import { useState } from 'react'
import { startTwoFactorSetup, enableTwoFactor, disableTwoFactor } from '../../api/shellClient.js'
import { StatusBadge, FeedbackNote } from '../../shell/ShellPrimitives.jsx'

export function TwoFactorSection({ enabled, onStatusChange }) {
  const [setupData, setSetupData] = useState(null)
  const [totpCode, setTotpCode] = useState('')
  const [disablePw, setDisablePw] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState(null)
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)

  async function beginTwoFactor() {
    setError(null)
    setMessage(null)
    try {
      setSetupData(await startTwoFactorSetup())
    } catch (err) {
      setError(err.message)
    }
  }

  async function confirmTwoFactor(e) {
    e.preventDefault()
    setError(null)
    try {
      const res = await enableTwoFactor(totpCode.trim())
      onStatusChange(true)
      setSetupData(null)
      setTotpCode('')
      setRecoveryCodes(res?.recoveryCodes ?? null)
      setMessage('Two-factor authentication is enabled. Store these recovery codes safely.')
    } catch (err) {
      setError(err.message)
    }
  }

  async function turnOffTwoFactor(e) {
    e.preventDefault()
    setError(null)
    try {
      await disableTwoFactor({ currentPassword: disablePw, code: totpCode.trim() })
      onStatusChange(false)
      setDisablePw('')
      setTotpCode('')
      setRecoveryCodes(null)
      setMessage('Two-factor authentication is disabled.')
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <section className="cd-section cd-stack-4" aria-labelledby="tfa-heading">
      <div className="cd-row-between">
        <h2 id="tfa-heading" className="cd-section-title">Two-factor authentication</h2>
        <StatusBadge state={enabled ? 'Enabled' : 'Off'} tone={enabled ? 'green' : 'muted'} />
      </div>

      {!enabled && !setupData && (
        <div>
          <button type="button" className="cd-btn cd-btn-secondary" onClick={beginTwoFactor}>
            Set up authenticator app
          </button>
        </div>
      )}

      {setupData && (
        <form className="cd-stack-4" onSubmit={confirmTwoFactor}>
          <p className="cd-small cd-muted">Add this secret key to your authenticator app, then enter the 6-digit code shown.</p>
          <p className="cd-note tabular-nums">{setupData.manualKey ?? setupData.secret}</p>
          <label className="cd-field">
            <span className="cd-field-label">6-digit code</span>
            <input type="text" className="cd-input cd-totp-input" required value={totpCode} onChange={(e) => setTotpCode(e.target.value)} />
          </label>
          <div className="cd-row">
            <button type="submit" className="cd-btn cd-btn-primary">Enable 2FA</button>
            <button type="button" className="cd-btn cd-btn-ghost" onClick={() => setSetupData(null)}>Cancel</button>
          </div>
        </form>
      )}

      {recoveryCodes && (
        <div className="cd-recovery-grid" aria-label="Recovery codes">
          {recoveryCodes.map((c) => <span key={c}>{c}</span>)}
        </div>
      )}

      {enabled && (
        <form className="cd-stack-4" onSubmit={turnOffTwoFactor}>
          <label className="cd-field">
            <span className="cd-field-label">Current password</span>
            <input type="password" className="cd-input" required value={disablePw} onChange={(e) => setDisablePw(e.target.value)} />
          </label>
          <label className="cd-field">
            <span className="cd-field-label">Authenticator or recovery code</span>
            <input type="text" className="cd-input cd-totp-input" required value={totpCode} onChange={(e) => setTotpCode(e.target.value)} />
          </label>
          <div>
            <button type="submit" className="cd-btn cd-btn-danger cd-btn-sm">Disable 2FA</button>
          </div>
        </form>
      )}

      <FeedbackNote tone="green">{message}</FeedbackNote>
      {error && <p className="cd-field-error" role="alert">{error}</p>}
    </section>
  )
}
