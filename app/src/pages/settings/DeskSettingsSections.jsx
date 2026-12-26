// Trading settings (MP5): Trade size (money) apart from Daily plan (activity: trades a day, hours, your stocks).
// Also time zone and desk alert toggles. Plain copy; dollars first.
import { useEffect, useState } from 'react'
import { capabilityLine, isLoading } from '../../v2/watchlistCopy.js'
import { SymbolSearch } from '../../v2/components/SymbolSearch.jsx'
import { RiskStylePicker } from '../onboarding/StepRiskStyle.jsx'
import { riskStyleById, riskStyleOf, riskStyleSettings } from '../../../../server/src/v2/riskStyles.js'
import { putV2 } from '../../v2/api.js'
import { TRADING_HOURS } from '../../../../server/src/v2/suggestions.js'

const ZONE_NAMES = { 'America/New_York': 'Eastern (ET)', 'America/Chicago': 'Central (CT)', 'America/Denver': 'Mountain (MT)', 'America/Los_Angeles': 'Pacific (PT)' }
const FIELDS = [
  { key: 'riskPerTradeCents', label: 'Risk per trade', money: true, hint: 'What one trade can lose if it hits its stop. You can change it on any trade.' },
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
  // A preset sets the amount only; how many trades a day is a Daily plan choice.
  const pickStyle = (id) => {
    const st = riskStyleById(id)
    if (st) setForm({ riskPerTradeCents: toInput('riskPerTradeCents', st.riskPerTradeCents) })
  }
  const save = async (e) => {
    e.preventDefault()
    const changes = {}
    for (const f of FIELDS) { const v = fromInput(f.key, form[f.key]); if (v !== rp[f.key]) changes[f.key] = v }
    // The daily figure only guides automation; keep it in step with the trade size so it never gets in the way.
    if (changes.riskPerTradeCents) {
      const style = riskStyleOf({ riskPerTradeCents: changes.riskPerTradeCents })
      changes.dailyLossLimitCents = style?.riskPerTradeCents === changes.riskPerTradeCents
        ? riskStyleSettings(style).dailyLossLimitCents
        : changes.riskPerTradeCents * 3
    }
    const r = await run(() => putV2('/v2/settings/risk', changes))
    if (r) { setMsg('Saved.'); setForm(Object.fromEntries(FIELDS.map((f) => [f.key, toInput(f.key, r.riskProfile[f.key])]))); onSaved() }
  }
  return (
    <section className="cd-stack-6" aria-label="Trade size">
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
        <div><button type="submit" className="btn primary" disabled={busy}>Save</button></div>
      </form>
    </section>
  )
}

const HOURS_LABEL = { all: 'The whole session', morning: 'Mornings', first_hour: 'The first hour' }
const HOURS_HINT = { all: 'Suggestions from the open to the close.', morning: 'Suggestions that start in the first two and a half hours (8:30–11:00 AM CT on a normal day).', first_hour: 'Suggestions that start in the first hour (8:30–9:30 AM CT on a normal day).' }

/** Daily plan (MP5): how many trades a day are suggested and in which hours. Activity, never money. */
export function DailyPlanSection({ settings, onSaved }) {
  const rp = settings.riskProfile
  const [count, setCount] = useState(String(rp.maxTradesPerDay))
  const [hours, setHours] = useState(settings.preferences?.tradingHours ?? 'all')
  const [msg, setMsg] = useState(null)
  const { busy, error, run } = useSave()
  const save = async (e) => {
    e.preventDefault()
    setMsg(null)
    const n = Number(count)
    const ok = await run(async () => {
      if (n !== rp.maxTradesPerDay) await putV2('/v2/settings/risk', { maxTradesPerDay: n })
      if (hours !== (settings.preferences?.tradingHours ?? 'all')) await putV2('/v2/settings/preferences', { tradingHours: hours })
      return true
    })
    if (ok) { setMsg('Saved.'); onSaved() }
  }
  return (
    <form className="cd-stack-4" onSubmit={save} aria-label="Daily plan">
      <label className="cd-field">
        <span className="cd-field-label">Trades suggested per day</span>
        <span className="cd-row"><input className="cd-input tabular-nums cd-input-narrow" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} aria-label="Trades suggested per day" />
          <span className="cd-small cd-muted">a day</span></span>
        <span className="cd-field-hint">How many suggestions the Schedule shows. You can still add any setup yourself.</span>
      </label>
      <fieldset className="cd-field cd-fieldset">
        <legend className="cd-field-label">Hours you trade</legend>
        <span className="cd-row cd-wrap" role="radiogroup" aria-label="Hours you trade">
          {Object.keys(TRADING_HOURS).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={hours === k} className={`preset-chip${hours === k ? ' on' : ''}`} onClick={() => setHours(k)}>{HOURS_LABEL[k]}</button>
          ))}
        </span>
        <span className="cd-field-hint">{HOURS_HINT[hours]} Other setups stay listed in Daily planning.</span>
      </fieldset>
      {error && <p className="cd-field-error" role="alert">{error}</p>}
      {msg && <p className="cd-small" role="status">{msg}</p>}
      <div><button type="submit" className="btn primary" disabled={busy}>Save</button></div>
    </form>
  )
}

export function TimeZoneSection({ settings, onSaved }) {
  const p = settings.preferences
  const { busy, error, run } = useSave()
  const save = async (changes) => { if (await run(() => putV2('/v2/settings/preferences', changes))) onSaved() }
  const zones = [...new Set([...settings.limits.curatedZones, p.displayTimezone])]
  return (
    <section className="cd-section cd-stack-3" aria-label="Time zone">
      <h2 className="cd-section-title">Time zone</h2>
      <label className="cd-field">
        <span className="cd-field-label">Show times in</span>
        <select className="cd-input" value={p.displayTimezone} disabled={busy} onChange={(e) => save({ displayTimezone: e.target.value })} aria-label="Time zone">
          {zones.map((z) => <option key={z} value={z}>{ZONE_NAMES[z] ?? z}</option>)}
        </select>
        <span className="cd-field-hint">Market hours always follow New York time.</span>
      </label>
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
    <section className="cd-stack-4" aria-label="Your stocks">
      <p className="cd-small cd-muted">{list.length} of {maxOwn} added.</p>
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
