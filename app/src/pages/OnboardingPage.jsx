import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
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
import { CORE_SET, MAX_OWN_STOCKS, ONBOARDING_STEPS, detectedZone, isZone } from './onboarding/onboardingUtils.js'
import { StepTimezone } from './onboarding/StepTimezone.jsx'
import { StepRiskStyle } from './onboarding/StepRiskStyle.jsx'
import { StepStocks } from './onboarding/StepStocks.jsx'
import { DEFAULT_RISK_STYLE, riskStyleById, riskStyleOf, riskStyleSettings } from '../../../server/src/v2/riskStyles.js'

export function OnboardingPage() {
  const navigate = useNavigate()
  const { user, setShellUser, logout } = useShellAuth()
  useDocumentShellTheme('dark')
  usePageTitle('Setup')

  // The step lives in the URL (?step=1..3), so Back/Forward and a reload keep your place; ?next= rides along.
  const [params, setParams] = useSearchParams()
  // Coming back from a broker sign-in (?schwab=…) lands on the stocks step.
  const step = params.get('schwab') ? 3 : ([1, 2, 3].includes(Number(params.get('step'))) ? Number(params.get('step')) : 1)
  const next = recallNext(params.get('next'))
  useEffect(() => { rememberNext(params.get('next')) }, [params])
  const setStep = (n) => {
    const q = new URLSearchParams(params)
    q.set('step', String(n))
    setParams(q, { replace: false })
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [maxOwn, setMaxOwn] = useState(MAX_OWN_STOCKS)

  const [displayTimezone, setDisplayTimezone] = useState(() => (isZone(detectedZone()) ? detectedZone() : 'America/Chicago'))
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [browserNotifications, setBrowserNotifications] = useState(true)

  const [styleId, setStyleId] = useState(DEFAULT_RISK_STYLE)
  // The user's own stocks only; the core desk list is always watched and never shown here.
  const [stocks, setStocks] = useState([])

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
        const style = riskStyleOf(r)
        if (style) setStyleId(style.id)
        if (Number.isInteger(res.limits?.maxUserSymbols)) setMaxOwn(res.limits.maxUserSymbols)
        if (Array.isArray(res.watchlist)) {
          setStocks(res.watchlist.filter((item) => !CORE_SET.has(item.symbol ?? item)).map((item) => ({ symbol: item.symbol ?? item, name: '' })))
        }
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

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
    const style = riskStyleById(styleId)
    if (!style) return setError('Pick a trade size.')
    setBusy(true); setError(null)
    try {
      await saveV2Risk(riskStyleSettings(style))
      setStep(3)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function submitStep3(e) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      await saveV2Watchlist(stocks.map((x) => x.symbol))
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
    <div className="cd-shell" data-theme="dark">
      <a href="#main-content" className="cd-skip-link">Skip to content</a>
      <header className="cd-topnav">
        <div className="cd-container-1120 cd-topnav-inner">
          <BrandWordmark />
          <div className="cd-row">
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
            <StepRiskStyle
              styleId={styleId} setStyleId={setStyleId} busy={busy} error={error}
              onBack={() => { setError(null); setStep(1) }} onSubmit={submitStep2}
            />
          )}
          {step === 3 && (
            <StepStocks
              stocks={stocks} setStocks={setStocks} maxOwn={maxOwn}
              busy={busy} error={error} setError={setError}
              onBack={() => { setError(null); setStep(2) }} onSubmit={submitStep3}
            />
          )}
        </div>
      </main>
      <ShellFooter />
    </div>
  )
}
