import { useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { BRAND } from '../config/brand.js'

const NAV_LINKS = [
  { to: '/about', label: 'How it works' },
  { to: '/disclosures', label: 'Methodology' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/status', label: 'Status' },
]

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
          <Link to="/disclosures">Disclosures</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
        </nav>
      </div>
    </footer>
  )
}

export function PublicLayout({ children, mainClassName = 'cd-main' }) {
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)

  const goSignIn = () => {
    setMenuOpen(false)
    navigate('/login')
  }

  return (
    <div className="cd-shell" data-theme="light">
      <header className="cd-topnav">
        <div className="cd-container-1120 cd-topnav-inner">
          <BrandWordmark />
          <nav className="cd-nav-links" aria-label="Primary">
            {NAV_LINKS.map((item) => (
              <NavLink key={item.to} to={item.to} className="cd-nav-link">
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="cd-nav-actions">
            <button type="button" className="cd-btn cd-btn-ghost" onClick={goSignIn}>
              Sign in
            </button>
            <Link to="/request-access" className="cd-btn cd-btn-primary">
              Request access
            </Link>
          </div>
          <button
            type="button"
            className="cd-btn cd-btn-secondary cd-btn-sm cd-nav-toggle"
            aria-expanded={menuOpen}
            aria-controls="cd-mobile-nav"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>
      </header>
      {menuOpen && (
        <nav id="cd-mobile-nav" className="cd-mobile-menu" aria-label="Mobile navigation">
          {NAV_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className="cd-btn cd-btn-ghost"
              onClick={() => setMenuOpen(false)}
            >
              {item.label}
            </NavLink>
          ))}
          <hr className="cd-divider" />
          <button type="button" className="cd-btn cd-btn-ghost" onClick={goSignIn}>
            Sign in
          </button>
          <Link
            to="/request-access"
            className="cd-btn cd-btn-primary"
            onClick={() => setMenuOpen(false)}
          >
            Request access
          </Link>
        </nav>
      )}
      <main className={mainClassName}>{children}</main>
      <ShellFooter />
    </div>
  )
}
