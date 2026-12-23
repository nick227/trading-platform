import { Link } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { usePageTitle } from '../shell/useShellHelpers.js'

export function HomePage() {
  usePageTitle(null)
  return (
    <PublicLayout mainClassName="cd-home-main">
      <section className="cd-container-1120 cd-home-copy" aria-label="Introduction">
        <h1 className="cd-display">{BRAND.name} recommends day trades and helps you plan, watch, and review them.</h1>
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
