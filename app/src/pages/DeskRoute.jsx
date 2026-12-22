import { Navigate, useLocation } from 'react-router-dom'
import { CalendarApp } from '../v2/CalendarApp.jsx'

// Redirects /live and /news synchronously onto the desk's ?view= query param without double-rendering CalendarApp.
export function DeskRoute({ view }) {
  const location = useLocation()
  const params = new URLSearchParams(location.search)

  if (view && view !== 'schedule' && params.get('view') !== view) {
    params.set('view', view)
    return <Navigate to={`${location.pathname}?${params.toString()}${location.hash}`} replace />
  }

  return <CalendarApp />
}
