import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { BrandWordmark, ShellFooter } from './ShellChrome.jsx'
import { useShellAuth } from './shellAuthContext.js'
import { useDocumentShellTheme } from './useShellHelpers.js'
import { DISCLOSURES } from '../../../server/src/v2/copyTokens.js'

const NAV_LINKS = [
  { to: '/about', label: 'How it works' },
  { to: DISCLOSURES.path, label: DISCLOSURES.navLabel },
  { to: '/pricing', label: 'Pricing' },
  { to: '/status', label: 'Status' },
]

export function PublicLayout({ children, mainClassName = 'cd-main', theme = 'light' }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useShellAuth()
  useDocumentShellTheme(theme)

  // Keying menu open state to the active pathname closes the drawer automatically on route changes.
  const [menuPath, setMenuPath] = useState(null)
  const menuOpen = menuPath === location.pathname
  const toggleRef = useRef(null)
  const navRef = useRef(null)
  const wasOpenOnPathRef = useRef(null)

  useEffect(() => {
    if (menuOpen) {
      wasOpenOnPathRef.current = location.pathname
      navRef.current?.querySelector('a, button')?.focus()
      return
    }
    if (wasOpenOnPathRef.current === location.pathname) {
      toggleRef.current?.focus()
    }
    wasOpenOnPathRef.current = null
  }, [menuOpen, location.pathname])

  useEffect(() => {
    if (!menuOpen) return undefined
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMenuPath(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [menuOpen])

  const goSignIn = () => {
    setMenuPath(null)
    navigate('/login')
  }

  return (
    <div className="cd-shell" data-theme={theme}>
      <a href="#main-content" className="cd-skip-link">
        Skip to content
      </a>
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
            {user ? (
              <Link to="/schedule" className="cd-btn cd-btn-primary">
                Open desk
              </Link>
            ) : (
              <>
                <button type="button" className="cd-btn cd-btn-ghost" onClick={goSignIn}>
                  Sign in
                </button>
                <Link to="/request-access" className="cd-btn cd-btn-primary">
                  Request access
                </Link>
              </>
            )}
          </div>
          <button
            ref={toggleRef}
            type="button"
            className="cd-btn cd-btn-secondary cd-btn-sm cd-nav-toggle"
            aria-expanded={menuOpen}
            aria-controls="cd-mobile-nav"
            onClick={() => setMenuPath(menuOpen ? null : location.pathname)}
          >
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>
      </header>
      {menuOpen && (
        <nav ref={navRef} id="cd-mobile-nav" className="cd-mobile-menu" aria-label="Mobile navigation">
          {NAV_LINKS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className="cd-btn cd-btn-ghost"
              onClick={() => setMenuPath(null)}
            >
              {item.label}
            </NavLink>
          ))}
          <hr className="cd-divider" />
          {user ? (
            <Link
              to="/schedule"
              className="cd-btn cd-btn-primary"
              onClick={() => setMenuPath(null)}
            >
              Open desk
            </Link>
          ) : (
            <>
              <button type="button" className="cd-btn cd-btn-ghost" onClick={goSignIn}>
                Sign in
              </button>
              <Link
                to="/request-access"
                className="cd-btn cd-btn-primary"
                onClick={() => setMenuPath(null)}
              >
                Request access
              </Link>
            </>
          )}
        </nav>
      )}
      <main id="main-content" className={mainClassName} tabIndex={-1}>
        {children}
      </main>
      <ShellFooter />
    </div>
  )
}
