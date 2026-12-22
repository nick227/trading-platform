import { Link } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { PageHeader } from '../shell/ShellPrimitives.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'
import { DISCLOSURES } from '../../../server/src/v2/copyTokens.js'

export function PricingPage() {
  usePageTitle('Pricing')
  return (
    <PublicLayout>
      <div className="cd-container-1120 cd-page-pad cd-stack-12">
        <PageHeader
          eyebrow="Pricing"
          title="Straightforward pricing with all risk tools included."
          description="One flat subscription covers planning, alerting, and rule-adherence review."
        />

        <section className="cd-section cd-split-two" aria-label="Plans">
          <div className="cd-stack-6">
            <div className="cd-stack-2">
              <p className="cd-label-mono">Closed beta · Invite only</p>
              <p className="cd-price-figure">$0 / month</p>
              <p className="cd-small cd-muted">
                Open to the first {BRAND.betaCohortRange} active US stock and ETF day traders.
              </p>
            </div>
            <div className="cd-stack-3">
              <p className="cd-small"><strong>Available on day one</strong></p>
              <p className="cd-small cd-muted">
                Schedule, Live, News, custom trade blocks, browser-tab alerts, manual fill tracking, daily loss locks, 10-second stop-widen pause, and capped on-demand Ask AI.
              </p>
              <p className="cd-small"><strong>Rolling out during beta</strong></p>
              <p className="cd-small cd-muted">
                Web Push and Discord or Telegram alerts, Process Calendar Dots, Tilt Tax Ledger, and 90-second check-ins.
              </p>
            </div>
            <div>
              <Link to="/request-access" className="cd-btn cd-btn-primary">
                Request access
              </Link>
            </div>
          </div>

          <div className="cd-stack-6">
            <div className="cd-stack-2">
              <p className="cd-label-mono">Planned public plan</p>
              <p className="cd-price-figure">{BRAND.plannedMonthlyPrice} / month</p>
              <p className="cd-small cd-muted">Flat subscription. Cancel anytime.</p>
            </div>
            <div className="cd-stack-3">
              <p className="cd-small">
                Full access to all planning, alerting, and risk-discipline tools.
              </p>
              <p className="cd-small cd-muted">
                Includes capped monthly Ask AI usage ($25/month platform spend guard during beta; per-user quota finalized before public launch).
              </p>
              <p className="cd-small cd-muted">
                If centralized exchange-licensed market data is enabled later, Professional exchange subscribers pay pass-through exchange fees separately.
              </p>
            </div>
            <div>
              <Link to={DISCLOSURES.path} className="cd-btn cd-btn-secondary">
                {DISCLOSURES.cta}
              </Link>
            </div>
          </div>
        </section>

        <p className="cd-note cd-container-640">
          Flat monthly software fee only. Zero commissions, zero payment for order flow, zero profit-sharing, and zero per-trade fees.
        </p>
      </div>
    </PublicLayout>
  )
}
