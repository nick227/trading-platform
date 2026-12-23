import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { safeNextPath, recallNext, forgetNext } from '../shell/authUtils.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { BrandWordmark, ShellFooter } from '../shell/ShellChrome.jsx'
import { dismissWelcome } from '../shell/welcomeState.js'
import { useDocumentShellTheme, usePageTitle } from '../shell/useShellHelpers.js'

const STEPS = [
  {
    title: 'Pick your trades',
    text: <>Each morning, new trade ideas appear in the <b>Unscheduled</b> tray. Each one has an entry, a stop, and a target. Click <b>Add to schedule</b> on the ones you want.</>,
  },
  {
    title: 'Start watching',
    text: <>Open a trade and click <b>Start watching</b>. The desk alerts you when the price reaches your entry.</>,
  },
  {
    title: 'Place the order with your broker',
    text: <>Click <b>Copy order</b> and paste it into your broker. The desk does not place orders for you.</>,
  },
  {
    title: 'Record your fills',
    text: <>After you buy or sell, click <b>Record buy</b> or <b>Record sale</b>. This keeps your daily totals and limits accurate.</>,
  },
  {
    title: 'Review the trade',
    text: <>When a trade is done, click <b>Review</b> to see how it went against your plan.</>,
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

  function openDesk() {
    const saved = dismissWelcome()
    if (user && !user.welcomeDismissedAt) setShellUser({ ...user, welcomeDismissedAt: new Date().toISOString() })
    saved.then((res) => { if (res?.user) setShellUser({ ...user, ...res.user }) })
    forgetNext()
    navigate(returnTo, { replace: true })
  }

  return (
    <div className="cd-shell" data-theme="light">
      <a href="#main-content" className="cd-skip-link">Skip to content</a>
      <header className="cd-topnav">
        <div className="cd-container-1120 cd-topnav-inner">
          <BrandWordmark />
          <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={openDesk}>
            Open the desk
          </button>
        </div>
      </header>
      <main id="main-content" className="cd-welcome-main" tabIndex={-1}>
        <article className="cd-container-640-center cd-welcome-article">
          <header className="cd-stack-3">
            <h1 className="cd-page-title">Welcome to {BRAND.name}</h1>
            <p className="cd-lead">Here is how a trading day works on the desk.</p>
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

          <section className="cd-stack-3" aria-labelledby="welcome-limits">
            <h2 id="welcome-limits" className="cd-section-title">Your limits</h2>
            <ul className="cd-welcome-limits">
              <li>Each trade is sized from the risk amount you set.</li>
              <li>After a losing trade, alerts pause for a short cooldown.</li>
              <li>When you reach your daily loss limit, the desk stops new trades for the day.</li>
              <li>You can change your limits anytime in Settings.</li>
            </ul>
          </section>

          <footer className="cd-section cd-welcome-actions">
            <p className="cd-small cd-muted">To read this again, choose Manual in the account menu.</p>
            <button type="button" className="cd-btn cd-btn-go" onClick={openDesk}>
              Open the desk
            </button>
          </footer>
        </article>
      </main>
      <ShellFooter />
    </div>
  )
}
