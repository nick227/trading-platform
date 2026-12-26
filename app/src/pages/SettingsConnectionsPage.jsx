import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  listConnections,
  startConnectionOAuth,
  selectConnectionAccount,
  syncConnectionNow,
  revokeConnection,
  connectAlpacaKeys,
} from '../api/shellClient.js'
import { usePageTitle, useShellQuery } from '../shell/useShellHelpers.js'
import { PageHeader, StatusBadge, FeedbackNote } from '../shell/ShellPrimitives.jsx'
import { SettingsLayout } from '../shell/SettingsLayout.jsx'

const SCHWAB_PROVIDER = {
  id: 'schwab',
  name: 'Charles Schwab',
  note: 'Real-money account. Read only: we import your buys, sells and positions. Schwab asks you to sign in again every 7 days.',
}

const ENV_LABEL = { alpaca_paper: 'Paper', alpaca_live: 'Live (read-only, allowlisted)' }
const SYNC_STATE = {
  idle: ['Waiting for first sync', 'muted'],
  syncing: ['Syncing…', 'muted'],
  ok: ['Synced', 'green'],
  pending_account: ['Select account', 'amber'],
  error: ['Sync error', 'red'],
  legacy: ['Connected before sync — reconnect to start', 'amber'],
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
          <strong>Alpaca Paper</strong>
          <StatusBadge state={conns.length ? 'Connected' : 'Not connected'} tone={conns.length ? 'green' : 'muted'} />
        </div>
        <p className="cd-small cd-muted">Paper account: practice money, no real orders. We import your buys, sells and positions about once a minute while the market is open. Your keys are stored encrypted and only used to read.</p>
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
  schwab_not_allowed: 'Schwab OAuth is restricted to allowlisted accounts in this environment.',
  token_exchange_failed: 'Could not complete token exchange with Schwab. Please try again.',
  account_lookup_failed: 'Schwab denied read access to the account.',
  no_schwab_account: 'No Schwab trading accounts were found for that login.',
  broker_unreachable: 'Could not reach Schwab to verify the account. Please try again.',
}

