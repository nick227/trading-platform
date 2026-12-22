import { Link } from 'react-router-dom'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { SessionRuler } from '../shell/SessionRuler.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

export function HomePage() {
  usePageTitle(null)
  return (
    <PublicLayout mainClassName="cd-home-main">
      <section className="cd-container-1120 cd-home-grid" aria-label="Introduction">
        <div className="cd-home-copy">
          <h1 className="cd-display">
            A calmer way
            <br />
            to day trade.
          </h1>
          <p className="cd-lead">A daily planner built around the market session.</p>
          <p className="cd-note cd-home-note">
            Plan your trades before the open and track whether you followed your rules. No trade recommendations.
          </p>
          <Link to="/request-access" className="cd-btn cd-btn-primary">
            Request access
          </Link>
        </div>
        <div className="cd-home-visual">
          <SessionRuler />
        </div>
      </section>
    </PublicLayout>
  )
}
