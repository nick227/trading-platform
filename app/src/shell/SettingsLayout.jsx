import { NavLink } from 'react-router-dom'
import { useShellAuth } from './shellAuthContext.js'
import { isAdminUser } from './authUtils.js'

// The one Settings home, inside the desk: same top bar, same dark theme, same type and spacing.
export const SETTINGS_GROUPS = Object.freeze([
  { title: 'Trading', links: [{ to: '/settings/risk', label: 'Risk style' }, { to: '/settings/desk', label: 'Your stocks' }, { to: '/settings/alerts', label: 'Alerts' }] },
  { title: 'Account', links: [{ to: '/settings/account', label: 'Account' }, { to: '/settings/connections', label: 'Broker' }, { to: '/settings/billing', label: 'Billing' }] },
  { title: 'Platform', adminOnly: true, links: [{ to: '/admin', label: 'Admin' }] },
])

/**
 * Settings' centre content inside the workspace (Morning Plan): its own section list and the page, in one panel.
 * The top bar, the month, the right rail and Partner come from the workspace around it, so a Settings page never
 * owns its surrounding layout.
 */
export function SettingsLayout({ children, wide = false }) {
  const { user } = useShellAuth()
  return (
    <section className={`panel settings-panel${wide ? ' settings-panel-wide' : ''}`}>
      <nav className="settings-nav" aria-label="Settings">
        <h2 className="settings-nav-title">Settings</h2>
        {SETTINGS_GROUPS.filter((g) => !g.adminOnly || isAdminUser(user)).map((g) => (
          <div key={g.title} className="settings-nav-group" role="group" aria-label={g.title}>
            <p className="settings-nav-heading">{g.title}</p>
            {g.links.map((l) => (
              <NavLink key={l.to} to={l.to} className="settings-nav-link">{l.label}</NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="settings-content cd-shell" data-theme="dark">{children}</div>
    </section>
  )
}
