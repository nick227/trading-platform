// Desk settings (L5) on the one Settings home: risk limits, display and the watchlist. Plain copy; dollars first.
// While a session is active, a stricter limit applies now and a looser one starts at the next session's open.
import { useEffect, useState } from 'react'
import { capabilityLine, isLoading, TICKER_RE } from '../../v2/watchlistCopy.js'
import { putV2 } from '../../v2/api.js'
import { dollars } from '../../v2/format.js'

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

export function RiskSection({ settings, onSaved }) {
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
    <section className="cd-section cd-stack-4" aria-label="Risk limits">
      <h2 className="cd-section-title">Risk limits</h2>
      <p className="cd-small cd-muted">{settings.sessionActive
        ? 'A session is active: stricter limits apply now; looser ones start at the next session’s open.'
        : 'No active session: changes apply now.'}</p>
      {pending && (
        <div className="cd-note cd-row-between" role="status">
          <span>Starts {dayName(pending.effectiveSession)}: {Object.entries(pending.changes).map(([k, v]) => `${LABEL[k]} ${fmtValue(k, rp[k])} → ${fmtValue(k, v)}`).join(' · ')}</span>
          <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={busy} onClick={cancel}>Cancel change</button>
        </div>
      )}
      <form className="cd-stack-4" onSubmit={save}>
        {FIELDS.map((f) => (
          <label key={f.key} className="cd-field">
            <span className="cd-field-label">{f.label}</span>
            <span className="cd-row">{f.money && <span className="cd-muted">$</span>}
              <input className="cd-input tabular-nums cd-input-narrow" inputMode="numeric" value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} aria-label={f.label} />
              {f.unit && <span className="cd-small cd-muted">{f.unit}</span>}</span>
            {f.hint && <span className="cd-field-hint">{f.hint}</span>}
          </label>
        ))}
        {error && <p className="cd-field-error" role="alert">{error}</p>}
        {msg && <p className="cd-small" role="status">{msg}</p>}
        <div><button type="submit" className="cd-btn cd-btn-primary cd-btn-sm" disabled={busy}>Save limits</button></div>
      </form>
    </section>
  )
}

export function DisplaySection({ settings, onSaved }) {
  const p = settings.preferences
  const { busy, error, run } = useSave()
  const save = async (changes) => { if (await run(() => putV2('/v2/settings/preferences', changes))) onSaved() }
  const zones = [...new Set([...settings.limits.curatedZones, p.displayTimezone])]
  return (
    <section className="cd-section cd-stack-4" aria-label="Display">
      <h2 className="cd-section-title">Display</h2>
      <label className="cd-field">
        <span className="cd-field-label">Show times in</span>
        <select className="cd-input" value={p.displayTimezone} disabled={busy} onChange={(e) => save({ displayTimezone: e.target.value })} aria-label="Time zone">
          {zones.map((z) => <option key={z} value={z}>{ZONE_NAMES[z] ?? z}</option>)}
        </select>
      </label>
      <p className="cd-small cd-muted">Only the clock labels change. The market’s hours, half days and your daily reset always follow New York time.</p>
      <label className="cd-field">
        <span className="cd-field-label">Month calendar dots</span>
        <select className="cd-input" value={p.defaultCalendarDots} disabled={busy} onChange={(e) => save({ defaultCalendarDots: e.target.value })} aria-label="Month calendar dots">
          <option value="process">Process — rules followed</option>
          <option value="pnl">P&amp;L — up or down</option>
        </select>
      </label>
      <label className="cd-field">
        <span className="cd-field-label">Archive untouched drafts after</span>
        <select className="cd-input" value={p.draftArchiveAfterSessions ?? 3} disabled={busy} onChange={(e) => save({ draftArchiveAfterSessions: Number(e.target.value) })} aria-label="Archive drafts after">
          {[3, 4, 5].map((n) => <option key={n} value={n}>{n} trading sessions</option>)}
        </select>
      </label>
      <p className="cd-small cd-muted">Drafts you haven’t edited or carried over move to Archived drafts in the tray. Nothing is deleted; Restore brings one back.</p>
      {error && <p className="cd-field-error" role="alert">{error}</p>}
    </section>
  )
}

