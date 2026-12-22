import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useShellAuth } from './shellAuthContext.js'
import { isAdminUser } from './authUtils.js'
import { BrandWordmark, ShellFooter } from './ShellChrome.jsx'
import { useDocumentShellTheme } from './useShellHelpers.js'

// The one Settings home. Desk & Trading holds what used to be the desk's own preferences panel.
export const SETTINGS_GROUPS = Object.freeze([
  { title: 'Desk & Trading', links: [{ to: '/settings/risk', label: 'Risk limits' }, { to: '/settings/desk', label: 'Desk' }, { to: '/settings/alerts', label: 'Alerts' }] },
  { title: 'Account & Access', links: [{ to: '/settings/account', label: 'Account' }, { to: '/settings/connections', label: 'Connections' }, { to: '/settings/billing', label: 'Billing' }] },
  { title: 'Platform', adminOnly: true, links: [{ to: '/admin', label: 'Admin' }] },
])

export function SettingsLayout({ children, wide = false, theme = 'light' }) {
  const { user, logout } = useShellAuth()
  const navigate = useNavigate()
  useDocumentShellTheme(theme)

  const handleLogout = async () => {
    await logout()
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
          <div className="cd-row">
            <Link to="/schedule" className="cd-nav-link">
              Schedule
            </Link>
            <Link to="/live" className="cd-nav-link">
              Live
            </Link>
            <Link to="/news" className="cd-nav-link">
              News
            </Link>
            <button type="button" className="cd-btn cd-btn-secondary cd-btn-sm" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main id="main-content" className="cd-main" tabIndex={-1}>
        <div className="cd-container-1120">
          <div className={wide ? 'cd-settings-layout cd-settings-layout-wide' : 'cd-settings-layout'}>
            <nav className="cd-settings-nav" aria-label="Settings">
              {SETTINGS_GROUPS.filter((g) => !g.adminOnly || isAdminUser(user)).map((g) => (
                <div key={g.title} className="cd-settings-nav-group" role="group" aria-label={g.title}>
                  <p className="cd-settings-nav-heading">{g.title}</p>
                  {g.links.map((l) => (
                    <NavLink key={l.to} to={l.to} className="cd-settings-nav-link">{l.label}</NavLink>
                  ))}
                </div>
              ))}
            </nav>
            <div className={wide ? 'cd-settings-content-wide' : 'cd-container-640'}>{children}</div>
          </div>
        </div>
      </main>
      <ShellFooter />
    </div>
  )
}
