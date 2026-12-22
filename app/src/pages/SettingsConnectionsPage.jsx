import { useEffect, useState } from 'react'
import {
  listConnections,
  startConnectionOAuth,
  syncConnectionNow,
  revokeConnection,
} from '../api/shellClient.js'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'

const QUOTE_PROVIDERS = [
  {
    id: 'tradier',
    name: 'Tradier Partner OAuth',
    note: 'Primary beta path. Requires an active, funded Tradier account for isolated real-time US equity quotes.',
  },
  {
    id: 'alpaca',
    name: 'Alpaca OAuth',
    note: 'Alpaca allows one active data stream per account. Running another streaming app at the same time can disconnect quotes here.',
  },
]

const SYNC_PROVIDERS = [
  {
    id: 'snaptrade',
    name: 'SnapTrade (20+ retail brokers)',
    note: 'Read-only order and fill sync. Syncs daily, at session close, or when you click Refresh now.',
  },
  {
    id: 'schwab',
    name: 'Charles Schwab Commercial OAuth',
    note: 'Enabled after commercial approval. Refresh tokens expire every 7 days and require a quick reconnect.',
  },
]

function isExpiringSoon(iso) {
  if (!iso) return false
  const diff = new Date(iso).getTime() - Date.now()
  return diff <= 48 * 60 * 60 * 1000
}

export function SettingsConnectionsPage() {
  const [connections, setConnections] = useState([])
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)
  const [busyId, setBusyId] = useState(null)

  useEffect(() => {
    let active = true
    listConnections()
      .then((res) => { if (active) setConnections(Array.isArray(res?.connections) ? res.connections : Array.isArray(res) ? res : []) })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const byProvider = (id) => connections.find((c) => c.provider === id && c.status === 'active')

  async function onConnect(provider) {
    setBusyId(provider)
    setMessage(null)
    setError(null)
    try {
      const res = await startConnectionOAuth(provider)
      if (res?.authorizeUrl) window.location.assign(res.authorizeUrl)
      else setMessage(`${provider} OAuth is not active in this environment yet.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyId(null)
    }
  }

  async function onSync(conn) {
    setBusyId(conn.id)
    setMessage(null)
    setError(null)
    try {
      await syncConnectionNow(conn.id)
      setMessage(`Fill sync requested for ${conn.provider}.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyId(null)
    }
  }

  async function onRevoke(conn) {
    setBusyId(conn.id)
    setMessage(null)
    setError(null)
    try {
      await revokeConnection(conn.id)
      setConnections((prev) => prev.map((c) => (c.id === conn.id ? { ...c, status: 'disconnected' } : c)))
      setMessage(`Disconnected ${conn.provider}. Tokens cleared and live stream closed.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusyId(null)
    }
  }

  function renderProvider(provider, allowSync) {
    const conn = byProvider(provider.id)
    const expiring = conn?.provider === 'schwab' && isExpiringSoon(conn.refreshExpiresAt)
    return (
      <div key={provider.id} className="cd-connection-row">
        <div className="cd-stack-2">
          <div className="cd-row">
            <strong>{provider.name}</strong>
            <span className="cd-status">
              <span className={conn ? 'cd-dot cd-dot-green' : 'cd-dot cd-dot-muted'} aria-hidden="true" />
              {conn ? 'Connected' : 'Not connected'}
            </span>
          </div>
          <p className="cd-small cd-muted">{provider.note}</p>
          {expiring && (
            <p className="cd-note cd-note-amber">
              Schwab refresh token expires within 48 hours ({conn.refreshExpiresAt}). Reconnect to keep fill sync active.
            </p>
          )}
        </div>
        <div className="cd-row-wrap">
          {conn ? (
            <>
              {allowSync && (
                <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" disabled={busyId === conn.id} onClick={() => onSync(conn)}>
                  Refresh now
                </button>
              )}
              {expiring && (
                <button type="button" className="cd-btn cd-btn-primary cd-btn-sm" disabled={busyId === provider.id} onClick={() => onConnect(provider.id)}>
                  Reconnect
                </button>
              )}
              <button type="button" className="cd-btn cd-btn-danger cd-btn-sm" disabled={busyId === conn.id} onClick={() => onRevoke(conn)}>
                Revoke and disconnect
              </button>
            </>
          ) : (
            <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" disabled={busyId === provider.id} onClick={() => onConnect(provider.id)}>
              Connect
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <header className="cd-stack-2">
          <p className="cd-label-mono">Settings</p>
          <h1 className="cd-page-title">Connections</h1>
          <p className="cd-muted cd-small">
            Optional per-user brokerage connections for isolated live quotes and read-only fill sync.
          </p>
        </header>

        <div className="cd-note cd-stack-2">
          <p>Read-only access in version 1. No live brokerage orders can be placed, modified, or cancelled.</p>
          <p>We never see or store your broker password. OAuth tokens are encrypted at rest and isolated to your account.</p>
          <p>Quotes from your connection are never pooled or shared with other users.</p>
        </div>

        {message && <p className="cd-note cd-note-green" role="status">{message}</p>}
        {error && <p className="cd-field-error" role="alert">{error}</p>}

        <section className="cd-section cd-stack-2" aria-labelledby="quotes-heading">
          <h2 id="quotes-heading" className="cd-section-title">Live quotes (isolated per user)</h2>
          {QUOTE_PROVIDERS.map((p) => renderProvider(p, false))}
        </section>

        <section className="cd-section cd-stack-2" aria-labelledby="sync-heading">
          <h2 id="sync-heading" className="cd-section-title">Read-only fill sync</h2>
          {SYNC_PROVIDERS.map((p) => renderProvider(p, true))}
        </section>
      </div>
    </SettingsLayout>
  )
}