export function WatchlistSection({ settings, onSaved }) {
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
    <section className="cd-section cd-stack-4" aria-label="Watchlist">
      <h2 className="cd-section-title">Watchlist</h2>
      <p className="cd-small cd-muted">Up to {max} tickers, in this order. The first {streamEligible} can get live prices; the rest are radar, priced when you open them in Live. Morning ideas cover the core {core.length}.</p>
      <ol className="cd-list-plain cd-stack-2 cd-watch-list">
        {list.map((s, i) => [
          i === streamEligible && <li key="radar-head" className="cd-label-mono cd-muted" aria-hidden>Radar · priced when you open it in Live</li>,
          <li key={s} className="cd-row-between">
            <span className="cd-stack-2">
              <strong>{s}</strong>
              <small className="cd-small cd-muted">{capabilityLine(caps[s] ? { ...caps[s], radar: i >= streamEligible } : null)}</small>
            </span>
            <span className="cd-row">
              <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Move ${s} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Move ${s} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Remove ${s}`} disabled={list.length === 1} onClick={() => setList(list.filter((x) => x !== s))}>Remove</button>
            </span>
          </li>,
        ])}
      </ol>
      <form className="cd-row-wrap" onSubmit={(e) => { e.preventDefault(); add(draft) }}>
        <label className="sr-only" htmlFor="watch-ticker">Add a ticker</label>
        <input id="watch-ticker" className="cd-input cd-input-narrow" value={draft} maxLength={8} placeholder="Add a ticker, e.g. COIN" disabled={list.length >= max}
          onChange={(e) => setDraft(e.target.value.toUpperCase())} />
        <button type="submit" className="cd-btn cd-btn-secondary cd-btn-sm" disabled={!draft || list.length >= max}>Add</button>
        {off.map((s) => <button key={s} type="button" className="cd-btn cd-btn-ghost cd-btn-sm" disabled={list.length >= max} onClick={() => add(s)}>+ {s}</button>)}
      </form>
      {hint && <p className="cd-small cd-muted" role="status">{hint}</p>}
      <p className="cd-small cd-muted">Any listed US stock or ETF. A stock nobody has added yet loads its history in the background and counts toward {newStocksPerDay} new stocks a day.</p>
      {error && <p className="cd-field-error" role="alert">{error}</p>}
      {msg && <p className="cd-small" role="status">{msg}</p>}
      <div><button type="button" className="cd-btn cd-btn-primary cd-btn-sm" disabled={busy} onClick={save}>Save watchlist</button></div>
    </section>
  )
}


/** Desk alert toggles (chime, browser notification): shown on /settings/alerts next to push and webhooks. */
export function DeskAlertToggles({ settings, onSaved }) {
  const p = settings.preferences
  const { busy, error, run } = useSave()
  const notifBlocked = typeof window !== 'undefined' && window.Notification?.permission === 'denied'
  const save = async (changes) => { if (await run(() => putV2('/v2/settings/preferences', changes))) onSaved() }
  return (
    <section className="cd-section cd-stack-3" aria-label="While the desk is open">
      <h2 className="cd-section-title">While the desk is open</h2>
      <label className="cd-checkbox-row"><input type="checkbox" checked={p.soundEnabled} disabled={busy} onChange={(e) => save({ soundEnabled: e.target.checked })} /> <span>Chime when an alert fires</span></label>
      <div className="cd-row-wrap">
        <label className="cd-checkbox-row"><input type="checkbox" checked={p.browserNotifications} disabled={busy} onChange={(e) => save({ browserNotifications: e.target.checked })} /> <span>Browser notification when an alert fires</span></label>
        {notifBlocked && <span className="cd-small cd-muted">Blocked in browser settings.</span>}
      </div>
      {error && <p className="cd-field-error" role="alert">{error}</p>}
    </section>
  )
}
