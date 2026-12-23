import { BRAND } from '../config/brand.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { PageHeader } from '../shell/ShellPrimitives.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'
import { DISCLOSURES } from '../../../server/src/v2/copyTokens.js'

export function DisclosuresPage() {
  usePageTitle(DISCLOSURES.pageTitle)
  return (
    <PublicLayout>
      <div className="cd-container-1120 cd-page-pad">
        <article className="cd-container-640 cd-stack-8">
          <PageHeader
            eyebrow={DISCLOSURES.eyebrow}
            title="How data, setups, and boundaries work."
            description={`Plain-English description of what ${BRAND.name} provides, what it does not provide, how optional read-only broker sync works, and which items remain under review by securities counsel prior to public launch.`}
            containerClassName="cd-stack-3"
          />

          <nav className="cd-anchor-nav" aria-label="Page sections">
            <a href="#not">What it is not</a>
            <a href="#setups">Morning setups</a>
            <a href="#ai">Ask AI boundaries</a>
            <a href="#labels">Data labels</a>
            <a href="#sync">Broker sync</a>
            <a href="#profiles">Member profiles</a>
            <a href="#risk">Risk notice</a>
          </nav>

          <section id="not" className="cd-stack-3">
            <h2 className="cd-section-title">What {BRAND.name} is not</h2>
            <ul className="cd-list-plain cd-small">
              <li>{BRAND.name} is not a broker-dealer and is not an investment adviser.</li>
              <li>It does not hold custody of customer funds or securities.</li>
              <li>It does not place, route, modify, or cancel brokerage orders. Order execution is not enabled in this release, and linking a broker does not turn execution on.</li>
              <li>It does not pool, cache, or redistribute one user’s broker-authenticated market data to any other user.</li>
            </ul>
          </section>

          <section id="setups" className="cd-stack-3">
            <h2 className="cd-section-title">Morning setups and Idea Lab</h2>
            <p className="cd-small cd-muted">
              Morning starter setups (dayplan/v1) are identical rule-based setups generated uniformly on a regular schedule for every user. They carry the label “Practice · no proven edge” until they pass live forward validation.
            </p>
            <p className="cd-small cd-muted">
              Idea Lab organizes factual chart levels (Price Level), trailing historical similar-day examples with sample counts (Past Days), practice-only ideas capped at $25 with broker ticket text hidden (Long Shot), and official macro and exchange calendar dates (Sit Out).
            </p>
            <p className="cd-note cd-note-amber">
              Pending securities counsel review: confirm the Advisers Act §202(a)(11)(D) publisher’s exclusion and state equivalents for morning starter setups, and confirm disclosure wording for Long Shot practice ideas.
            </p>
          </section>

          <section id="ai" className="cd-stack-3">
            <h2 className="cd-section-title">Ask AI Desk Partner boundaries</h2>
            <p className="cd-small cd-muted">
              Ask AI is optional and on demand only. Every number in a response is checked against server tool data, and unsupported figures are removed before display. Ask AI cannot edit watching or open trades; it proposes Before and After diffs that you choose to apply or ignore.
            </p>
            <div className="cd-table-wrap">
              <table className="cd-table">
                <thead>
                  <tr>
                    <th>Term avoided</th>
                    <th>Workflow phrasing used</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Recommendation</td>
                    <td>Setup and levels</td>
                  </tr>
                  <tr>
                    <td>Buy signal</td>
                    <td>Trigger level reached</td>
                  </tr>
                  <tr>
                    <td>Take / Wait / Skip</td>
                    <td>Matches your rules / Check caution / Conflicts with your rules</td>
                  </tr>
                  <tr>
                    <td>AI pick / Prediction</td>
                    <td>Morning idea / Rule-based setup</td>
                  </tr>
                  <tr>
                    <td>Forecast / Expected return</td>
                    <td>Past examples (not a forecast)</td>
                  </tr>
                  <tr>
                    <td>Coach</td>
                    <td>Session review summary</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="cd-note cd-note-amber">
              Pending securities counsel review: confirm Ask AI rule-consistency wording remains strictly outside individualized investment advice.
            </p>
          </section>

          <section id="labels" className="cd-stack-3">
            <h2 className="cd-section-title">Honest data and feed labels</h2>
            <ul className="cd-list-plain cd-small">
              <li>Live feeds always display LIVE (real-time IEX stream), DELAYED (15-second poll), STALE, or NO FEED. Watch alerts fire only when data is LIVE.</li>
              <li>Every displayed figure names its source: Measured, You said, Opinion, or Your settings.</li>
              <li>End-of-day scoring separates Quick check (live IEX stream, partial market volume) from Official check (full-market SIP bars after close).</li>
            </ul>
          </section>

          <section id="sync" className="cd-stack-3">
            <h2 className="cd-section-title">Read-only broker sync</h2>
            <p className="cd-small cd-muted">
              You may optionally link Alpaca Paper, Alpaca Live, Charles Schwab, or a SnapTrade-supported broker. Linking uses the broker’s OAuth or connection flow. {BRAND.name} never asks for your broker password.
            </p>
            <p className="cd-small cd-muted">
              A linked connection is read-only. {BRAND.name} may read account identifiers, balances, positions, open orders, and executions so your journal, daily loss limits, and session review can use what actually filled. {BRAND.name} does not send orders to the broker. Order execution is not enabled in this release.
            </p>
            <p className="cd-small cd-muted">
              OAuth access tokens, refresh tokens, and any legacy API secrets are encrypted at rest and stored only for your user account. Disconnecting a broker wipes those stored secrets.
            </p>
            <p className="cd-small cd-muted">
              Imported fills that do not match a planned calendar block are recorded as unplanned broker imports. They can still count toward your daily loss limit. They are not treated as a planned trade.
            </p>
            <p className="cd-small cd-muted">
              A broker can show a protective stop only when a stop, stop-limit, or bracket/OCO order is working at the broker. A mental stop is invisible to the broker and to {BRAND.name}. If you rely on a mental stop, the product may ask you to acknowledge “I use a mental stop.” That acknowledgment is a record of what you said. It is not a broker order and it is not protection.
            </p>
            <p className="cd-note cd-note-amber">
              Pending securities counsel review: confirm read-only fill sync and unplanned-import handling do not change federal or state registration analysis.
            </p>
          </section>

          <section id="profiles" className="cd-stack-3">
            <h2 className="cd-section-title">Opt-in member profiles</h2>
            <p className="cd-small cd-muted">
              Member profiles are off until you publish one. You choose whether a profile is private or public.
            </p>
            <p className="cd-small cd-muted">
              A Broker-Verified profile may show closed trades only. Open positions are not published. The default public figures are R-multiples and process facts, not raw dollar profit or loss. Raw dollar amounts stay private unless you separately opt in to show them.
            </p>
            <p className="cd-small cd-muted">
              Broker-Verified means the closed fills on that profile were imported from a linked broker connection. Manually typed fills are not Broker-Verified. Setup track records published by {BRAND.name} are impersonal rule results; they are not your personal trading results.
            </p>
            <p className="cd-note cd-note-amber">
              Pending securities counsel review: confirm public closed-trade R-multiples and the Broker-Verified label.
            </p>
          </section>

          <section id="risk" className="cd-stack-3">
            <h2 className="cd-section-title">Risk notice</h2>
            <p className="cd-small cd-muted">
              Day trading US stocks and ETFs carries substantial risk of loss. You remain solely responsible for every order placed at your broker.
            </p>
            <p className="cd-small cd-muted">
              If you link a broker, read-only sync imports executions for personal journaling and daily loss-limit tracking. You must still monitor open orders and positions in the broker’s own platform. Order execution is not enabled in this release. Pending securities counsel review: confirm read-only fill sync does not change federal or state registration analysis.
            </p>
          </section>
        </article>
      </div>
    </PublicLayout>
  )
}
