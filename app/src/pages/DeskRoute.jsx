import { useEffect, useState } from 'react'
import { CalendarApp } from '../v2/CalendarApp.jsx'

function needsSync(view) {
  if (!view || view === 'schedule' || typeof window === 'undefined') return false
  return new URLSearchParams(window.location.search).get('view') !== view
}

// Renders the untouched v2 desk while syncing dedicated shell paths (/live, /news) to its ?view= query param.
export function DeskRoute({ view }) {
  const [ready, setReady] = useState(() => !needsSync(view))

  useEffect(() => {
    if (!needsSync(view)) {
      setReady(true)
      return
    }
    const q = new URLSearchParams(window.location.search)
    q.set('view', view)
    const next = `${window.location.pathname}?${q.toString()}${window.location.hash}`
    window.history.replaceState(null, '', next)
    setReady(true)
  }, [view])

  if (!ready) return null
  return <CalendarApp />
}
