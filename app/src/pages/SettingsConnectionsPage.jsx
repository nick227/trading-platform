import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  listConnections,
  startConnectionOAuth,
  syncConnectionNow,
  revokeConnection,
  connectAlpacaKeys,
} from '../api/shellClient.js'
import { usePageTitle, useShellQuery } from '../shell/useShellHelpers.js'
import { PageHeader, StatusBadge, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'
import { SyncFeedHealthCard } from './settings/SyncFeedHealthCard.jsx'
import './settings/SyncFeedHealthCard.css'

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

const ENV_LABEL = { alpaca_paper: 'Paper', alpaca_live: 'Live (read-only, allowlisted)' }
const SYNC_STATE = {
  idle: ['Waiting for first sync', 'muted'], syncing: ['Syncing…', 'muted'], ok: ['Synced', 'green'],
  error: ['Sync error', 'red'], legacy: ['Connected before sync — reconnect to start', 'amber'],
}
const usd = (n) => (n == null ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }))
const when = (iso) => (iso ? new Date(iso).toLocaleString([], { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' }) : 'never')

/** Slice 1: read-only fill sync from Alpaca with the user's own API keys (paper only unless allowlisted). */
function AlpacaKeySync({ connections, environments, busyId, onSync, onRevoke, onConnected, setError, setMessage }) {
  const conns = connections.filter((c) => c.provider === 'alpaca' && c.kind === 'sync' && c.status === 'active')
  const [form, setForm] = useState({ apiKey: '', apiSecret: '', environment: environments[0] ?? 'alpaca_paper' })
  const [saving, setSaving] = useState(false)
  const [open, setOpen] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setSaving(true); setError(null); setMessage(null)
    try {
      const res = await connectAlpacaKeys(form)
      setForm((f) => ({ ...f, apiKey: '', apiSecret: '' }))
      setOpen(false)
      onConnected(res)
      setMessage('Alpaca connected. Fills sync within a minute during market hours, or click Refresh now.')
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="cd-connection-row cd-stack-3" data-testid="alpaca-key-sync">
      <div className="cd-stack-2">
        <div className="cd-row">
          <strong>Alpaca (API keys)</strong>
          <StatusBadge state={conns.length ? 'Connected' : 'Not connected'} tone={conns.length ? 'green' : 'muted'} />
        </div>
        <p className="cd-small cd-muted">Imports your fills, open positions and stop orders every 15–60 seconds while the market is open, plus one sweep before the open and one after the close. Paper accounts only for now.</p>
        <p className="cd-small cd-muted">Alpaca keys can also place orders. CadenceDesk only ever reads with them, and stores them encrypted.</p>
      </div>
      {conns.map((c) => {
        const [label, tone] = SYNC_STATE[c.sync?.status] ?? SYNC_STATE.idle
        return (
          <div key={c.id} className="cd-stack-2">
            <div className="cd-row-wrap">
              <span className="cd-small">{ENV_LABEL[c.environment] ?? c.environment}</span>
              <StatusBadge state={label} tone={tone} />
              <span className="cd-small cd-muted">Last synced {when(c.sync?.lastSyncedAt)}</span>
              {c.sync?.lastError && <span className="cd-small cd-muted">({c.sync.lastError})</span>}
            </div>
            {c.sync?.account && (
              <p className="cd-small">Equity <strong>{usd(c.sync.account.equity)}</strong> · Buying power <strong>{usd(c.sync.account.buyingPower)}</strong></p>
            )}
            <div className="cd-row-wrap">
              {c.sync?.status !== 'legacy' && (
                <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" disabled={busyId === c.id} onClick={() => onSync(c)}>Refresh now</button>
              )}
              <button type="button" className="cd-btn cd-btn-danger cd-btn-sm" disabled={busyId === c.id} onClick={() => onRevoke(c)}>Disconnect</button>
            </div>
          </div>
        )
      })}
      {!open ? (
        <div><button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => setOpen(true)}>{conns.length ? 'Replace keys' : 'Connect Alpaca paper'}</button></div>
      ) : (
        <form className="cd-stack-3" onSubmit={submit} aria-label="Connect Alpaca with API keys">
          <label className="cd-field">
            <span className="cd-field-label">API key ID</span>
            <input className="cd-input" autoComplete="off" spellCheck={false} value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value.trim() })} required />
          </label>
          <label className="cd-field">
            <span className="cd-field-label">Secret key</span>
            <input className="cd-input" type="password" autoComplete="off" value={form.apiSecret} onChange={(e) => setForm({ ...form, apiSecret: e.target.value.trim() })} required />
          </label>
          {environments.length > 1 && (
            <label className="cd-field">
              <span className="cd-field-label">Account</span>
              <select className="cd-input" value={form.environment} onChange={(e) => setForm({ ...form, environment: e.target.value })}>
                {environments.map((x) => <option key={x} value={x}>{ENV_LABEL[x] ?? x}</option>)}
              </select>
            </label>
          )}
          <div className="cd-row-wrap">
            <button type="submit" className="cd-btn cd-btn-primary cd-btn-sm" disabled={saving || !form.apiKey || !form.apiSecret}>{saving ? 'Checking keys…' : 'Connect'}</button>
            <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  )
}

function isExpiringSoon(iso) {
  if (!iso) return false
  return new Date(iso).getTime() - Date.now() <= 48 * 60 * 60 * 1000
}

const SCHWAB_OAUTH_ERROR = {
  invalid_state: 'Schwab sign-in session did not match. Please try connecting again.',
  expired_state: 'Schwab sign-in session expired. Please try connecting again.',
  invalid_code: 'Schwab did not return an authorization code.',
  schwab_not_configured: 'Schwab OAuth credentials are not configured in this environment.',
  token_exchange_failed: 'Could not complete token exchange with Schwab. Please try again.',
  account_lookup_failed: 'Schwab denied read access to the account.',
  no_schwab_account: 'No Schwab trading accounts were found for that login.',
  broker_unreachable: 'Could not reach Schwab to verify the account. Please try again.',
}

export function SettingsConnectionsPage() {
  usePageTitle('Connections')
  const [searchParams, setSearchParams] = useSearchParams()
  const { data, loading, error: loadError, reload, setData } = useShellQuery(listConnections)
  const initialSchwabStatus = searchParams.get('schwab')
  const initialSchwabReason = searchParams.get('reason') ?? ''
  const [message, setMessage] = useState(() => (initialSchwabStatus === 'connected' ? 'Schwab connected for read-only fill sync.' : null))
  const [error, setError] = useState(() => (initialSchwabStatus === 'error'
    ? (SCHWAB_OAUTH_ERROR[initialSchwabReason] ?? `Schwab connection could not be completed${initialSchwabReason ? ` (${initialSchwabReason})` : ''}.`)
    : null))
  const [busyId, setBusyId] = useState(null)

  useEffect(() => {
    if (!searchParams.get('schwab')) return
    const next = new URLSearchParams(searchParams)
    next.delete('schwab')
    next.delete('reason')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const connections = Array.isArray(data?.connections) ? data.connections : Array.isArray(data) ? data : []
  // Key-sync rows (Alpaca API keys) have their own card; the provider rows are the OAuth connections.
  const byProvider = (id) => connections.find((c) => c.provider === id && c.status === 'active' && !(c.provider === 'alpaca' && c.kind === 'sync'))
  const keyEnvironments = data?.keySync?.alpaca?.environments ?? ['alpaca_paper']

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
      const res = await syncConnectionNow(conn.id)
      if (res?.connection) {
        setData((prev) => ({ ...(prev ?? {}), connections: (prev?.connections ?? []).map((c) => (c.id === conn.id ? res.connection : c)) }))
      }
      if (res?.throttled) setMessage('Synced a moment ago — try again in a few seconds.')
      else if (res && res.ok === false) setError(`Sync failed (${res.error ?? 'unknown'}). Check your keys or try again.`)
      else setMessage(res?.imported ? `Imported ${res.imported} new fill${res.imported === 1 ? '' : 's'}.` : 'Up to date — no new fills.')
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
        return { ...(prev ?? {}), connections: list.map((c) => (c.id === conn.id ? { ...c, status: 'disconnected' } : c)) }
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
    const providerMeta = (data?.providers ?? []).find((p) => p.id === provider.id)
    const enabled = Boolean(providerMeta?.enabled)
    const expiring = conn?.provider === 'schwab' && isExpiringSoon(conn.refreshExpiresAt)
    const syncMeta = conn?.sync ?? null
    const [syncLabel, syncTone] = syncMeta ? (SYNC_STATE[syncMeta.status] ?? SYNC_STATE.idle) : [null, null]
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
          {!loading && !conn && provider.id === 'schwab' && !enabled && (
            <p className="cd-small cd-muted">Commercial OAuth credentials pending in this environment.</p>
          )}
          {syncMeta && (
            <div className="cd-stack-2">
              <div className="cd-row-wrap">
                <StatusBadge state={syncLabel} tone={syncTone} />
                <span className="cd-small cd-muted">Last synced {when(syncMeta.lastSyncedAt)}</span>
                {syncMeta.lastError && <span className="cd-small cd-muted">({syncMeta.lastError})</span>}
              </div>
              {syncMeta.account && (
                <p className="cd-small">Equity <strong>{usd(syncMeta.account.equity)}</strong> · Buying power <strong>{usd(syncMeta.account.buyingPower)}</strong></p>
              )}
            </div>
          )}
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
          <p>Read-only access in version 1. CadenceDesk places, modifies and cancels no orders.</p>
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

        <SyncFeedHealthCard health={data?.health} loading={loading} />

        <section className="cd-section cd-stack-2" aria-labelledby="quotes-heading">
          <h2 id="quotes-heading" className="cd-section-title">Live quotes (isolated per user)</h2>
          {QUOTE_PROVIDERS.map((p) => renderProvider(p, false))}
        </section>

        <section className="cd-section cd-stack-2" aria-labelledby="sync-heading">
          <h2 id="sync-heading" className="cd-section-title">Read-only fill sync</h2>
          {!loading && data && <AlpacaKeySync connections={connections} environments={keyEnvironments} busyId={busyId} onSync={onSync} onRevoke={onRevoke}
            onConnected={(res) => (res?.connections ? setData(res) : reload())} setError={setError} setMessage={setMessage} />}
          {SYNC_PROVIDERS.map((p) => renderProvider(p, true))}
        </section>
      </div>
    </SettingsLayout>
  )
}
