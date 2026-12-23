import { Link } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

const STEPS = [
  {
    title: 'Plan',
    text: 'Each morning, the app recommends trades, each with an entry, a stop, a target, and a time window. Add the ones you want to your schedule. The app sets the share count from your risk limit.',
  },
  {
    title: 'Watch',
    text: 'During the session, the Live view shows your levels on the chart and alerts you when the price reaches them. You place orders with your own broker.',
  },
  {
    title: 'Review',
    text: 'After the close, compare each trade with your plan.',
  },
]

export function HomePage() {
  usePageTitle(null)
  return (
    <PublicLayout mainClassName="cd-home-main">
      <section className="cd-container-1120 cd-home-copy" aria-label="Introduction">
        <h1 className="cd-display">{BRAND.name} recommends day trades and helps you plan, watch, and review them.</h1>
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
          <p className="cd-small cd-muted">Free during the beta.</p>
        </div>
      </section>
    </PublicLayout>
  )
}
