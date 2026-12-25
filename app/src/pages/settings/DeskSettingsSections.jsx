// Desk settings (L5) on the one Settings home: risk limits, display and the watchlist. Plain copy; dollars first.
import { useEffect, useState } from 'react'
import { capabilityLine, isLoading } from '../../v2/watchlistCopy.js'
import { SymbolSearch } from '../../v2/components/SymbolSearch.jsx'
import { RiskStylePicker } from '../onboarding/StepRiskStyle.jsx'
import { riskStyleById, riskStyleOf, riskStyleSettings } from '../../../../server/src/v2/riskStyles.js'
import { putV2 } from '../../v2/api.js'

const ZONE_NAMES = { 'America/New_York': 'Eastern (ET)', 'America/Chicago': 'Central (CT)', 'America/Denver': 'Mountain (MT)', 'America/Los_Angeles': 'Pacific (PT)' }
const FIELDS = [
  { key: 'riskPerTradeCents', label: 'Risk per trade', money: true, hint: 'What one trade can lose if it hits its stop. You can change it on any trade.' },
  { key: 'dailyLossLimitCents', label: 'Daily budget', money: true, hint: 'A guide for how much to put at risk in one day. It never blocks a trade.' },
  { key: 'maxTradesPerDay', label: 'Trades suggested per day', unit: 'trades' },
]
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

export function RiskSection({ settings, onSaved }) {
  const rp = settings.riskProfile
  const [form, setForm] = useState(() => Object.fromEntries(FIELDS.map((f) => [f.key, toInput(f.key, rp[f.key])])))
  const [msg, setMsg] = useState(null)
  const { busy, error, run } = useSave()
  const styleId = riskStyleOf({ riskPerTradeCents: fromInput('riskPerTradeCents', form.riskPerTradeCents) })?.id ?? null
  const pickStyle = (id) => {
    const st = riskStyleById(id)
    if (st) setForm(Object.fromEntries(FIELDS.map((f) => [f.key, toInput(f.key, riskStyleSettings(st)[f.key])])))
  }
  const save = async (e) => {
    e.preventDefault()
    const changes = {}
    for (const f of FIELDS) { const v = fromInput(f.key, form[f.key]); if (v !== rp[f.key]) changes[f.key] = v }
    const r = await run(() => putV2('/v2/settings/risk', changes))
    if (r) { setMsg('Saved.'); setForm(Object.fromEntries(FIELDS.map((f) => [f.key, toInput(f.key, r.riskProfile[f.key])]))); onSaved() }
  }
  return (
    <section className="cd-section cd-stack-4" aria-label="Risk style">
      <h2 className="cd-section-title">Risk style</h2>
      <RiskStylePicker value={styleId} onChange={pickStyle} />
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
        <div><button type="submit" className="cd-btn cd-btn-primary cd-btn-sm" disabled={busy}>Save</button></div>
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
  const { coreUniverse: core, maxWatchlistSymbols: max } = settings.limits
  const caps = Object.fromEntries(settings.watchlist.map((w) => [w.symbol, w.capabilities]))
  const maxOwn = max - core.length
  // Only the user's own stocks; the core desk list is always watched.
  const [list, setList] = useState(() => settings.watchlist.map((w) => w.symbol).filter((s) => !core.includes(s)))
  const [msg, setMsg] = useState(null)
  const { busy, error, run } = useSave()
  const loading = settings.watchlist.some((w) => isLoading(w.capabilities))
  useEffect(() => {
    if (!loading) return undefined
    const t = setInterval(onSaved, 5_000)
    return () => clearInterval(t)
  }, [loading, onSaved])
  const save = async (next) => {
    setList(next)
    if (await run(() => putV2('/v2/settings/watchlist', { symbols: next }))) { setMsg('Saved.'); onSaved() }
  }
  return (
    <section className="cd-section cd-stack-4" aria-label="Your stocks">
      <h2 className="cd-section-title">Your stocks</h2>
      <p className="cd-small cd-muted">Add up to {maxOwn} stocks or ETFs of your own.</p>
      <SymbolSearch disabled={busy || list.length >= maxOwn} exclude={[...core, ...list]} onPick={(row) => save([...list, row.symbol])} />
      {list.length > 0 && (
        <ol className="cd-list-plain cd-stack-2 cd-watch-list">
          {list.map((s) => (
            <li key={s} className="cd-row-between">
              <span className="cd-stack-2">
                <strong>{s}</strong>
                <small className="cd-small cd-muted">{capabilityLine(caps[s] ?? null)}</small>
              </span>
              <button type="button" className="cd-btn cd-btn-ghost cd-btn-sm" aria-label={`Remove ${s}`} disabled={busy} onClick={() => save(list.filter((x) => x !== s))}>Remove</button>
            </li>
          ))}
        </ol>
      )}
      {error && <p className="cd-field-error" role="alert">{error}</p>}
      {msg && <p className="cd-small" role="status">{msg}</p>}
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
