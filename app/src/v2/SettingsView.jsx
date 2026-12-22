// Settings (L5): risk limits, display time zone, alerts and the desk watchlist. Plain copy; dollars first.
// While a session is active, a stricter limit applies now and a looser one starts at the next session's open.
import { useEffect, useState } from 'react'
import { capabilityLine, isLoading, TICKER_RE } from './watchlistCopy.js'
import { putV2 } from './api.js'
import { dollars } from './format.js'

const ZONE_NAMES = { 'America/New_York': 'Eastern (ET)', 'America/Chicago': 'Central (CT)', 'America/Denver': 'Mountain (MT)', 'America/Los_Angeles': 'Pacific (PT)' }
const FIELDS = [
  { key: 'riskPerTradeCents', label: 'Risk per trade', money: true, hint: 'The most one trade can lose at its get-out.' },
  { key: 'dailyLossLimitCents', label: 'Daily loss limit', money: true, hint: 'Fixed per session; new watch alerts lock once realized losses reach this limit.' },
  { key: 'maxTradesPerDay', label: 'Trades per day', unit: 'trades' },
  { key: 'maxConsecutiveLosses', label: 'Losses in a row before stopping', unit: 'losses' },
  { key: 'maxConcurrentPositions', label: 'Blocks watched at once', unit: 'blocks' },
  { key: 'cooldownMinutes', label: 'Cooldown after a loss', unit: 'minutes' },
  { key: 'closeOutMinutesBeforeClose', label: 'Close out before the bell', unit: 'minutes', hint: 'Windows end and open trades close this long before the closing bell (earlier on half days).' },
]
const LABEL = Object.fromEntries(FIELDS.map((f) => [f.key, f.label]))
const fmtValue = (k, v) => (FIELDS.find((f) => f.key === k)?.money ? dollars(v) : `${v}${FIELDS.find((f) => f.key === k)?.unit ? ` ${FIELDS.find((f) => f.key === k).unit}` : ''}`)
const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })
const toInput = (k, v) => (FIELDS.find((f) => f.key === k)?.money ? String(v / 100) : String(v))
const fromInput = (k, s) => (FIELDS.find((f) => f.key === k)?.money ? Math.round(Number(s) * 100) : Number(s))

function useSave() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const run = async (fn) => {
    setBusy(true); setError(null)
    try { return await fn() } catch (err) { setError(err?.message ?? 'Something went wrong — try again'); return null } finally { setBusy(false) }
  }
  return { busy, error, run }
}

/** The one-line result after saving risk limits. */
function riskResult(r, before) {
  const lines = []
  if (r.appliedNow.length) lines.push(`Updated for today — ${r.appliedNow.map((k) => `${LABEL[k].toLowerCase()} ${fmtValue(k, r.riskProfile[k])}`).join(', ')}.`)
  if (r.queuedForNextSession.length) {
    const when = dayName(r.pendingRiskChanges.effectiveSession)
    lines.push(`Starts ${when} at the open: ${r.queuedForNextSession.map((k) => `${LABEL[k].toLowerCase()} ${fmtValue(k, r.pendingRiskChanges.changes[k])}`).join(', ')}. Today’s active session remains at ${r.queuedForNextSession.map((k) => fmtValue(k, before[k])).join(', ')}.`)
  }
  return lines.join(' ') || 'Nothing changed.'
}

