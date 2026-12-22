import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import {
  saveV2Preferences,
  saveV2Risk,
  saveV2Watchlist,
  completeOnboarding,
} from '../api/shellClient.js'
import { useShellAuth } from '../shell/shellAuth.jsx'
import { BrandWordmark, ShellFooter } from '../shell/PublicLayout.jsx'

const PINNED_ZONES = [
  { id: 'America/New_York', label: 'Eastern (ET)' },
  { id: 'America/Chicago', label: 'Central (CT)' },
  { id: 'America/Denver', label: 'Mountain (MT)' },
  { id: 'America/Los_Angeles', label: 'Pacific (PT)' },
]

const ZONE_SHORT = {
  'America/New_York': 'ET',
  'America/Chicago': 'CT',
  'America/Denver': 'MT',
  'America/Los_Angeles': 'PT',
}

function closeOutExample(timeZone, minutesBefore) {
  // Regular equity close is 16:00 ET (21:00 UTC in EST; used purely for onboarding display preview).
  const baseUtc = new Date('2026-12-22T21:00:00Z')
  const target = new Date(baseUtc.getTime() - Number(minutesBefore || 0) * 60_000)
  try {
    const clock = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
    }).format(target)
    const short = ZONE_SHORT[timeZone] ?? timeZone
    return `${clock} ${short}`
  } catch {
    return '3:55 PM ET'
  }
}

function detectedZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago'
  } catch {
    return 'America/Chicago'
  }
}

const CORE_SET = new Set(BRAND.coreUniverse)
const MAX_WATCHLIST = 15

