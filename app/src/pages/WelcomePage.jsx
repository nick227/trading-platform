import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { safeNextPath, recallNext, forgetNext } from '../shell/authUtils.js'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { BrandWordmark, ShellFooter } from '../shell/ShellChrome.jsx'
import { LifecycleSchematic } from '../shell/LifecycleSchematic.jsx'
import { dismissWelcome } from '../shell/welcomeState.js'
import { useDocumentShellTheme, usePageTitle } from '../shell/useShellHelpers.js'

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
          <header className="cd-stack-4">
            <p className="cd-label-mono">Desk manual</p>
            <h1 className="cd-page-title">How {BRAND.name} operates</h1>
            <p className="cd-lead">
              {BRAND.name} is planning and execution-tracking software for US equities and ETFs. It organizes your trade windows, calculates share size from your configured risk limits, monitors live trigger levels, and records fills separately from your brokerage account.
            </p>
          </header>

          <div className="cd-welcome-figure">
            <LifecycleSchematic />
          </div>

          <section className="cd-section cd-welcome-prose" aria-labelledby="welcome-planning">
            <h2 id="welcome-planning" className="cd-section-title">Planning the session</h2>
            <p>
              The workspace is built around three linked views—Schedule, Live, and News—that share a single selected trading day and active symbol. Before or during the session, ideas begin in the Unscheduled tray, either written by hand or surfaced from Idea Lab, and remain inert until you assign them a time window on the Schedule timeline.
            </p>
            <p>
              Placing a block on the timeline locks its share count from two inputs: the risk-per-trade dollar amount active when the block is placed, and the distance between your planned entry and stop price. Scheduled macro releases and watchlist earnings appear alongside the timeline and in News, where headlines are listed chronologically without scoring or commentary.
            </p>
          </section>

          <section className="cd-section cd-welcome-prose" aria-labelledby="welcome-execution">
            <h2 id="welcome-execution" className="cd-section-title">Watching levels and the broker boundary</h2>
            <p>
              A planned block becomes active only when you switch it to Watching. Watch alerts evaluate real-time price prints from the IEX stream and fire exclusively when a symbol’s feed state reads LIVE; symbols above the streaming slot limit fall back to a 15-second delayed poll labeled DELAYED, and alerts remain paused whenever a feed is delayed, stale, or unavailable.
            </p>
            <p>
              {BRAND.name} does not route, modify, or cancel brokerage orders. When a level is active, the Live view formats the bracket order ticket from your planned entry, stop, and target so you can copy it into your broker. Recording your actual entry and exit fills back in Live updates your session profit and loss, slippage, maximum excursion figures, and remaining risk budget.
            </p>
          </section>

          <section className="cd-section cd-welcome-prose" aria-labelledby="welcome-limits">
            <h2 id="welcome-limits" className="cd-section-title">How session limits behave</h2>
            <p>
              Your risk profile governs the session through fixed numerical boundaries: planned risk per trade, a daily loss limit, a maximum trade count, a consecutive-loss stop, a post-loss cooldown timer, and a close-out buffer before the market close. The budget bar at the top of Schedule tracks realized losses, active risk across watching and open positions, and planned risk on remaining windows against that daily limit. The daily loss limit is measured strictly from realized losses and active risk for the session; realized gains do not expand it.
            </p>
            <p>
              Changes to risk limits follow an asymmetric schedule while the market is open. Tighter limits take effect immediately, whereas looser limits are queued and apply automatically at the next trading session’s open. Widening a stop on an open trade recalculates the additional dollar exposure, applies a 10-second confirmation delay, and logs any loss beyond the original planned risk as Tilt Tax during session review. All market hours, early-close half-days, and daily resets follow Eastern Time, regardless of the display time zone selected in Settings.
            </p>
          </section>

          <footer className="cd-section cd-welcome-actions">
            <p className="cd-small cd-muted">You can reopen this manual anytime from the desk header.</p>
            <button type="button" className="cd-btn cd-btn-primary" onClick={openDesk}>
              Open the desk
            </button>
          </footer>
        </article>
      </main>
      <ShellFooter />
    </div>
  )
}