function RiskSection({ settings, onSaved }) {
  const rp = settings.riskProfile
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map((f) => [f.key, toInput(f.key, rp[f.key])])))
  const [msg, setMsg] = useState(null)
  const { busy, error, run } = useSave()
  const pending = settings.pendingRiskChanges
  const save = async (e) => {
    e.preventDefault()
    const changes = {}
    for (const f of FIELDS) { const v = fromInput(f.key, form[f.key]); if (v !== rp[f.key]) changes[f.key] = v }
    const r = await run(() => putV2('/v2/settings/risk', changes))
    if (r) { setMsg(riskResult(r, rp)); setForm(Object.fromEntries(FIELDS.map((f) => [f.key, toInput(f.key, r.riskProfile[f.key])]))); onSaved() }
  }
  const cancel = async () => {
    const r = await run(() => putV2('/v2/settings/risk', { cancelPending: true }))
    if (r) { setMsg('Queued change cancelled.'); onSaved() }
  }
  return (
    <section className="settings-card" aria-label="Risk limits">
      <h3>Risk limits</h3>
      <p className="muted small">{settings.sessionActive
        ? 'A session is active: stricter limits apply now; looser ones start at the next session’s open.'
        : 'No active session: changes apply now.'}</p>
      {pending && (
        <div className="settings-pending" role="status">
          <span>Starts {dayName(pending.effectiveSession)}: {Object.entries(pending.changes).map(([k, v]) => `${LABEL[k]} ${fmtValue(k, rp[k])} → ${fmtValue(k, v)}`).join(' · ')}</span>
          <button type="button" className="btn ghost small" disabled={busy} onClick={cancel}>Cancel change</button>
        </div>
      )}
      <form className="settings-form" onSubmit={save}>
        {FIELDS.map((f) => (
          <label key={f.key}>
            <span>{f.label}</span>
            <span className="settings-input">{f.money && <span className="muted">$</span>}
              <input inputMode="numeric" value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} aria-label={f.label} />
              {f.unit && <span className="muted small">{f.unit}</span>}</span>
            {f.hint && <small className="muted">{f.hint}</small>}
          </label>
        ))}
        {error && <p className="form-error" role="alert">{error}</p>}
        {msg && <p className="settings-msg" role="status">{msg}</p>}
        <div className="tray-form-actions"><button type="submit" className="btn primary small" disabled={busy}>Save limits</button></div>
      </form>
    </section>
  )
}

function DisplaySection({ settings, onSaved }) {
  const p = settings.preferences
  const { busy, error, run } = useSave()
  const save = async (changes) => { if (await run(() => putV2('/v2/settings/preferences', changes))) onSaved() }
  const zones = [...new Set([...settings.limits.curatedZones, p.displayTimezone])]
  return (
    <section className="settings-card" aria-label="Display and alerts">
      <h3>Display and alerts</h3>
      <label className="settings-row">
        <span>Show times in</span>
        <select value={p.displayTimezone} disabled={busy} onChange={(e) => save({ displayTimezone: e.target.value })} aria-label="Time zone">
          {zones.map((z) => <option key={z} value={z}>{ZONE_NAMES[z] ?? z}</option>)}
        </select>
      </label>
      <p className="muted tiny">Only the clock labels change. The market’s hours, half days and your daily reset always follow New York time.</p>
      <label className="settings-row">
        <span>Month calendar dots</span>
        <select value={p.defaultCalendarDots} disabled={busy} onChange={(e) => save({ defaultCalendarDots: e.target.value })} aria-label="Month calendar dots">
          <option value="process">Process — rules followed</option>
          <option value="pnl">P&amp;L — up or down</option>
        </select>
      </label>
      <label className="settings-row">
        <span>Archive untouched drafts after</span>
        <select value={p.draftArchiveAfterSessions ?? 3} disabled={busy} onChange={(e) => save({ draftArchiveAfterSessions: Number(e.target.value) })} aria-label="Archive drafts after">
          {[3, 4, 5].map((n) => <option key={n} value={n}>{n} trading sessions</option>)}
        </select>
      </label>
      <p className="muted tiny">Drafts you haven’t edited or carried over move to Archived drafts in the tray. Nothing is deleted; Restore brings one back.</p>
      <label className="settings-row check"><input type="checkbox" checked={p.soundEnabled} disabled={busy} onChange={(e) => save({ soundEnabled: e.target.checked })} /> Chime when an alert fires</label>
      <label className="settings-row check"><input type="checkbox" checked={p.browserNotifications} disabled={busy} onChange={(e) => save({ browserNotifications: e.target.checked })} /> Browser notification when an alert fires</label>
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  )
}

