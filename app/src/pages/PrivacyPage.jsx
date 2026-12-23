import { BRAND } from '../config/brand.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

const SECTIONS = [
  {
    title: '1. Data we collect',
    body: 'We store account details (email, name, password hash), preferences (display time zone, alert settings), watchlist symbols, risk rules, trade plans, manual fills, check-ins, and basic session security metadata such as browser label and IP address. If you link a broker, we also store connection metadata (provider, paper or live environment, broker account identifier, granted scopes, token expiry times, connection status) and imported broker records needed for journaling and daily loss limits, including executions, positions, open orders, unplanned broker imports, and any “I use a mental stop” acknowledgment you submit. If you opt in to a member profile, we store the profile fields you publish and the closed-trade figures you choose to show.',
  },
  {
    title: '2. Broker OAuth tokens and quotes',
    body: 'Broker OAuth tokens, SnapTrade connection secrets, and any legacy API secrets are encrypted at rest (AES-256-GCM) and scoped strictly to your user account. We never collect or store your broker password. We use those credentials only to read the linked account for your journaling and risk tracking, or, in a later quotes release, to fetch quotes for your own session. Quotes fetched using your credentials are never written to shared tables or shown to any other user. Disconnecting a broker wipes the stored secrets for that connection. Schwab refresh authorization expires on the broker’s cycle; we store the expiry time so we can ask you to reconnect. Order execution is not enabled in this release; stored tokens are not used to place orders.',
  },
  {
    title: '3. Unplanned imports, mental-stop acknowledgments, and profiles',
    body: 'Unplanned broker imports are stored on your account like other fills. A mental-stop acknowledgment stores the time and the statement you confirmed; it does not store a broker stop order that does not exist. Member profiles are private by default. If you publish, we show only the fields you opt in to show. Closed-trade R-multiples may appear on a Broker-Verified public profile; raw dollar profit and loss stay private unless you opt in to show dollars.',
  },
  {
    title: '4. Ask AI handling',
    body: 'Prompts are sent only when you ask a question or click an action. Requests include the active block, budget summary, and attached headlines or notes needed to answer. Turns are stored for your review and server-side number verification.',
  },
  {
    title: '5. Cookies and retention',
    body: 'We use a first-party HttpOnly session cookie to keep you signed in. We do not use advertising trackers or third-party behavioral analytics. Session rows expire automatically after inactivity or maximum lifetime.',
  },
  {
    title: '6. Export and deletion controls',
    body: 'You can export your records as JSON or CSV, disconnect a broker, unpublish a member profile, and delete your account anytime from Account settings. Disconnecting a broker deletes stored tokens for that connection. Unpublishing a profile removes it from public view. Deletion revokes active sessions and broker tokens immediately and queues personal data removal, including imported broker records and profile publications, subject to records we must keep for security or law.',
  },
  {
    title: '7. Sub-processors and contact',
    body: `The final public list of hosting, email delivery, error monitoring, AI API, billing, and broker-sync vendors will be published before general availability. Broker-sync vendors may include Alpaca, Charles Schwab, and SnapTrade when those connections are enabled. Contact: ${BRAND.supportEmail}.`,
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
