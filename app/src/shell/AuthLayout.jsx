import { Link } from 'react-router-dom'
import { BrandWordmark, ShellFooter } from './PublicLayout.jsx'

export function AuthLayout({ children, topLink = { to: '/request-access', label: 'Request access' } }) {
  return (
    <div className="cd-shell" data-theme="light">
      <header className="cd-topnav">
        <div className="cd-container-1120 cd-topnav-inner">
          <BrandWordmark />
          {topLink && (
            <Link to={topLink.to} className="cd-nav-link">
              {topLink.label}
            </Link>
          )}
        </div>
      </header>
      <main className="cd-auth-main">{children}</main>
      <ShellFooter />
    </div>
  )
}
