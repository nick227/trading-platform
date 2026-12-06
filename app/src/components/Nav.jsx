import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { authPath, locationPath } from '../app/authDestination'
import { loadCommunityWorkspace } from '../features/community/communityApi'
import { prefetchByPath } from '../app/pagePrefetch'
import ModeBadge from './ModeBadge'

// Authenticated navigation focuses on account workspaces. Discovery pages stay public by URL.
const research = { path: '/research', label: 'Research', match: p => p === '/research' || p.startsWith('/research/') }
const stocks = { path: '/assets', label: 'Stocks', match: p => p === '/assets' || p.startsWith('/assets/') || p.startsWith('/opportunities') }
const community = { path: '/profiles', label: 'Community', match: p => p.startsWith('/profiles') || p.startsWith('/u/') || p.startsWith('/lists') || p.startsWith('/strategies') }
// Public discovery, one list for guests.
const guestRoutes = [research, community, stocks, { path: '/ai-stock-trader', label: 'AI Trader', match: p => p.startsWith('/ai-stock-trader'), wide: true }]
const routes = [
  { path: '/portfolio', label: 'Portfolio', match: p => p === '/portfolio' },
  research,
  { path: '/assets', label: 'Stocks', match: p => p === '/assets' || p.startsWith('/assets/') || p.startsWith('/opportunities') },
  { path: '/profiles', label: 'Community', match: p => p.startsWith('/profiles') || p.startsWith('/u/') || p.startsWith('/profile/public') || p.startsWith('/lists') || p.startsWith('/strategies') },
  { path: '/alpha-engine', label: 'Alpha Engine', match: p => p.startsWith('/alpha-engine') },
]

function Mark() {
  return (
    <svg className="tl-nav-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="12" stroke="currentColor" strokeWidth="2.2" />
      <path d="M11 16.2l3.2 3.2L21 12.6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function AccountAvatar({ user, active }) {
  const [href, setHref] = useState('/profile/public')
  useEffect(() => {
    let live = true
    Promise.resolve(loadCommunityWorkspace())
      .then(data => {
        const member = (data?.profiles ?? []).find(profile => profile.profileKind === 'member' && profile.handle)
        if (live && member) setHref(`/u/${member.handle}`)
      })
      .catch(() => {})
    return () => { live = false }
  }, [])
  return (
    <Link to={href} className={`tl-nav-avatar ${active ? 'is-active' : ''}`} aria-label="Your profile" title="Your profile">
      {initials(user)}
    </Link>
  )
}

function initials(user) {
  const name = String(user?.fullName ?? user?.name ?? user?.email ?? '').trim()
  if (!name) return '•'
  const parts = name.includes('@') ? [name[0]] : name.split(/\s+/).slice(0, 2).map((p) => p[0])
  return parts.join('').toUpperCase()
}

export default function Nav() {
  const { user, sessionLoading, brokerStatus, brokerStatusLoading, brokerStatusError } = useAuth()
  const location = useLocation()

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
        <div className="tl-nav-right">
          {sessionLoading ? null : user ? (
            <>
              {routes.map((route) => {
                const active = route.match(location.pathname)
                return (
                  <Link
                    key={route.path}
                    to={route.path}
                    className={`tl-nav-link ${active ? 'is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onMouseEnter={() => prefetchByPath(route.path)}
                  >
                    {route.label}
                  </Link>
                )
              })}
              {(user.role === 'admin' || user.role === 'operator') && (
                <Link
                  to="/admin"
                  className={`tl-nav-link ${location.pathname.startsWith('/admin') ? 'is-active' : ''}`}
                  aria-current={location.pathname.startsWith('/admin') ? 'page' : undefined}
                >
                  Admin
                </Link>
              )}
              <AccountAvatar user={user} active={['/u/', '/profile', '/bots', '/research-partners', '/buy-lists', '/agents', '/schedule'].some(prefix => location.pathname.startsWith(prefix))} />
            </>
          ) : (
            <>
              {guestRoutes.map(route => {
                const active = route.match(location.pathname)
                return <Link key={route.path} to={route.path} className={`tl-nav-link${active ? ' is-active' : ''}${route.wide ? ' tl-nav-link--wide' : ''}`} aria-current={active ? 'page' : undefined}>{route.label}</Link>
              })}
              <Link to={authPath(locationPath(location))} className="tl-nav-link">Sign in</Link>
            </>
          )}
        </div>
      </div>
    </nav>
  )
}
