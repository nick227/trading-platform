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
            description={`Plain-English description of what ${BRAND.name} provides, what it does not provide, and which items remain under review by securities counsel prior to public launch.`}
            containerClassName="cd-stack-3"
          />

          <nav className="cd-anchor-nav" aria-label="Page sections">
            <a href="#not">What it is not</a>
            <a href="#setups">Morning setups</a>
            <a href="#ai">Ask AI boundaries</a>
            <a href="#labels">Data labels</a>
            <a href="#risk">Risk notice</a>
          </nav>

          <section id="not" className="cd-stack-3">
            <h2 className="cd-section-title">What {BRAND.name} is not</h2>
            <ul className="cd-list-plain cd-small">
              <li>{BRAND.name} is not a broker-dealer and is not an investment adviser.</li>
              <li>It does not hold custody of customer funds or securities.</li>
              <li>It does not place, route, modify, or cancel live brokerage orders in version 1.</li>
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

          <section id="risk" className="cd-stack-3">
            <h2 className="cd-section-title">Risk notice and future read-only sync</h2>
            <p className="cd-small cd-muted">
              Day trading US stocks and ETFs carries substantial risk of loss. You remain solely responsible for every order placed at your broker.
            </p>
            <p className="cd-small cd-muted">
              Optional future read-only broker OAuth sync imports executions solely for personal journaling and daily loss-limit tracking. Pending securities counsel review: confirm read-only fill sync does not change federal or state registration analysis.
            </p>
          </section>
        </article>
      </div>
    </PublicLayout>
  )
}
