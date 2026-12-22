import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  updateProfile,
  changeAccountPassword,
  getTwoFactorStatus,
  startTwoFactorSetup,
  enableTwoFactor,
  disableTwoFactor,
  listSessions,
  revokeSession,
  revokeOtherSessions,
  requestAccountExport,
  deleteAccount,
} from '../api/shellClient.js'
import { useShellAuth } from '../shell/shellAuth.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'

export function SettingsAccountPage() {
  const { user, setShellUser, logout } = useShellAuth()
  const navigate = useNavigate()

  const [fullName, setFullName] = useState(user?.fullName ?? '')
  const [newEmail, setNewEmail] = useState(user?.email ?? '')
  const [profilePassword, setProfilePassword] = useState('')
  const [profileMsg, setProfileMsg] = useState(null)
  const [profileErr, setProfileErr] = useState(null)

  const [currentPassword, setCurrentPassword] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [pwMsg, setPwMsg] = useState(null)
  const [pwErr, setPwErr] = useState(null)

  const [twoFactorEnabled, setTwoFactorEnabled] = useState(Boolean(user?.twoFactorEnabled))
  const [setupData, setSetupData] = useState(null)
  const [totpCode, setTotpCode] = useState('')
  const [disablePw, setDisablePw] = useState('')
  const [recoveryCodes, setRecoveryCodes] = useState(null)
  const [tfaMsg, setTfaMsg] = useState(null)
  const [tfaErr, setTfaErr] = useState(null)

  const [sessions, setSessions] = useState([])
  const [sessionsErr, setSessionsErr] = useState(null)

  const [exportMsg, setExportMsg] = useState(null)
  const [exportErr, setExportErr] = useState(null)

  const [deleteEmail, setDeleteEmail] = useState('')
  const [deletePw, setDeletePw] = useState('')
  const [deleteTotp, setDeleteTotp] = useState('')
  const [deleteErr, setDeleteErr] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    listSessions()
      .then((res) => { if (active) setSessions(Array.isArray(res?.sessions) ? res.sessions : Array.isArray(res) ? res : []) })
      .catch((err) => { if (active) setSessionsErr(err.message) })
    getTwoFactorStatus()
      .then((res) => { if (active && typeof res?.enabled === 'boolean') setTwoFactorEnabled(res.enabled) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  async function saveProfile(e) {
    e.preventDefault()
    setProfileMsg(null)
    setProfileErr(null)
    try {
      const payload = { fullName: fullName.trim() }
      if (newEmail.trim() && newEmail.trim() !== user?.email) {
        payload.email = newEmail.trim()
        payload.currentPassword = profilePassword
      }
      const updated = await updateProfile(payload)
      setShellUser({ ...(user ?? {}), ...(updated?.user ?? updated ?? { fullName: payload.fullName }) })
      setProfilePassword('')
      setProfileMsg(
        payload.email
          ? 'Profile updated. Open the verification link sent to your new email to complete the address change.'
          : 'Profile saved.'
      )
    } catch (err) {
      setProfileErr(err.message)
    }
  }

  async function savePassword(e) {
    e.preventDefault()
    setPwMsg(null)
    setPwErr(null)
    if (nextPassword.length < 12) {
      setPwErr('Password must be at least 12 characters.')
      return
    }
    try {
      await changeAccountPassword(currentPassword, nextPassword)
      setCurrentPassword('')
      setNextPassword('')
      setPwMsg('Password updated. Other active sessions were signed out.')
    } catch (err) {
      setPwErr(err.message)
    }
  }

  async function beginTwoFactor() {
    setTfaErr(null)
    setTfaMsg(null)
    try {
      const res = await startTwoFactorSetup()
      setSetupData(res)
    } catch (err) {
      setTfaErr(err.message)
    }
  }

  async function confirmTwoFactor(e) {
    e.preventDefault()
    setTfaErr(null)
    try {
      const res = await enableTwoFactor(totpCode.trim())
      setTwoFactorEnabled(true)
      setSetupData(null)
      setTotpCode('')
      setRecoveryCodes(res?.recoveryCodes ?? null)
      setTfaMsg('Two-factor authentication is enabled. Store these recovery codes safely.')
    } catch (err) {
      setTfaErr(err.message)
    }
  }

  async function turnOffTwoFactor(e) {
    e.preventDefault()
    setTfaErr(null)
    try {
      await disableTwoFactor({ currentPassword: disablePw, code: totpCode.trim() })
      setTwoFactorEnabled(false)
      setDisablePw('')
      setTotpCode('')
      setRecoveryCodes(null)
      setTfaMsg('Two-factor authentication is disabled.')
    } catch (err) {
      setTfaErr(err.message)
    }
  }

  async function onRevokeSession(id) {
    try {
      await revokeSession(id)
      setSessions((prev) => prev.filter((s) => s.id !== id))
    } catch (err) {
      setSessionsErr(err.message)
    }
  }

  async function onRevokeOthers() {
    try {
      await revokeOtherSessions()
      setSessions((prev) => prev.filter((s) => s.current))
    } catch (err) {
      setSessionsErr(err.message)
    }
  }

  async function onExport(format) {
    setExportMsg(null)
    setExportErr(null)
    try {
      const res = await requestAccountExport(format)
      setExportMsg(res?.message ?? `Export prepared (${format.toUpperCase()}). Rate-limited to one export per hour.`)
    } catch (err) {
      setExportErr(err.message)
    }
  }

  async function onDeleteAccount(e) {
    e.preventDefault()
    setDeleteErr(null)
    if (deleteEmail.trim().toLowerCase() !== String(user?.email ?? '').toLowerCase()) {
      setDeleteErr('Type your exact account email to confirm deletion.')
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
      setDeleteErr(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <header className="cd-stack-2">
          <p className="cd-label-mono">Settings</p>
          <h1 className="cd-page-title">Account</h1>
          <p className="cd-muted cd-small">Manage your profile, sign-in security, active sessions, and data controls.</p>
        </header>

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
            {profileMsg && <p className="cd-note cd-note-green">{profileMsg}</p>}
            {profileErr && <p className="cd-field-error" role="alert">{profileErr}</p>}
            <div>
              <button type="submit" className="cd-btn cd-btn-secondary">Save profile</button>
            </div>
          </form>
        </section>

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
            {pwMsg && <p className="cd-note cd-note-green">{pwMsg}</p>}
            {pwErr && <p className="cd-field-error" role="alert">{pwErr}</p>}
            <div>
              <button type="submit" className="cd-btn cd-btn-secondary">Update password</button>
            </div>
          </form>
        </section>

        <section className="cd-section cd-stack-4" aria-labelledby="tfa-heading">
          <div className="cd-row-between">
            <h2 id="tfa-heading" className="cd-section-title">Two-factor authentication</h2>
            <span className="cd-status">
              <span className={twoFactorEnabled ? 'cd-dot cd-dot-green' : 'cd-dot cd-dot-muted'} aria-hidden="true" />
              {twoFactorEnabled ? 'Enabled' : 'Off'}
            </span>
          </div>

          {!twoFactorEnabled && !setupData && (
            <div>
              <button type="button" className="cd-btn cd-btn-secondary" onClick={beginTwoFactor}>
                Set up authenticator app
              </button>
            </div>
          )}

          {setupData && (
            <form className="cd-stack-4" onSubmit={confirmTwoFactor}>
              <p className="cd-small cd-muted">
                Add this secret key to your authenticator app, then enter the 6-digit code shown.
              </p>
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
              {recoveryCodes.map((c) => (
                <span key={c}>{c}</span>
              ))}
            </div>
          )}

          {twoFactorEnabled && (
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

          {tfaMsg && <p className="cd-note cd-note-green">{tfaMsg}</p>}
          {tfaErr && <p className="cd-field-error" role="alert">{tfaErr}</p>}
        </section>

        <section className="cd-section cd-stack-4" aria-labelledby="sessions-heading">
          <div className="cd-row-between">
            <h2 id="sessions-heading" className="cd-section-title">Active sessions</h2>
            <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={onRevokeOthers}>
              Sign out other devices
            </button>
          </div>
          {sessionsErr && <p className="cd-field-error">{sessionsErr}</p>}
          <div className="cd-table-wrap">
            <table className="cd-table">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>IP</th>
                  <th className="cd-num">Last active</th>
                  <th className="cd-num">Action</th>
                </tr>
              </thead>
              <tbody>
                {sessions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="cd-muted cd-small">No active session records available.</td>
                  </tr>
                ) : (
                  sessions.map((s) => (
                    <tr key={s.id}>
                      <td>
                        {s.device ?? s.userAgent ?? 'Browser session'}{' '}
                        {s.current && <span className="cd-tag">Current</span>}
                      </td>
                      <td className="cd-muted tabular-nums">{s.ipAddress ?? '—'}</td>
                      <td className="cd-num">{s.lastSeenAt ?? '—'}</td>
                      <td className="cd-num">
                        {!s.current && (
                          <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" onClick={() => onRevokeSession(s.id)}>
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="cd-section cd-stack-4" aria-labelledby="export-heading">
          <h2 id="export-heading" className="cd-section-title">Export your data</h2>
          <p className="cd-small cd-muted">
            Download your profile, settings, watchlist, calendar events, version history, fills, daily reports, and AI turns. Passwords, 2FA secrets, and broker tokens are never included.
          </p>
          <div className="cd-row">
            <button type="button" className="cd-btn cd-btn-secondary" onClick={() => onExport('json')}>
              Export JSON
            </button>
            <button type="button" className="cd-btn cd-btn-secondary" onClick={() => onExport('csv')}>
              Export CSV (fills and reports)
            </button>
          </div>
          {exportMsg && <p className="cd-note cd-note-green">{exportMsg}</p>}
          {exportErr && <p className="cd-field-error" role="alert">{exportErr}</p>}
        </section>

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
            {deleteErr && <p className="cd-field-error" role="alert">{deleteErr}</p>}
            <div>
              <button type="submit" className="cd-btn cd-btn-danger" disabled={busy}>
                {busy ? 'Deleting…' : 'Delete account permanently'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </SettingsLayout>
  )
}
