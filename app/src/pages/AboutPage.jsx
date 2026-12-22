import { Link } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'

export function AboutPage() {
  return (
    <PublicLayout>
      <div className="cd-container-1120 cd-page-pad cd-stack-12">
        <header className="cd-container-640 cd-stack-4">
          <p className="cd-label-mono">How it works</p>
          <h1 className="cd-page-title">
            A structured daily workspace between your watchlist and your broker.
          </h1>
          <p className="cd-muted">
            {BRAND.name} focuses on the open market session itself: setting clear limits before the bell, checking entries against your rules while price moves, and reviewing habits after the close.
          </p>
        </header>

        <section className="cd-section cd-stack-6" aria-labelledby="phases-heading">
          <h2 id="phases-heading" className="cd-section-title">Three phases of a trading day</h2>
          <div className="cd-phase-grid">
            <div className="cd-stack-2">
              <p className="cd-label-mono">01 · Before the open</p>
              <p className="cd-small">
                Place one to three defined trade windows on your calendar, sized to your dollar risk limit. Incomplete drafts stay in the Unscheduled Ideas tray until ready.
              </p>
            </div>
            <div className="cd-stack-2">
              <p className="cd-label-mono">02 · During the session</p>
              <p className="cd-small">
                Open Live when a block is active to watch price against your planned levels. Receive alerts when price reaches your trigger level, record your fills, and pause before widening a stop.
              </p>
            </div>
            <div className="cd-stack-2">
              <p className="cd-label-mono">03 · After the close</p>
              <p className="cd-small">
                Review rule adherence separately from profit and loss so clean losses and rule-breaking wins are easy to tell apart.
              </p>
            </div>
          </div>
        </section>

        <section className="cd-section cd-container-640 cd-stack-4" aria-labelledby="views-heading">
          <h2 id="views-heading" className="cd-section-title">Three focused views</h2>
          <p className="cd-muted">
            Schedule, Live, and News share one selected day and one active symbol. You can display times in Eastern, Central, Mountain, or Pacific time, while market session boundaries and early-close half-days always follow Eastern Time (America/New_York).
          </p>
        </section>

        <section className="cd-section cd-container-640 cd-stack-4" aria-labelledby="guardrails-heading">
          <h2 id="guardrails-heading" className="cd-section-title">Built-in guardrails</h2>
          <ul className="cd-list-plain cd-small">
            <li>Share counts are sized to your dollar risk limit before a block can watch or alert.</li>
            <li>After a losing trade, a 10-minute cooldown pauses new watch alerts.</li>
            <li>Widening a stop on an open trade shows the extra dollar loss and requires a 10-second pause first.</li>
            <li>During market hours, stricter risk limits apply right away. Looser limits wait until the next trading day.</li>
          </ul>
        </section>

        <section className="cd-section cd-container-640 cd-stack-4" aria-labelledby="rollout-heading">
          <h2 id="rollout-heading" className="cd-section-title">Rolling out during beta</h2>
          <p className="cd-muted cd-small">
            These features are scheduled to roll out during the closed beta: Process Calendar Dots (Clean, Minor slip, Rule break), the Tilt Tax Ledger, server-side push alerts (Web Push and Discord or Telegram), and 90-second morning and evening check-ins.
          </p>
        </section>

        <section className="cd-section cd-container-640 cd-stack-4" aria-labelledby="non-goals-heading">
          <h2 id="non-goals-heading" className="cd-section-title">What {BRAND.name} does not build</h2>
          <ul className="cd-list-plain cd-small">
            <li>No full charting replacement. Keep your preferred charting platform for deep chart study.</li>
            <li>No confidence percentages on setups or AI responses.</li>
            <li>No raw-dollar public leaderboards.</li>
            <li>No automated live-money order execution in version 1.</li>
            <li>No paywall on core risk limits.</li>
          </ul>
          <div>
            <Link to="/request-access" className="cd-btn cd-btn-primary">
              Request access
            </Link>
          </div>
        </section>
      </div>
    </PublicLayout>
  )
}
