import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { loadCommunityWorkspace } from '../features/community/communityApi'
import { useResource } from '../data/useResource'

// Personal places, in one menu. Research Partner lives here while its AI is turned off.
const ACCOUNT_LINKS = Object.freeze([
  { path: '/research-partners', label: 'Research Partner', match: p => p.startsWith('/research-partners') || p.startsWith('/agents') || p.startsWith('/schedule') },
  { path: '/profile/bots', label: 'Bots', match: p => p.startsWith('/profile/bots') || p.startsWith('/bots') },
  { path: '/profile/lists', label: 'Lists', match: p => p.startsWith('/profile/lists') || p.startsWith('/buy-lists') },
  { path: '/session-desk', label: 'Session desk', match: p => p.startsWith('/session-desk') },
  { path: '/profile', label: 'Account settings', match: p => p === '/profile' },
])

const ACCOUNT_PREFIXES = ['/profile', '/bots', '/research-partners', '/buy-lists', '/agents', '/schedule', '/session-desk']

function initials(user) {
  const name = String(user?.fullName ?? user?.name ?? user?.email ?? '').trim()
  if (!name) return '•'
  const parts = name.includes('@') ? [name[0]] : name.split(/\s+/).slice(0, 2).map(p => p[0])
  return parts.join('').toUpperCase()
}

/** The member's public profile, once known; Profile Studio until then. */
// The signed-in member's own profile; account-scoped, so a switch never shows the previous account's link.
function useProfileHref(user) {
  const { data } = useResource(user ? 'community/workspace' : null, ({ signal }) => loadCommunityWorkspace({ signal }), { scope: 'account' })
  const member = (data?.profiles ?? []).find(profile => profile.profileKind === 'member' && profile.handle)
  return member ? `/u/${member.handle}` : '/profile/public'
}

/**
 * One menu button. Signed in it is the avatar; signed out it appears only on small screens.
 * On small screens the menu also lists the main destinations, which the bar hides there.
 */
export default function AccountMenu({ user, destinations = [] }) {
  const { logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const panelId = useId()
  const profileHref = useProfileHref(user)
  const path = location.pathname

  useEffect(() => {
    if (!open) return undefined
    const onPointer = event => { if (root.current && !root.current.contains(event.target)) setOpen(false) }
    const onKey = event => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const signOut = async () => {
    setOpen(false)
    await logout?.()
    navigate('/')
  }

  const isStaff = user && (user.role === 'admin' || user.role === 'operator')
  const accountActive = Boolean(user) && [...ACCOUNT_PREFIXES, '/admin'].some(prefix => path.startsWith(prefix))
  const item = (to, label, active) => (
    <li key={to}>
      <Link to={to} className={`tl-menu-item${active ? ' is-active' : ''}`} aria-current={active ? 'page' : undefined} onClick={() => setOpen(false)}>{label}</Link>
    </li>
  )

  return (
    <div className={`tl-account-menu${user ? '' : ' tl-account-menu--guest'}`} ref={root}>
      <button
        type="button"
        className={user ? `tl-nav-avatar${accountActive ? ' is-active' : ''}` : 'tl-nav-menu-button'}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={user ? 'Account menu' : 'Menu'}
        onClick={() => setOpen(value => !value)}
      >
        {user ? initials(user) : <span aria-hidden="true" className="tl-nav-menu-icon" />}
      </button>
      {open && (
        <div className="tl-menu-panel" id={panelId}>
          {destinations.length > 0 && (
            <ul className="tl-menu-section tl-menu-section--destinations" aria-label="Main destinations">
              {destinations.map(route => item(route.path, route.label, route.match(path)))}
            </ul>
          )}
          {user && (
            <>
              <div className="tl-menu-who">
                <strong>{user.fullName || user.name || 'Your account'}</strong>
                {user.email && <span>{user.email}</span>}
              </div>
              <ul className="tl-menu-section" aria-label="Your account">
                {item(profileHref, 'Your profile', path === profileHref || path === '/profile/public')}
                {ACCOUNT_LINKS.map(link => item(link.path, link.label, link.match(path)))}
                {isStaff && item('/admin', 'Admin', path.startsWith('/admin'))}
              </ul>
              <button type="button" className="tl-menu-item tl-menu-signout" onClick={signOut}>Sign out</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
