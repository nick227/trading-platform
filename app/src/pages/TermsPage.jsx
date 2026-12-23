import { BRAND } from '../config/brand.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

const SECTIONS = [
  {
    title: '1. Eligibility and account security',
    body: 'You must be at least 18 years old to use the service. Each account is for one person. You are responsible for keeping your password, two-factor recovery codes, and invite links private.',
  },
  {
    title: '2. Software-only service',
    body: `${BRAND.name} provides self-directed planning, alerting, and journaling software. It does not provide brokerage execution, investment advice, tax advice, or legal advice. Order execution is not enabled in this release.`,
  },
  {
    title: '3. Optional read-only broker connections',
    body: 'You may optionally link Alpaca Paper, Alpaca Live, Charles Schwab, or a SnapTrade-supported broker through that provider’s authorization flow. You authorize CadenceDesk to read account, position, order, and execution information for your own linked account. You do not authorize CadenceDesk to place, route, modify, or cancel orders. We may suspend or refuse a connection that requests trading permission. Disconnecting a broker ends further reads and deletes stored tokens for that connection. Order execution is not enabled in this release.',
  },
  {
    title: '4. Unplanned imports and mental stops',
    body: 'Executions imported from your broker that do not match a planned calendar block are stored as unplanned broker imports and may affect your daily loss-limit tracking. CadenceDesk cannot see a mental stop. If you acknowledge that you use a mental stop, that acknowledgment records your statement only. It does not create a broker order. You remain solely responsible for orders and protective stops at your broker.',
  },
  {
    title: '5. Subscriptions and cancellation',
    body: `Closed beta accounts are free. After public launch, the planned subscription is ${BRAND.plannedMonthlyPrice} per month flat, cancel anytime. Access continues through the end of the paid period. No commissions or per-trade fees apply.`,
  },
  {
    title: '6. Market data and non-redistribution',
    body: 'You may not scrape, pool, resell, or redistribute quotes, bars, or setup feeds displayed inside the workspace. Any broker OAuth or SnapTrade connection you link is strictly for your own authenticating account. Tokens and secrets from that connection are stored encrypted and are not shared with other users.',
  },
  {
    title: '7. Opt-in member profiles',
    body: 'Member profiles are optional and private until you publish them. If you publish a Broker-Verified profile, you instruct CadenceDesk to show closed trades only, using R-multiples by default. Raw dollar results stay private unless you opt in to show them. You may unpublish a profile. Broker-Verified figures require a linked broker import; they are not a CadenceDesk endorsement of future results. You are responsible for what you choose to publish.',
  },
  {
    title: '8. Acceptable use',
    body: 'Do not automate abusive watchlist edits or backfill requests, share invite codes beyond their intended recipient, or attempt to access another user’s account or trading records.',
  },
  {
    title: '9. Service availability and third-party feeds',
    body: 'Alerts and broker sync depend on live market data, broker APIs, and network delivery. Sync can lag, fail, or require you to reconnect (Schwab refresh authorization expires on a short broker-imposed cycle). Always monitor open orders and positions directly inside your brokerage platform. CadenceDesk order execution is not enabled in this release.',
  },
  {
    title: '10. Termination and account deletion',
    body: 'You may disconnect a broker or delete your account anytime from settings. Disconnecting a broker deletes stored tokens for that connection. Deleting your account revokes sessions and broker tokens and queues removal of personal data, subject to records we must keep for security or law. Accounts that violate these terms or security rules may be suspended.',
  },
  {
    title: '11. Limitation of liability and contact',
    body: `Legal entity: ${BRAND.legalEntity}. Governing law, dispute resolution, and final liability terms will be inserted after legal review. Questions: ${BRAND.supportEmail}.`,
  },
]

export function TermsPage() {
  usePageTitle('Terms')
  return (
    <PublicLayout>
      <div className="cd-container-1120 cd-page-pad">
        <article className="cd-container-640 cd-stack-6">
          <header className="cd-stack-2">
            <p className="cd-label-mono">Terms of service</p>
            <h1 className="cd-page-title">Terms of service outline</h1>
            <p className="cd-note cd-note-amber">
              Draft outline pending attorney review before public launch.
            </p>
          </header>
          {SECTIONS.map((s) => (
            <section key={s.title} className="cd-stack-2">
              <h2 className="cd-section-title">{s.title}</h2>
              <p className="cd-small cd-muted">{s.body}</p>
            </section>
          ))}
        </article>
      </div>
    </PublicLayout>
  )
}
