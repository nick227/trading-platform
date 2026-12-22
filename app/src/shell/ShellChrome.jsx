import { Link } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { DISCLOSURES } from '../../../server/src/v2/copyTokens.js'

export function BrandWordmark() {
  const raw = BRAND.wordmark
  const hasDot = raw.endsWith('.')
  const stem = hasDot ? raw.slice(0, -1) : raw
  return (
    <Link to="/" className="cd-wordmark" aria-label={BRAND.name}>
      {stem}
      {hasDot && <span className="cd-wordmark-dot">.</span>}
    </Link>
  )
}

export function ShellFooter() {
  return (
    <footer className="cd-footer">
      <div className="cd-container-1120 cd-footer-inner">
        <p>Planning and risk-discipline software only. Not investment advice or a broker.</p>
        <nav className="cd-footer-links" aria-label="Legal">
          <Link to={DISCLOSURES.path}>{DISCLOSURES.footerLabel}</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
        </nav>
      </div>
    </footer>
  )
}
