import { Link } from 'react-router-dom'
import { BrandWordmark, ShellFooter } from './ShellChrome.jsx'
import { useShellAuth } from './shellAuthContext.js'
import { useDocumentShellTheme } from './useShellHelpers.js'

export function PublicLayout({ children, mainClassName = 'cd-main', theme = 'light' }) {
  const { user } = useShellAuth()
  useDocumentShellTheme(theme)

  return (
    <div className="cd-shell" data-theme={theme}>
      <a href="#main-content" className="cd-skip-link">
        Skip to content
      </a>
      <header className="cd-topnav">
        <div className="cd-container-1120 cd-topnav-inner">
          <BrandWordmark />
          <div className="cd-nav-actions">
            {user ? (
              <Link to="/schedule" className="cd-btn cd-btn-primary">
                Open desk
              </Link>
            ) : (
              <>
                <Link to="/login" className="cd-btn cd-btn-ghost">
                  Sign in
                </Link>
                <Link to="/signup" className="cd-btn cd-btn-primary cd-nav-signup">
                  Create account
                </Link>
              </>
            )}
          </div>
        </div>
      </header>
      <main id="main-content" className={mainClassName} tabIndex={-1}>
        {children}
      </main>
      <ShellFooter />
    </div>
  )
}
