import { NavLink, useNavigate } from 'react-router-dom'
import { useShellAuth } from './shellAuthContext.js'
import { isAdminUser } from './authUtils.js'
import { useDocumentShellTheme } from './useShellHelpers.js'
import { TopBar } from '../v2/TopBar.jsx'
import { usePolling } from '../v2/api.js'

// The one Settings home, inside the desk: same top bar, same dark theme, same type and spacing.
export const SETTINGS_GROUPS = Object.freeze([
  { title: 'Trading', links: [{ to: '/settings/risk', label: 'Risk style' }, { to: '/settings/desk', label: 'Your stocks' }, { to: '/settings/alerts', label: 'Alerts' }] },
  { title: 'Account', links: [{ to: '/settings/account', label: 'Account' }, { to: '/settings/connections', label: 'Broker' }, { to: '/settings/billing', label: 'Billing' }] },
  { title: 'Platform', adminOnly: true, links: [{ to: '/admin', label: 'Admin' }] },
])

export function SettingsLayout({ children, wide = false }) {
  const { user } = useShellAuth()
  const navigate = useNavigate()
  useDocumentShellTheme('dark')
  // One read for the top bar (risk style, market status). No polling: settings pages are not live.
  const today = usePolling('/v2/day', {}, 0)

  return (
    // The top bar sits outside .cd-shell (the account pages' reset) so it renders exactly as it does on the desk.
    <div className="app settings-app" data-theme="dark">
      <a href="#main-content" className="cd-skip-link">Skip to content</a>
      <TopBar today={today.data} error={today.error} view={null} onView={(v) => navigate(`/${v}`)}
        onOpenAlerts={() => navigate('/schedule')} />
      <main id="main-content" className="settings-main cd-shell" data-theme="dark" tabIndex={-1}>
        <div className={wide ? 'settings-grid settings-grid-wide' : 'settings-grid'}>
          <nav className="settings-nav" aria-label="Settings">
            <p className="settings-nav-title">Settings</p>
            {SETTINGS_GROUPS.filter((g) => !g.adminOnly || isAdminUser(user)).map((g) => (
              <div key={g.title} className="settings-nav-group" role="group" aria-label={g.title}>
                <p className="settings-nav-heading">{g.title}</p>
                {g.links.map((l) => (
                  <NavLink key={l.to} to={l.to} className="settings-nav-link">{l.label}</NavLink>
                ))}
              </div>
            ))}
          </nav>
          <div className="settings-content">{children}</div>
        </div>
      </main>
    </div>
  )
}
