import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { deleteAccount } from '../../api/shellClient.js'
import { useShellAuth } from '../../shell/shellAuthContext.js'

export function DeleteAccountSection({ twoFactorEnabled }) {
  const { user, logout } = useShellAuth()
  const navigate = useNavigate()
  const [deleteEmail, setDeleteEmail] = useState('')
  const [deletePw, setDeletePw] = useState('')
  const [deleteTotp, setDeleteTotp] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function onDeleteAccount(e) {
    e.preventDefault()
    setError(null)
    if (deleteEmail.trim().toLowerCase() !== String(user?.email ?? '').toLowerCase()) {
      setError('Type your exact account email to confirm deletion.')
      return
    }
    setBusy(true)
    try {
      await deleteAccount({
        email: deleteEmail.trim(),
        password: deletePw,
        ...(twoFactorEnabled ? { code: deleteTotp.trim() } : {}),
      })
      await logout()
      navigate('/', { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="cd-danger-section cd-stack-4" aria-labelledby="delete-heading">
      <h2 id="delete-heading" className="cd-section-title">Delete account</h2>
      <p className="cd-small cd-muted">
        Deleting your account immediately revokes all sessions and broker connections, wipes stored tokens, and queues personal data removal (30-day backup purge window).
      </p>
      <form className="cd-stack-4" onSubmit={onDeleteAccount}>
        <label className="cd-field">
          <span className="cd-field-label">Type your email to confirm</span>
          <input type="email" className="cd-input" required value={deleteEmail} onChange={(e) => setDeleteEmail(e.target.value)} />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">Current password</span>
          <input type="password" className="cd-input" required value={deletePw} onChange={(e) => setDeletePw(e.target.value)} />
        </label>
        {twoFactorEnabled && (
          <label className="cd-field">
            <span className="cd-field-label">Authenticator or recovery code</span>
            <input type="text" className="cd-input cd-totp-input" required value={deleteTotp} onChange={(e) => setDeleteTotp(e.target.value)} />
          </label>
        )}
        {error && <p className="cd-field-error" role="alert">{error}</p>}
        <div>
          <button type="submit" className="cd-btn cd-btn-danger" disabled={busy}>
            {busy ? 'Deleting…' : 'Delete account permanently'}
          </button>
        </div>
      </form>
    </section>
  )
}
