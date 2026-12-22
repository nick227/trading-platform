import { Link } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { PageHeader } from '../shell/ShellPrimitives.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

export function AboutPage() {
  usePageTitle('How it works')
  return (
    <PublicLayout>
      <div className="cd-container-1120 cd-page-pad">
        <article className="cd-container-640 cd-stack-8">
          <PageHeader
            eyebrow="How it works"
            title="Structured planning software between your research and your broker."
            description={`${BRAND.name} organizes US equity and ETF trading around a single market session. It calculates share counts from configured risk limits, monitors trigger levels, and logs execution records separately from your brokerage account.`}
            containerClassName="cd-stack-3"
          />

          <section className="cd-section cd-stack-4" aria-labelledby="workflow-heading">
            <h2 id="workflow-heading" className="cd-section-title">The session workflow</h2>
            <p className="cd-small">
              The workspace consists of three linked views—Schedule, Live, and News—that share a single selected trading day and active symbol. Unscheduled drafts and morning ideas remain inert in the Unscheduled tray until they are assigned a time window on the Schedule timeline. Placing a block locks its share count from the active risk-per-trade dollar amount and the distance between the planned entry and stop price.
            </p>
            <p className="cd-small cd-muted">
              During the session, Live displays the active symbol’s chart alongside its planned entry, stop, and target levels, and formats a bracket order ticket to copy into a brokerage platform. News lists Alpaca headlines chronologically without scoring or interpretation, alongside scheduled macroeconomic releases and watchlist earnings dates. After the close, the review drawer records slippage, maximum favorable and adverse excursion from 1-minute bars, and whether the plan was followed.
            </p>
          </section>

          <section className="cd-section cd-stack-4" aria-labelledby="boundaries-heading">
            <h2 id="boundaries-heading" className="cd-section-title">Session rules and boundaries</h2>
            <p className="cd-small">
              Watch alerts evaluate real-time IEX price prints and fire only when a symbol’s feed state reads LIVE. Symbols beyond the streaming slot limit fall back to a 15-second delayed poll labeled DELAYED, during which watch alerts remain paused. All session boundaries, early-close half-days, and daily resets follow Eastern Time (America/New_York), independent of the display time zone selected in Settings.
            </p>
            <p className="cd-small cd-muted">
              The daily loss limit is fixed per session and is not expanded by realized gains. After a losing exit is recorded, new watch alerts pause for the configured cooldown duration. Widening a stop on an open position displays the revised dollar exposure, requires a 10-second confirmation delay, and records any excess loss as Tilt Tax during session review. While the market is open, tighter risk limits take effect immediately and looser limits take effect at the next trading day’s open.
            </p>
          </section>

          <section className="cd-section cd-stack-4" aria-labelledby="scope-heading">
            <h2 id="scope-heading" className="cd-section-title">Scope and beta rollout</h2>
            <p className="cd-small">
              Version 1 does not replace full charting platforms, display confidence percentages on setups or AI outputs, publish raw-dollar leaderboards, place live brokerage orders, or place core risk limits behind a paywall. Additional workflow features—including Process Calendar Dots (Clean, Minor slip, Rule break), the Tilt Tax Ledger, server-side push alerts (Web Push, Discord, or Telegram), and optional morning and evening check-ins—are rolling out during the closed beta.
            </p>
            <div>
              <Link to="/request-access" className="cd-btn cd-btn-primary">
                Request access
              </Link>
            </div>
          </section>
        </article>
      </div>
    </PublicLayout>
  )
}
