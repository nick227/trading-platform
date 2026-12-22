import { Link } from 'react-router-dom'
import { PublicLayout } from '../shell/PublicLayout.jsx'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { usePageTitle } from '../shell/useShellHelpers.js'

export function NotFoundPage() {
  usePageTitle('Page not found')
  const { user } = useShellAuth()

  return (
    <PublicLayout>
      <div className="cd-container-1120 cd-page-pad">
        <div className="cd-container-560 cd-stack-6">
          <div className="cd-stack-2">
            <p className="cd-label-mono">404</p>
            <h1 className="cd-page-title">Page not found</h1>
            <p className="cd-small cd-muted">
              That link does not match a page here. Head back to {user ? 'your desk or the home page' : 'the home page'}.
            </p>
          </div>
          <div className="cd-row-wrap">
            {user && (
              <Link to="/schedule" className="cd-btn cd-btn-primary">
                Open the desk
              </Link>
            )}
            <Link to="/" className={user ? 'cd-btn cd-btn-secondary' : 'cd-btn cd-btn-primary'}>
              Go home
            </Link>
          </div>
        </div>
      </div>
    </PublicLayout>
  )
}
