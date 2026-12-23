import { Link } from 'react-router-dom'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { SessionRuler } from '../shell/SessionRuler.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

const STEPS = [
  { title: 'Plan', text: 'Before the open, add your trades to today’s schedule with an entry, stop and target. We size each one from your risk limit.' },
  { title: 'Watch', text: 'Live shows your levels on the chart and alerts you when price reaches them. You place the order with your broker.' },
  { title: 'Review', text: 'After the close, see which trades went to plan.' },
]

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
          <ol className="cd-home-steps">
            {STEPS.map((step) => (
              <li key={step.title}>
                <strong>{step.title}</strong>
                <span>{step.text}</span>
              </li>
            ))}
          </ol>
          <div className="cd-stack-2">
            <Link to="/signup" className="cd-btn cd-btn-primary">
              Create account
            </Link>
            <p className="cd-note">Free during beta.</p>
          </div>
        </div>
        <div className="cd-home-visual">
          <SessionRuler />
        </div>
      </section>
    </PublicLayout>
  )
}
