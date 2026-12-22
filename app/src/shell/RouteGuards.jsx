import { Navigate, useLocation } from 'react-router-dom'
import { useShellAuth } from './shellAuthContext.js'
import { isEmailVerified, isOnboardingComplete, isAdminUser, withNext } from './authUtils.js'
import { useDocumentShellTheme } from './useShellHelpers.js'

const here = (location) => `${location.pathname}${location.search}`

function GuardLoading() {
  useDocumentShellTheme('light')
  return (
    <div className="cd-shell" data-theme="light">
      <div className="cd-auth-main">
        <p className="cd-muted cd-small tabular-nums">Loading…</p>
      </div>
    </div>
  )
}

function AccessDenied() {
  useDocumentShellTheme('light')
  return (
    <div className="cd-shell" data-theme="light">
      <main className="cd-auth-main">
        <div className="cd-container-420 cd-stack-4">
          <h1 className="cd-page-title">Access denied</h1>
          <p className="cd-muted">This page is limited to platform administrators.</p>
        </div>
      </main>
    </div>
  )
}

export function RequireAuth({ children }) {
  const { user, loading } = useShellAuth()
  const location = useLocation()
  if (loading) return <GuardLoading />
  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  return children
}

export function RequireVerified({ children }) {
  const { user, loading } = useShellAuth()
  const location = useLocation()
  if (loading) return <GuardLoading />
  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  if (!isEmailVerified(user)) return <Navigate to={withNext('/verify-email', here(location))} replace />
  return children
}

export function RequireOnboarded({ children }) {
  const { user, loading } = useShellAuth()
  const location = useLocation()
  if (loading) return <GuardLoading />
  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  if (!isEmailVerified(user)) return <Navigate to={withNext('/verify-email', here(location))} replace />
  if (!isOnboardingComplete(user)) return <Navigate to={withNext('/onboarding', here(location))} replace />
  return children
}

export function RequireAdmin({ children }) {
  const { user, loading } = useShellAuth()
  const location = useLocation()
  if (loading) return <GuardLoading />
  if (!user) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`)
    return <Navigate to={`/login?next=${next}`} replace />
  }
  if (!isAdminUser(user)) return <AccessDenied />
  return children
}
