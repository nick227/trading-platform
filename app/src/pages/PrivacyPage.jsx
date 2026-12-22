import { BRAND } from '../config/brand.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

const SECTIONS = [
  {
    title: '1. Data we collect',
    body: 'We store account details (email, name, password hash), preferences (display time zone, alert settings), watchlist symbols, risk rules, trade plans, manual fills, check-ins, and basic session security metadata such as browser label and IP address.',
  },
  {
    title: '2. Broker OAuth tokens and quotes',
    body: 'OAuth tokens are encrypted at rest and scoped strictly to your user account. We never collect or store your broker password. Quotes fetched using your OAuth token are never written to shared tables or shown to any other user.',
  },
  {
    title: '3. Ask AI handling',
    body: 'Prompts are sent only when you ask a question or click an action. Requests include the active block, budget summary, and attached headlines or notes needed to answer. Turns are stored for your review and server-side number verification.',
  },
  {
    title: '4. Cookies and retention',
    body: 'We use a first-party HttpOnly session cookie to keep you signed in. We do not use advertising trackers or third-party behavioral analytics. Session rows expire automatically after inactivity or maximum lifetime.',
  },
  {
    title: '5. Export and deletion controls',
    body: 'You can export your records as JSON or CSV and delete your account anytime from Account settings. Deletion revokes active sessions and broker tokens immediately and queues personal data removal.',
  },
  {
    title: '6. Sub-processors and contact',
    body: `The final public list of hosting, email delivery, error monitoring, AI API, billing, and broker-sync vendors will be published before general availability. Contact: ${BRAND.supportEmail}.`,
  },
]

export function PrivacyPage() {
  usePageTitle('Privacy')
  return (
    <PublicLayout>
      <div className="cd-container-1120 cd-page-pad">
        <article className="cd-container-640 cd-stack-6">
          <header className="cd-stack-2">
            <p className="cd-label-mono">Privacy policy</p>
            <h1 className="cd-page-title">Privacy policy outline</h1>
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
