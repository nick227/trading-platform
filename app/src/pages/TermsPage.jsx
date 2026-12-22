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
    body: `${BRAND.name} provides self-directed planning, alerting, and journaling software. It does not provide brokerage execution, investment advice, tax advice, or legal advice.`,
  },
  {
    title: '3. Subscriptions and cancellation',
    body: `Closed beta accounts are free. After public launch, the planned subscription is ${BRAND.plannedMonthlyPrice} per month flat, cancel anytime. Access continues through the end of the paid period. No commissions or per-trade fees apply.`,
  },
  {
    title: '4. Market data and non-redistribution',
    body: 'You may not scrape, pool, resell, or redistribute quotes, bars, or setup feeds displayed inside the workspace. Any broker OAuth connection you link is strictly for your own authenticating account.',
  },
  {
    title: '5. Acceptable use',
    body: 'Do not automate abusive watchlist edits or backfill requests, share invite codes beyond their intended recipient, or attempt to access another user’s account or trading records.',
  },
  {
    title: '6. Service availability and third-party feeds',
    body: 'Alerts depend on live market data feeds and network delivery. Always monitor open orders and positions directly inside your brokerage platform.',
  },
  {
    title: '7. Termination and account deletion',
    body: 'You may delete your account anytime from Account settings. Accounts that violate these terms or security rules may be suspended.',
  },
  {
    title: '8. Limitation of liability and contact',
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
