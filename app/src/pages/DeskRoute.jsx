import { useEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { CalendarApp } from '../v2/CalendarApp.jsx'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { shouldShowWelcome, needsWelcomeSync, dismissWelcome } from '../shell/welcomeState.js'
import { canonicalUrl } from '../v2/urlState.js'

// /schedule, /live and /news all render the same desk (React keeps it mounted across them); the path is the view.
// Legacy ?view= links redirect to their canonical path, and the first-run manual comes first on every desk route.
export function DeskRoute() {
  const { user } = useShellAuth()
  const location = useLocation()
  const sync = needsWelcomeSync(user)
  useEffect(() => { if (sync) dismissWelcome() }, [sync])

  if (shouldShowWelcome(user)) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`)
    return <Navigate to={`/welcome?next=${next}`} replace />
  }

  const canonical = canonicalUrl(location.pathname, location.search)
  if (canonical) return <Navigate to={`${canonical}${location.hash}`} replace />

  return <CalendarApp />
}
