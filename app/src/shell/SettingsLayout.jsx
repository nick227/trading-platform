import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useShellAuth } from './shellAuthContext.js'
import { isAdminUser } from './authUtils.js'
import { BrandWordmark, ShellFooter } from './ShellChrome.jsx'
import { useDocumentShellTheme } from './useShellHelpers.js'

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
            <nav className="cd-settings-nav" aria-label="Account navigation">
              <NavLink to="/settings/account" className="cd-settings-nav-link">
                Account
              </NavLink>
              <NavLink to="/settings/billing" className="cd-settings-nav-link">
                Billing
              </NavLink>
              <NavLink to="/settings/connections" className="cd-settings-nav-link">
                Connections
              </NavLink>
              <NavLink to="/settings/alerts" className="cd-settings-nav-link">
                Alerts
              </NavLink>
              {isAdminUser(user) && (
                <NavLink to="/admin" className="cd-settings-nav-link">
                  Admin
                </NavLink>
              )}
            </nav>
            <div className={wide ? 'cd-settings-content-wide' : 'cd-container-640'}>{children}</div>
          </div>
        </div>
      </main>
      <ShellFooter />
    </div>
  )
}
