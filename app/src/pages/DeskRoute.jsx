import { Navigate, useLocation } from 'react-router-dom'
import { CalendarApp } from '../v2/CalendarApp.jsx'
import { useShellAuth } from '../shell/shellAuthContext.js'
import { shouldShowWelcome } from '../shell/welcomeState.js'

// Redirects /live and /news synchronously onto the desk's ?view= query param without double-rendering CalendarApp.
export function DeskRoute({ view }) {
  const { user } = useShellAuth()
  const location = useLocation()
  const params = new URLSearchParams(location.search)

  if (view === 'schedule' && shouldShowWelcome(user)) {
    return <Navigate to="/welcome" replace />
  }

  if (view && view !== 'schedule' && params.get('view') !== view) {
    params.set('view', view)
    return <Navigate to={`${location.pathname}?${params.toString()}${location.hash}`} replace />
  }

  return <CalendarApp />
}
