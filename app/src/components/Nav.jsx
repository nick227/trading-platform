import { Link, NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { preloadRoute } from '../app/routePreload'
import { authPath, locationPath } from '../app/authDestination'
import ModeBadge from './ModeBadge'
import AccountMenu from './AccountMenu'

// Public destinations are the same before and after sign-in. Signing in adds Dashboard
// and Portfolio, in that order, plus the account menu.
const PUBLIC_DESTINATIONS = Object.freeze([
  { path: '/assets', label: 'Stocks', match: p => p === '/assets' || p.startsWith('/assets/') || p.startsWith('/opportunities') },
  { path: '/analysts', label: 'Analysts', match: p => p.startsWith('/analysts') || p.startsWith('/ai-stock-trader') },
  { path: '/profiles', label: 'Community', match: p => p.startsWith('/profiles') || p.startsWith('/u/') || p.startsWith('/lists') || p.startsWith('/strategies') },
  { path: '/alpha-engine', label: 'Alpha Engine', match: p => p.startsWith('/alpha-engine') },
])
const DASHBOARD = { path: '/dashboard', label: 'Dashboard', match: p => p === '/dashboard' || p.startsWith('/dashboard/') }
const PORTFOLIO = { path: '/portfolio', label: 'Portfolio', match: p => p === '/portfolio' }

function destinationsFor(user) {
  return user ? [DASHBOARD, PORTFOLIO, ...PUBLIC_DESTINATIONS] : [...PUBLIC_DESTINATIONS]
}

function Mark() {
  return (
    <svg className="tl-nav-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="12" stroke="currentColor" strokeWidth="2.2" />
      <path d="M11 16.2l3.2 3.2L21 12.6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function Nav() {
  const { user, sessionLoading, brokerStatus, brokerStatusLoading, brokerStatusError } = useAuth()
  const location = useLocation()
  const destinations = destinationsFor(user)

  return (
    <nav className="tl-nav" aria-label="Main">
      <div className="tl-nav-inner">
        <div className="tl-nav-left">
          <NavLink className="tl-nav-logo" to="/" aria-label="TradeLoom home">
            <Mark />
            <span>TradeLoom</span>
          </NavLink>
          {user && <ModeBadge brokerStatus={brokerStatus} loading={brokerStatusLoading} error={brokerStatusError} />}
        </div>
        {sessionLoading ? null : (
          <div className="tl-nav-right">
            <div className="tl-nav-links">
              {destinations.map(route => {
                const active = route.match(location.pathname)
                return (
                  <Link
                    key={route.path}
                    to={route.path}
                    className={`tl-nav-link${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onMouseEnter={() => preloadRoute(route.path)}
                    onFocus={() => preloadRoute(route.path)}
                    onTouchStart={() => preloadRoute(route.path)}
                  >
                    {route.label}
                  </Link>
                )
              })}
            </div>
            {!user && <Link to={authPath(locationPath(location))} className="tl-nav-link tl-nav-signin">Sign in</Link>}
            <AccountMenu user={user} destinations={destinations} />
          </div>
        )}
      </div>
    </nav>
  )
}
