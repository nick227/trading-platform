import { useEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { CalendarApp } from '../v2/CalendarApp.jsx'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { isOnboardingComplete, withNext } from '../shell/authUtils.js'
import { shouldShowWelcome, needsWelcomeSync, dismissWelcome } from '../shell/welcomeState.js'
import { canonicalUrl } from '../v2/urlState.js'

// The workspace layout route: every desk view and every Settings page render inside this one CalendarApp, which
// React keeps mounted across them (the path names the centre view; Settings pages arrive through <Outlet />).
// Legacy ?view= links redirect to their canonical path, and the first-run manual comes first on every desk view.
export function DeskRoute() {
  const { user } = useShellAuth()
  const location = useLocation()
  const sync = needsWelcomeSync(user)
  useEffect(() => { if (sync) dismissWelcome() }, [sync])

  const onDeskView = !/^\/(settings|admin)(\/|$)/.test(location.pathname)
  // Desk views need onboarding first (Settings only needs a verified email), then the first-run manual.
  if (onDeskView && user && !isOnboardingComplete(user)) {
    return <Navigate to={withNext('/onboarding', `${location.pathname}${location.search}`)} replace />
  }
  if (onDeskView && shouldShowWelcome(user)) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`)
    return <Navigate to={`/welcome?next=${next}`} replace />
  }

  const canonical = canonicalUrl(location.pathname, location.search)
  if (canonical) return <Navigate to={`${canonical}${location.hash}`} replace />

  return <CalendarApp />
}
