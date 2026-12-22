import { useState } from 'react'
import {
  listConnections,
  startConnectionOAuth,
  syncConnectionNow,
  revokeConnection,
} from '../api/shellClient.js'
import { usePageTitle, useShellQuery } from '../shell/useShellHelpers.js'
import { PageHeader, StatusBadge, FeedbackNote } from '../shell/ShellPrimitives.jsx'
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
  return new Date(iso).getTime() - Date.now() <= 48 * 60 * 60 * 1000
}

export function SettingsConnectionsPage() {
  usePageTitle('Connections')
  const { data, loading, error: loadError, reload, setData } = useShellQuery(listConnections)
  const [message, setMessage] = useState(null)
  const [error, setError] = useState(null)
  const [busyId, setBusyId] = useState(null)

  const connections = Array.isArray(data?.connections) ? data.connections : Array.isArray(data) ? data : []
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
      setData((prev) => {
        const list = Array.isArray(prev?.connections) ? prev.connections : Array.isArray(prev) ? prev : []
        return { connections: list.map((c) => (c.id === conn.id ? { ...c, status: 'disconnected' } : c)) }
      })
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
            <StatusBadge
              state={loading ? 'Loading…' : loadError && !data ? 'Unavailable' : conn ? 'Connected' : 'Not connected'}
              tone={loading ? 'muted' : loadError && !data ? 'red' : conn ? 'green' : 'muted'}
            />
          </div>
          <p className="cd-small cd-muted">{provider.note}</p>
          {expiring && (
            <FeedbackNote tone="amber">
              Schwab refresh token expires within 48 hours ({conn.refreshExpiresAt}). Reconnect to keep fill sync active.
            </FeedbackNote>
          )}
        </div>
        <div className="cd-row-wrap">
          {!loading && !(loadError && !data) && (conn ? (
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
          ))}
        </div>
      </div>
    )
  }

  return (
    <SettingsLayout>
      <div className="cd-stack-8">
        <PageHeader
          eyebrow="Settings"
          title="Connections"
          description="Optional per-user brokerage connections for isolated live quotes and read-only fill sync."
          containerClassName="cd-stack-2"
        />

        <div className="cd-note cd-stack-2">
          <p>Read-only access in version 1. No live brokerage orders can be placed, modified, or cancelled.</p>
          <p>We never see or store your broker password. OAuth tokens are encrypted at rest and isolated to your account.</p>
          <p>Quotes from your connection are never pooled or shared with other users.</p>
        </div>

        <FeedbackNote tone="green" role="status">{message}</FeedbackNote>
        {(error || loadError) && (
          <div className="cd-stack-3">
            <FeedbackNote tone="red" role="alert">{error || loadError}</FeedbackNote>
            {loadError && !data && (
              <div><button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => reload()}>Retry</button></div>
            )}
          </div>
        )}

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