export function OnboardingPage() {
  const navigate = useNavigate()
  const { user, setShellUser } = useShellAuth()

  const [step, setStep] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  // Step 1 — Time Zone
  const [displayTimezone, setDisplayTimezone] = useState(detectedZone)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [browserNotifications, setBrowserNotifications] = useState(true)

  // Step 2 — Daily Risk Caps (explicitly defaults cooldownMinutes to 10)
  const [riskPerTrade, setRiskPerTrade] = useState('100')
  const [dailyLossLimit, setDailyLossLimit] = useState('250')
  const [maxTradesPerDay, setMaxTradesPerDay] = useState('3')
  const [maxConsecutiveLosses, setMaxConsecutiveLosses] = useState('2')
  const [cooldownMinutes, setCooldownMinutes] = useState('10')
  const [closeOutMinutes, setCloseOutMinutes] = useState('5')

  // Step 3 — Watchlist
  const [symbols, setSymbols] = useState(() => [...BRAND.coreUniverse])
  const [newSymbol, setNewSymbol] = useState('')

  const closeOutText = useMemo(
    () => closeOutExample(displayTimezone, closeOutMinutes),
    [displayTimezone, closeOutMinutes]
  )

  const summarySentence = `I will risk up to $${riskPerTrade || 0} per trade, stop at $${dailyLossLimit || 0} lost or ${maxConsecutiveLosses || 0} losses in a row, take at most ${maxTradesPerDay || 0} trades per day, and wrap up at ${closeOutText}.`

  async function submitStep1(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await saveV2Preferences({ displayTimezone, soundEnabled, browserNotifications })
      setStep(2)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function submitStep2(e) {
    e.preventDefault()
    const perTradeCents = Math.round(Number(riskPerTrade) * 100)
    const dailyCents = Math.round(Number(dailyLossLimit) * 100)
    if (!Number.isFinite(perTradeCents) || perTradeCents < 1000) {
      setError('Risk per trade must be at least $10.')
      return
    }
    if (!Number.isFinite(dailyCents) || dailyCents < perTradeCents) {
      setError('Daily loss limit must be at least equal to risk per trade.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await saveV2Risk({
        riskPerTradeCents: perTradeCents,
        dailyLossLimitCents: dailyCents,
        maxTradesPerDay: Number(maxTradesPerDay),
        maxConsecutiveLosses: Number(maxConsecutiveLosses),
        cooldownMinutes: Number(cooldownMinutes),
        closeOutMinutesBeforeClose: Number(closeOutMinutes),
      })
      setStep(3)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function addSymbol() {
    const cleaned = newSymbol.trim().toUpperCase()
    if (!cleaned) return
    if (!/^[A-Z]{1,5}(\.[AB])?$/.test(cleaned)) {
      setError('Enter a valid US stock or ETF symbol.')
      return
    }
    if (symbols.includes(cleaned)) {
      setError(`${cleaned} is already in your watchlist.`)
      return
    }
    if (symbols.length >= MAX_WATCHLIST) {
      setError(`Watchlist is limited to ${MAX_WATCHLIST} symbols.`)
      return
    }
    setError(null)
    setSymbols((prev) => [...prev, cleaned])
    setNewSymbol('')
  }

  function removeSymbol(sym) {
    if (symbols.length <= 1) {
      setError('Keep at least one symbol in your watchlist.')
      return
    }
    setError(null)
    setSymbols((prev) => prev.filter((s) => s !== sym))
  }

  async function submitStep3(e) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await saveV2Watchlist(symbols)
      const done = await completeOnboarding()
      setShellUser({
        ...(user ?? {}),
        ...(done?.user ?? {}),
        onboardingCompletedAt: done?.onboardingCompletedAt ?? new Date().toISOString(),
      })
      navigate('/schedule', { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="cd-shell" data-theme="light">
      <header className="cd-topnav">
        <div className="cd-container-1120 cd-topnav-inner">
          <BrandWordmark />
          <span className="cd-label-mono tabular-nums">Step {step} of 3</span>
        </div>
      </header>
      <main className="cd-onboarding-main">
        <div className="cd-container-560 cd-stack-6">
          <div className="cd-step-bar" aria-hidden="true">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className={n <= step ? 'cd-step-segment cd-step-segment-active' : 'cd-step-segment'}
              />
            ))}
          </div>

          {step === 1 && (
            <form className="cd-stack-6" onSubmit={submitStep1}>
              <header className="cd-stack-2">
                <p className="cd-label-mono tabular-nums">Step 1 of 3 · Time zone</p>
                <h1 className="cd-page-title">Choose your display time zone</h1>
                <p className="cd-muted cd-small">
                  Market open, close, early-close half-days, and daily resets always follow Eastern Time (America/New_York). This setting changes display times only.
                </p>
              </header>

              <div className="cd-tz-quick">
                {PINNED_ZONES.map((z) => (
                  <button
                    key={z.id}
                    type="button"
                    className={
                      displayTimezone === z.id
                        ? 'cd-btn cd-btn-primary'
                        : 'cd-btn cd-btn-secondary'
                    }
                    onClick={() => setDisplayTimezone(z.id)}
                  >
                    {z.label}
                  </button>
                ))}
              </div>

              <label className="cd-field">
                <span className="cd-field-label">IANA time zone</span>
                <input
                  type="text"
                  className="cd-input tabular-nums"
                  required
                  value={displayTimezone}
                  onChange={(e) => setDisplayTimezone(e.target.value)}
                />
              </label>

              <div className="cd-stack-3">
                <label className="cd-checkbox-row">
                  <input
                    type="checkbox"
                    checked={soundEnabled}
                    onChange={(e) => setSoundEnabled(e.target.checked)}
                  />
                  <span>Play alert sound</span>
                </label>
                <label className="cd-checkbox-row">
                  <input
                    type="checkbox"
                    checked={browserNotifications}
                    onChange={(e) => setBrowserNotifications(e.target.checked)}
                  />
                  <span>Allow browser notifications</span>
                </label>
              </div>

              {error && <p className="cd-field-error" role="alert">{error}</p>}

              <div className="cd-row-between">
                <span />
                <button type="submit" className="cd-btn cd-btn-primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Continue to risk caps'}
                </button>
              </div>
            </form>
          )}

          {step === 2 && (
            <form className="cd-stack-6" onSubmit={submitStep2}>
              <header className="cd-stack-2">
                <p className="cd-label-mono tabular-nums">Step 2 of 3 · Daily risk caps</p>
                <h1 className="cd-page-title">Set your session rules</h1>
                <p className="cd-muted cd-small">
                  During market hours, stricter limits apply right away. Looser limits start the next trading day.
                </p>
              </header>

              <div className="cd-risk-grid">
                <label className="cd-field">
                  <span className="cd-field-label">Risk per trade ($)</span>
                  <input
                    type="number"
                    className="cd-input tabular-nums"
                    min={10}
                    max={50000}
                    step={1}
                    required
                    value={riskPerTrade}
                    onChange={(e) => setRiskPerTrade(e.target.value)}
                  />
                </label>
                <label className="cd-field">
                  <span className="cd-field-label">Daily loss limit ($)</span>
                  <input
                    type="number"
                    className="cd-input tabular-nums"
                    min={10}
                    max={250000}
                    step={1}
                    required
                    value={dailyLossLimit}
                    onChange={(e) => setDailyLossLimit(e.target.value)}
                  />
                </label>
                <label className="cd-field">
                  <span className="cd-field-label">Max trades per day</span>
                  <input
                    type="number"
                    className="cd-input tabular-nums"
                    min={1}
                    max={20}
                    required
                    value={maxTradesPerDay}
                    onChange={(e) => setMaxTradesPerDay(e.target.value)}
                  />
                </label>
                <label className="cd-field">
                  <span className="cd-field-label">Stop after consecutive losses</span>
                  <input
                    type="number"
                    className="cd-input tabular-nums"
                    min={1}
                    max={10}
                    required
                    value={maxConsecutiveLosses}
                    onChange={(e) => setMaxConsecutiveLosses(e.target.value)}
                  />
                </label>
                <label className="cd-field">
                  <span className="cd-field-label">Cooldown after a loss (min)</span>
                  <input
                    type="number"
                    className="cd-input tabular-nums"
                    min={0}
                    max={60}
                    required
                    value={cooldownMinutes}
                    onChange={(e) => setCooldownMinutes(e.target.value)}
                  />
                </label>
                <label className="cd-field">
                  <span className="cd-field-label">Close-out buffer (min)</span>
                  <input
                    type="number"
                    className="cd-input tabular-nums"
                    min={0}
                    max={60}
                    required
                    value={closeOutMinutes}
                    onChange={(e) => setCloseOutMinutes(e.target.value)}
                  />
                </label>
              </div>

              <p className="cd-note cd-note-green" aria-live="polite">
                {summarySentence}
              </p>

              {error && <p className="cd-field-error" role="alert">{error}</p>}

              <div className="cd-row-between">
                <button type="button" className="cd-btn cd-btn-secondary" onClick={() => { setError(null); setStep(1) }}>
                  Back
                </button>
                <button type="submit" className="cd-btn cd-btn-primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Save rules'}
                </button>
              </div>
            </form>
          )}

          {step === 3 && (
            <form className="cd-stack-6" onSubmit={submitStep3}>
              <header className="cd-stack-2">
                <p className="cd-label-mono tabular-nums">
                  Step 3 of 3 · Watchlist ({symbols.length} / {MAX_WATCHLIST})
                </p>
                <h1 className="cd-page-title">Confirm your watchlist</h1>
                <p className="cd-muted cd-small">
                  Save up to 15 symbols: 10 eligible for live streaming plus up to 5 radar symbols.
                </p>
              </header>

              <div className="cd-row">
                <input
                  type="text"
                  className="cd-input cd-code-input"
                  placeholder="Add symbol (e.g. COIN)"
                  aria-label="Add symbol"
                  value={newSymbol}
                  onChange={(e) => setNewSymbol(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addSymbol()
                    }
                  }}
                />
                <button type="button" className="cd-btn cd-btn-secondary" onClick={addSymbol}>
                  Add
                </button>
              </div>

              <div className="cd-watchlist-rows">
                {symbols.map((sym) => (
                  <div key={sym} className="cd-watchlist-row">
                    <div className="cd-row">
                      <span className="tabular-nums">{sym}</span>
                      <span className="cd-muted cd-small">
                        {CORE_SET.has(sym)
                          ? 'Morning ideas included'
                          : 'Custom plans only — no morning ideas'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="cd-btn cd-btn-ghost cd-btn-sm"
                      onClick={() => removeSymbol(sym)}
                      aria-label={`Remove ${sym}`}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              {error && <p className="cd-field-error" role="alert">{error}</p>}

              <div className="cd-row-between">
                <button type="button" className="cd-btn cd-btn-secondary" onClick={() => { setError(null); setStep(2) }}>
                  Back
                </button>
                <button type="submit" className="cd-btn cd-btn-primary" disabled={busy}>
                  {busy ? 'Finishing…' : 'Open Schedule'}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
      <ShellFooter />
    </div>
  )
}
