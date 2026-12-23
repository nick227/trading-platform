import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import {
  getV2Settings,
  saveV2Preferences,
  saveV2Risk,
  saveV2Watchlist,
  completeOnboarding,
} from '../api/shellClient.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { BrandWordmark, ShellFooter } from '../shell/ShellChrome.jsx'
import { useDocumentShellTheme, usePageTitle } from '../shell/useShellHelpers.js'
import { shouldShowWelcome } from '../shell/welcomeState.js'
import { withNext, recallNext, rememberNext, safeNextPath } from '../shell/authUtils.js'
import { MAX_WATCHLIST, ONBOARDING_STEPS, closeOutExample, detectedZone, isZone } from './onboarding/onboardingUtils.js'
import { StepTimezone } from './onboarding/StepTimezone.jsx'
import { StepRiskCaps } from './onboarding/StepRiskCaps.jsx'
import { StepWatchlist } from './onboarding/StepWatchlist.jsx'

export function OnboardingPage() {
  const navigate = useNavigate()
  const { user, setShellUser, logout } = useShellAuth()
  useDocumentShellTheme('light')
  usePageTitle('Setup')

  // The step lives in the URL (?step=1..3), so Back/Forward and a reload keep your place; ?next= rides along.
  const [params, setParams] = useSearchParams()
  const step = [1, 2, 3].includes(Number(params.get('step'))) ? Number(params.get('step')) : 1
  const next = recallNext(params.get('next'))
  useEffect(() => { rememberNext(params.get('next')) }, [params])
  const setStep = (n) => {
    const q = new URLSearchParams(params)
    q.set('step', String(n))
    setParams(q, { replace: false })
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const [displayTimezone, setDisplayTimezone] = useState(() => (isZone(detectedZone()) ? detectedZone() : 'America/Chicago'))
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [browserNotifications, setBrowserNotifications] = useState(true)

  // cooldownMinutes 10 matches the schema default and the spec (saved explicitly anyway).
  const [riskPerTrade, setRiskPerTrade] = useState('100')
  const [dailyLossLimit, setDailyLossLimit] = useState('250')
  const [maxTradesPerDay, setMaxTradesPerDay] = useState('3')
  const [maxConsecutiveLosses, setMaxConsecutiveLosses] = useState('2')
  const [cooldownMinutes, setCooldownMinutes] = useState('10')
  const [closeOutMinutes, setCloseOutMinutes] = useState('5')

  const [symbols, setSymbols] = useState(() => [...BRAND.coreUniverse])
  const [newSymbol, setNewSymbol] = useState('')

  // Hydrate previously saved values when reloading mid-onboarding; ignore errors if unavailable.
  useEffect(() => {
    let active = true
    getV2Settings()
      .then((res) => {
        if (!active || !res) return
        const p = res.preferences
        const r = res.riskProfile
        if (p?.displayTimezone) setDisplayTimezone(p.displayTimezone)
        if (typeof p?.soundEnabled === 'boolean') setSoundEnabled(p.soundEnabled)
        if (typeof p?.browserNotifications === 'boolean') setBrowserNotifications(p.browserNotifications)
        if (r?.riskPerTradeCents) setRiskPerTrade(String(Math.round(r.riskPerTradeCents / 100)))
        if (r?.dailyLossLimitCents) setDailyLossLimit(String(Math.round(r.dailyLossLimitCents / 100)))
        if (r?.maxTradesPerDay) setMaxTradesPerDay(String(r.maxTradesPerDay))
        if (r?.maxConsecutiveLosses) setMaxConsecutiveLosses(String(r.maxConsecutiveLosses))
        if (typeof r?.cooldownMinutes === 'number') setCooldownMinutes(String(r.cooldownMinutes))
        if (typeof r?.closeOutMinutesBeforeClose === 'number') setCloseOutMinutes(String(r.closeOutMinutesBeforeClose))
        if (Array.isArray(res.watchlist) && res.watchlist.length > 0) {
          setSymbols(res.watchlist.map((item) => item.symbol ?? item))
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  const closeOutText = useMemo(
    () => closeOutExample(displayTimezone, closeOutMinutes),
    [displayTimezone, closeOutMinutes]
  )

  const summarySentence = `Configured session rules: $${riskPerTrade || 0} planned risk per trade, $${dailyLossLimit || 0} daily loss limit, up to ${maxTradesPerDay || 0} trades per day, stop after ${maxConsecutiveLosses || 0} consecutive losses, ${cooldownMinutes || 0}-minute post-loss cooldown, and close-out at ${closeOutText}.`

  async function submitStep1(e) {
    e.preventDefault()
    setBusy(true); setError(null)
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
    if (!Number.isFinite(perTradeCents) || perTradeCents < 1000) return setError('Risk per trade must be at least $10.')
    if (!Number.isFinite(dailyCents) || dailyCents < perTradeCents) return setError('Daily loss limit must be at least equal to risk per trade.')
    setBusy(true); setError(null)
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

  function applyRiskPreset(preset) {
    setError(null)
    setRiskPerTrade(preset.riskPerTrade)
    setDailyLossLimit(preset.dailyLossLimit)
    setMaxTradesPerDay(preset.maxTradesPerDay)
    setMaxConsecutiveLosses(preset.maxConsecutiveLosses)
    setCooldownMinutes(preset.cooldownMinutes)
    setCloseOutMinutes(preset.closeOutMinutes)
  }

  function addSymbolValue(raw) {
    const cleaned = String(raw ?? '').trim().toUpperCase()
    if (!cleaned) return false
    if (!/^[A-Z]{1,5}(\.[AB])?$/.test(cleaned)) {
      setError('Enter a valid US stock or ETF symbol.')
      return false
    }
    if (symbols.includes(cleaned)) {
      setError(`${cleaned} is already in your watchlist.`)
      return false
    }
    if (symbols.length >= MAX_WATCHLIST) {
      setError(`Watchlist is limited to ${MAX_WATCHLIST} symbols.`)
      return false
    }
    setError(null)
    setSymbols((prev) => [...prev, cleaned])
    return true
  }

  function addSymbol() {
    if (addSymbolValue(newSymbol)) setNewSymbol('')
  }

  function quickAddSymbol(sym) {
    addSymbolValue(sym)
  }

  function resetCoreWatchlist() {
    setError(null)
    setSymbols([...BRAND.coreUniverse])
  }

  function removeSymbol(sym) {
    if (symbols.length <= 1) return setError('Keep at least one symbol in your watchlist.')
    setError(null); setSymbols((prev) => prev.filter((s) => s !== sym))
  }

  async function submitStep3(e) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      await saveV2Watchlist(symbols)
      const done = await completeOnboarding()
      setShellUser({
        ...(user ?? {}),
        ...(done?.user ?? {}),
        onboardingCompletedAt: done?.onboardingCompletedAt ?? new Date().toISOString(),
      })
      const fresh = { ...(user ?? {}), ...(done?.user ?? {}), onboardingCompletedAt: done?.onboardingCompletedAt ?? new Date().toISOString() }
      navigate(shouldShowWelcome(fresh) ? withNext('/welcome', next) : safeNextPath(next ?? undefined, '/schedule'), { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="cd-shell" data-theme="light">
      <a href="#main-content" className="cd-skip-link">Skip to content</a>
      <header className="cd-topnav">
        <div className="cd-container-1120 cd-topnav-inner">
          <BrandWordmark />
          <div className="cd-row">
            <span className="cd-label-mono tabular-nums">Step {step} of 3</span>
            <button
              type="button"
              className="cd-btn cd-btn-ghost cd-btn-sm"
              onClick={async () => {
                await logout().catch(() => {})
                navigate('/login', { replace: true })
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main id="main-content" className="cd-onboarding-main" tabIndex={-1}>
        <div className="cd-container-560 cd-stack-6">
          <ol className="cd-step-roadmap" aria-label="Setup steps">
            {ONBOARDING_STEPS.map((item) => {
              const active = item.step === step
              const done = item.step < step
              const cls = active
                ? 'cd-step-item cd-step-item-active'
                : (done ? 'cd-step-item cd-step-item-done' : 'cd-step-item')
              return (
                <li key={item.step} className={cls} aria-current={active ? 'step' : undefined}>
                  <span
                    className={item.step <= step ? 'cd-step-segment cd-step-segment-active' : 'cd-step-segment'}
                    aria-hidden="true"
                  />
                  {done ? (
                    <button
                      type="button"
                      className="cd-step-btn"
                      onClick={() => { setError(null); setStep(item.step) }}
                    >
                      {item.step}. {item.label}
                    </button>
                  ) : (
                    <span className="cd-step-label">{item.step}. {item.label}</span>
                  )}
                </li>
              )
            })}
          </ol>
          {step === 1 && (
            <StepTimezone
              displayTimezone={displayTimezone} setDisplayTimezone={setDisplayTimezone}
              soundEnabled={soundEnabled} setSoundEnabled={setSoundEnabled}
              browserNotifications={browserNotifications} setBrowserNotifications={setBrowserNotifications}
              busy={busy} error={error} onSubmit={submitStep1}
            />
          )}
          {step === 2 && (
            <StepRiskCaps
              riskPerTrade={riskPerTrade} setRiskPerTrade={setRiskPerTrade}
              dailyLossLimit={dailyLossLimit} setDailyLossLimit={setDailyLossLimit}
              maxTradesPerDay={maxTradesPerDay} setMaxTradesPerDay={setMaxTradesPerDay}
              maxConsecutiveLosses={maxConsecutiveLosses} setMaxConsecutiveLosses={setMaxConsecutiveLosses}
              cooldownMinutes={cooldownMinutes} setCooldownMinutes={setCooldownMinutes}
              closeOutMinutes={closeOutMinutes} setCloseOutMinutes={setCloseOutMinutes}
              onApplyPreset={applyRiskPreset}
              summarySentence={summarySentence} busy={busy} error={error}
              onBack={() => { setError(null); setStep(1) }} onSubmit={submitStep2}
            />
          )}
          {step === 3 && (
            <StepWatchlist
              symbols={symbols} newSymbol={newSymbol} setNewSymbol={setNewSymbol}
              onAddSymbol={addSymbol} onQuickAddSymbol={quickAddSymbol} onResetCore={resetCoreWatchlist}
              onRemoveSymbol={removeSymbol}
              busy={busy} error={error}
              onBack={() => { setError(null); setStep(2) }} onSubmit={submitStep3}
            />
          )}
        </div>
      </main>
      <ShellFooter />
    </div>
  )
}
