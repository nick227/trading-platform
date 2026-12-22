import { Link } from 'react-router-dom'
import { BrandWordmark, ShellFooter } from './ShellChrome.jsx'
import { useDocumentShellTheme } from './useShellHelpers.js'

export function AuthLayout({ children, topLink = { to: '/request-access', label: 'Request access' }, theme = 'light' }) {
  useDocumentShellTheme(theme)

  return (
    <div className="cd-shell" data-theme={theme}>
      <a href="#main-content" className="cd-skip-link">
        Skip to content
      </a>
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
      <main id="main-content" className="cd-auth-main" tabIndex={-1}>
        {children}
      </main>
      <ShellFooter />
    </div>
  )
}