function WatchlistSection({ settings, onSaved }) {
  const { coreUniverse: core, maxWatchlistSymbols: max, streamEligible, newStocksPerDay } = settings.limits
  const caps = Object.fromEntries(settings.watchlist.map((w) => [w.symbol, w.capabilities]))
  const [list, setList] = useState(() => settings.watchlist.map((w) => w.symbol))
  const [draft, setDraft] = useState('')
  const [hint, setHint] = useState(null)
  const [msg, setMsg] = useState(null)
  const { busy, error, run } = useSave()
  const off = core.filter((s) => !list.includes(s))
  const loading = settings.watchlist.some((w) => isLoading(w.capabilities))
  // While a new stock's history loads, re-read settings so the progress line moves.
  useEffect(() => {
    if (!loading) return undefined
    const t = setInterval(onSaved, 5_000)
    return () => clearInterval(t)
  }, [loading, onSaved])
  const move = (i, d) => { const n = [...list]; [n[i], n[i + d]] = [n[i + d], n[i]]; setList(n) }
  const add = (raw) => {
    const sym = raw.trim().toUpperCase()
    if (!TICKER_RE.test(sym)) { setHint(`“${raw}” isn’t a ticker`); return }
    if (list.includes(sym)) { setHint(`${sym} is already on your list`); return }
    if (list.length >= max) { setHint(`At most ${max} tickers`); return }
    setList([...list, sym]); setDraft(''); setHint(null)
  }
  const save = async () => { if (await run(() => putV2('/v2/settings/watchlist', { symbols: list }))) { setMsg('Watchlist saved.'); onSaved() } }
  return (
    <section className="settings-card" aria-label="Watchlist">
      <h3>Watchlist</h3>
      <p className="muted small">Up to {max} tickers, in this order. The first {streamEligible} can get live prices; the rest are radar, priced when you open them in Live. Morning ideas cover the core {core.length}.</p>
      <ol className="watch-list">
        {list.map((s, i) => [
          i === streamEligible && <li key="radar-head" className="radar-head" aria-hidden>Radar · priced when you open it in Live</li>,
          <li key={s}>
            <span className="watch-name">
              <strong>{s}</strong>
              <small className="muted">{capabilityLine(caps[s] ? { ...caps[s], radar: i >= streamEligible } : null)}</small>
            </span>
            <span className="watch-actions">
              <button type="button" className="btn ghost small" aria-label={`Move ${s} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="btn ghost small" aria-label={`Move ${s} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="btn ghost small" aria-label={`Remove ${s}`} disabled={list.length === 1} onClick={() => setList(list.filter((x) => x !== s))}>Remove</button>
            </span>
          </li>,
        ])}
      </ol>
      <form className="watch-add" onSubmit={(e) => { e.preventDefault(); add(draft) }}>
        <label className="sr-only" htmlFor="watch-ticker">Add a ticker</label>
        <input id="watch-ticker" value={draft} maxLength={8} placeholder="Add a ticker, e.g. COIN" disabled={list.length >= max}
          onChange={(e) => setDraft(e.target.value.toUpperCase())} />
        <button type="submit" className="btn ghost small" disabled={!draft || list.length >= max}>Add</button>
        {off.map((s) => <button key={s} type="button" className="chip-filter" disabled={list.length >= max} onClick={() => add(s)}>+ {s}</button>)}
      </form>
      {hint && <p className="muted small" role="status">{hint}</p>}
      <p className="muted tiny">Any listed US stock or ETF. A stock nobody has added yet loads its history in the background and counts toward {newStocksPerDay} new stocks a day.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {msg && <p className="settings-msg" role="status">{msg}</p>}
      <div className="tray-form-actions"><button type="button" className="btn primary small" disabled={busy} onClick={save}>Save watchlist</button></div>
    </section>
  )
}

export function SettingsView({ settings, onSaved }) {
  if (!settings.data) return <section className="panel settings" aria-label="Settings"><p className="muted pad">{settings.error ? 'Couldn’t load settings.' : 'Loading…'}</p></section>
  const s = settings.data
  return (
    <section className="panel settings" aria-label="Settings">
      <div className="settings-grid">
        <RiskSection settings={s} onSaved={onSaved} />
        <div className="settings-col">
          <DisplaySection settings={s} onSaved={onSaved} />
          <WatchlistSection settings={s} onSaved={onSaved} />
        </div>
      </div>
    </section>
  )
}