function SchwabAccountPicker({ conn, busy, onSelect }) {
  const accounts = Array.isArray(conn?.accounts) ? conn.accounts : []
  const [selectedHash, setSelectedHash] = useState(() => conn?.accountHash ?? accounts[0]?.hashValue ?? '')
  if (!accounts.length) return null
  if (conn.needsAccountSelection) {
    return (
      <form
        className="cd-stack-3"
        aria-label="Choose Schwab account"
        onSubmit={(e) => {
          e.preventDefault()
          if (selectedHash) onSelect(conn, selectedHash)
        }}
      >
        <p className="cd-small">Choose which Schwab account CadenceDesk should sync:</p>
        <div className="cd-stack-2">
          {accounts.map((a) => (
            <label key={a.hashValue} className="cd-row">
              <input
                type="radio"
                name={`schwab-account-${conn.id}`}
                value={a.hashValue}
                checked={selectedHash === a.hashValue}
                onChange={() => setSelectedHash(a.hashValue)}
              />
              <span>{a.label}</span>
            </label>
          ))}
        </div>
        <div>
          <button type="submit" className="cd-btn cd-btn-primary cd-btn-sm" disabled={busy || !selectedHash}>
            {busy ? 'Saving…' : 'Use selected account'}
          </button>
        </div>
      </form>
    )
  }
  if (accounts.length <= 1) return null
  return (
    <div className="cd-row-wrap">
      <label className="cd-row">
        <span className="cd-small cd-muted">Account</span>
        <select
          className="cd-input"
          aria-label="Switch Schwab account"
          value={selectedHash}
          onChange={(e) => setSelectedHash(e.target.value)}
        >
          {accounts.map((a) => (
            <option key={a.hashValue} value={a.hashValue}>{a.label}</option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="cd-btn cd-btn-secondary cd-btn-sm"
        disabled={busy || !selectedHash || selectedHash === conn.accountHash}
        onClick={() => onSelect(conn, selectedHash)}
      >
        Switch
      </button>
    </div>
  )
}

export function SettingsConnectionsPage() {
  usePageTitle('Connections')
  const [searchParams, setSearchParams] = useSearchParams()
  const { data, loading, error: loadError, reload, setData } = useShellQuery(listConnections)
  const initialSchwabStatus = searchParams.get('schwab')
  const initialSchwabReason = searchParams.get('reason') ?? ''
  const [message, setMessage] = useState(() => (
    initialSchwabStatus === 'connected'
      ? 'Schwab connected for read-only fill sync.'
      : initialSchwabStatus === 'select_account'
        ? 'Schwab authorized — pick which trading account CadenceDesk should sync.'
        : null
  ))
  const [error, setError] = useState(() => (initialSchwabStatus === 'error'
    ? (SCHWAB_OAUTH_ERROR[initialSchwabReason] ?? `Schwab connection could not be completed${initialSchwabReason ? ` (${initialSchwabReason})` : ''}.`)
    : null))
  const [busyId, setBusyId] = useState(null)

  useEffect(() => {
    if (!searchParams.get('schwab')) return
    const next = new URLSearchParams(searchParams)
    next.delete('schwab')
    next.delete('reason')
    next.delete('connectionId')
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

  async function onSelectAccount(conn, accountHash) {
    setBusyId(conn.id)
    setMessage(null)
    setError(null)
    try {
      const res = await selectConnectionAccount(conn.id, accountHash)
      if (res?.connections) setData(res)
      else await reload()
      const chosen = (res?.connections ?? []).find((c) => c.id === conn.id)
      setMessage(`Schwab syncing ${chosen?.accountLabel ?? 'selected account'}.`)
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
    const needsAccount = Boolean(conn?.needsAccountSelection)
    const expiring = conn?.provider === 'schwab' && isExpiringSoon(conn.refreshExpiresAt)
    const syncMeta = conn?.sync ?? null
    const [syncLabel, syncTone] = syncMeta ? (SYNC_STATE[syncMeta.status] ?? SYNC_STATE.idle) : [null, null]
    return (
      <div key={provider.id} className="cd-connection-row">
        <div className="cd-stack-2">
          <div className="cd-row">
            <strong>{provider.name}</strong>
            <StatusBadge
              state={loading ? 'Loading…' : loadError && !data ? 'Unavailable' : needsAccount ? 'Select account' : conn ? 'Connected' : 'Not connected'}
              tone={loading ? 'muted' : loadError && !data ? 'red' : needsAccount ? 'amber' : conn ? 'green' : 'muted'}
            />
            {conn?.accountLabel && !needsAccount && (
              <StatusBadge state={conn.accountLabel} tone="muted" />
            )}
          </div>
          <p className="cd-small cd-muted">{provider.note}</p>
          {!loading && !conn && provider.id === 'schwab' && !enabled && (
            <p className="cd-small cd-muted">Schwab sign-in isn’t available yet.</p>
          )}
          {conn?.accountLabel && !needsAccount && (
            <p className="cd-small">Active account: <strong>{conn.accountLabel}</strong></p>
          )}
          {syncMeta && !needsAccount && (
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
          {conn?.provider === 'schwab' && (
            <SchwabAccountPicker conn={conn} busy={busyId === conn.id} onSelect={onSelectAccount} />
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
              {allowSync && !needsAccount && (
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
          ) : (provider.id !== 'schwab' || enabled) && (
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
        <PageHeader title="Broker" containerClassName="cd-stack-2"
          description="Connect a broker so your buys and sells appear on the desk without typing them in. We never place, change or cancel orders." />

        <FeedbackNote tone="green" role="status">{message}</FeedbackNote>
        {(error || loadError) && (
          <div className="cd-stack-3">
            <FeedbackNote tone="red" role="alert">{error || loadError}</FeedbackNote>
            {loadError && !data && (
              <div><button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={() => reload()}>Retry</button></div>
            )}
          </div>
        )}

        <section className="cd-stack-2" aria-label="Brokers">
          {!loading && data && <AlpacaKeySync connections={connections} environments={keyEnvironments} busyId={busyId} onSync={onSync} onRevoke={onRevoke}
            onConnected={(res) => (res?.connections ? setData(res) : reload())} setError={setError} setMessage={setMessage} />}
          {renderProvider(SCHWAB_PROVIDER, true)}
        </section>
      </div>
    </SettingsLayout>
  )
}
