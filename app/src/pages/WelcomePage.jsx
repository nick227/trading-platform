import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { safeNextPath, recallNext, forgetNext } from '../shell/authUtils.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { BrandWordmark, ShellFooter } from '../shell/ShellChrome.jsx'
import { dismissWelcome } from '../shell/welcomeState.js'
import { useDocumentShellTheme, usePageTitle } from '../shell/useShellHelpers.js'

const STEPS = [
  {
    title: 'See today’s suggested trades',
    text: <>Each trading morning, suggested trades appear on your <b>Schedule</b>. Each one says what has to happen first, for example “If SPY trades above $740.48”.</>,
  },
  {
    title: 'Add the ones you want',
    text: <>Open a suggestion, set how much to risk, and choose <b>Add to schedule</b>. We alert you when the price condition is met.</>,
  },
  {
    title: 'Buy and sell at your broker',
    text: <>{BRAND.name} does not place orders. After you buy or sell, choose <b>I bought</b> or <b>I sold</b>, or connect your broker to sync it.</>,
  },
  {
    title: 'Check how it went',
    text: <>After you sell, answer one question: did you follow the plan?</>,
  },
]

export function WelcomePage() {
  const navigate = useNavigate()
  const location = useLocation()
  useDocumentShellTheme('light')
  usePageTitle('Manual')

  const [params] = useSearchParams()
  const { user, setShellUser } = useShellAuth()
  const rawFrom = location.state?.from
  const returnTo = rawFrom && typeof rawFrom === 'string' && !rawFrom.startsWith('/welcome')
    ? safeNextPath(rawFrom, '/schedule')
    : (recallNext(params.get('next')) ?? '/schedule')

  function dismissAndNavigate(dest) {
    const saved = dismissWelcome()
    if (user && !user.welcomeDismissedAt) setShellUser({ ...user, welcomeDismissedAt: new Date().toISOString() })
    saved.then((res) => { if (res?.user) setShellUser({ ...user, ...res.user }) })
    forgetNext()
    navigate(dest, { replace: true })
  }

  function openDesk() {
    dismissAndNavigate(returnTo.includes('sample=') ? '/schedule' : returnTo)
  }

  return (
    <div className="cd-shell" data-theme="light">
      <a href="#main-content" className="cd-skip-link">Skip to content</a>
      <header className="cd-topnav">
        <div className="cd-container-1120 cd-topnav-inner">
          <BrandWordmark />
        </div>
      </header>
      <main id="main-content" className="cd-welcome-main" tabIndex={-1}>
        <article className="cd-container-640-center cd-welcome-article">
          <header className="cd-stack-3">
            <h1 className="cd-page-title">Welcome to {BRAND.name}</h1>
            <p className="cd-lead">You’re set up. Here is how a trading day works.</p>
          </header>

          <ol className="cd-welcome-steps">
            {STEPS.map((step, i) => (
              <li key={step.title}>
                <span className="cd-welcome-step-num" aria-hidden="true">{i + 1}</span>
                <div className="cd-stack-1">
                  <h2 className="cd-welcome-step-title">{step.title}</h2>
                  <p>{step.text}</p>
                </div>
              </li>
            ))}
          </ol>

          <p className="cd-small cd-muted">Your risk style sets the amount we suggest for each trade. You can change it on any trade, or in Settings.</p>

          <footer className="cd-section cd-welcome-actions">
            <div className="cd-welcome-btn-row">
              <button type="button" className="cd-btn cd-btn-go" onClick={openDesk}>Start now</button>
            </div>
          </footer>
        </article>
      </main>
      <ShellFooter />
    </div>
  )
}
