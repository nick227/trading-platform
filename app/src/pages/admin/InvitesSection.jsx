import { useState } from 'react'
import { createAdminInvite, revokeAdminInvite, approveWaitlistEntry } from '../../api/shellClient.js'

export function InvitesSection({ invites, waitlist, loading, onChanged, onMessage, onError }) {
  const [maxUses, setMaxUses] = useState('1')
  const [expiresAt, setExpiresAt] = useState('')
  const [note, setNote] = useState('')

  async function onCreateInvite(e) {
    e.preventDefault()
    onMessage(null)
    onError(null)
    try {
      await createAdminInvite({
        maxUses: Number(maxUses),
        expiresAt: expiresAt || null,
        note: note.trim() || null,
      })
      setNote('')
      onMessage('Invite code created.')
      await onChanged()
    } catch (err) {
      onError(err.message)
    }
  }

  async function onRevokeInvite(id) {
    onError(null)
    try {
      await revokeAdminInvite(id)
      await onChanged()
    } catch (err) {
      onError(err.message)
    }
  }

  async function onIssueWaitlist(id) {
    onError(null)
    try {
      await approveWaitlistEntry(id)
      onMessage('Invite issued for waitlist entry.')
      await onChanged()
    } catch (err) {
      onError(err.message)
    }
  }

  return (
    <section className="cd-section cd-stack-4" aria-labelledby="invites-heading">
      <h2 id="invites-heading" className="cd-section-title">Beta invites and waitlist</h2>
      <form className="cd-invite-form" onSubmit={onCreateInvite}>
        <label className="cd-field">
          <span className="cd-field-label">Max uses</span>
          <input type="number" min={1} max={100} className="cd-input tabular-nums" value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">Expires (optional)</span>
          <input type="date" className="cd-input tabular-nums" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </label>
        <label className="cd-field">
          <span className="cd-field-label">Cohort note</span>
          <input type="text" className="cd-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Week 1 cohort" />
        </label>
        <button type="submit" className="cd-btn cd-btn-primary">Create invite</button>
      </form>

      <div className="cd-table-wrap">
        <table className="cd-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Note</th>
              <th className="cd-num">Uses</th>
              <th>Expires</th>
              <th className="cd-num">Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={5} className="cd-muted cd-small tabular-nums">Loading…</td></tr>
            ) : invites.length === 0 ? (
              <tr><td colSpan={5} className="cd-muted cd-small">No invite codes loaded.</td></tr>
            ) : (
              invites.map((inv) => (
                <tr key={inv.id}>
                  <td className="tabular-nums">{inv.code}</td>
                  <td className="cd-muted">{inv.note ?? '—'}</td>
                  <td className="cd-num">{inv.usesCount} / {inv.maxUses}</td>
                  <td className="tabular-nums cd-muted">{inv.expiresAt ?? 'None'}</td>
                  <td className="cd-num">
                    {!inv.revokedAt && (
                      <button type="button" className="cd-btn cd-btn-danger cd-btn-sm" onClick={() => onRevokeInvite(inv.id)}>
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

      {!loading && waitlist.length > 0 && (
        <div className="cd-table-wrap">
          <table className="cd-table">
            <thead>
              <tr>
                <th>Waitlist email</th>
                <th>Broker</th>
                <th>Status</th>
                <th className="cd-num">Action</th>
              </tr>
            </thead>
            <tbody>
              {waitlist.map((w) => (
                <tr key={w.id}>
                  <td>{w.email}</td>
                  <td className="cd-muted">{w.primaryBroker ?? '—'}</td>
                  <td className="cd-mono cd-small">{w.status}</td>
                  <td className="cd-num">
                    {w.status === 'waiting' && (
                      <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => onIssueWaitlist(w.id)}>
                        Issue invite
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
