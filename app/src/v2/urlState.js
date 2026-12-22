// One thread across Schedule · Live · News: the view is the path (/schedule, /live, /news), the active ticker and the
// picked day are query params, so a reload or a shared link lands on the same screen and Back/Forward step between
// views. React Router owns the location; this hook only reads it and navigates.
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export const VIEWS = Object.freeze([['schedule', 'Schedule'], ['live', 'Live'], ['news', 'News']])
export const DESK_VIEWS = Object.freeze(VIEWS.map(([id]) => id))
// Desk preferences open over the current view (?view=settings) until they move into the one Settings home.
const OVERLAYS = ['settings']

const viewOfPath = (pathname = '') => DESK_VIEWS.find((v) => pathname === `/${v}` || pathname.startsWith(`/${v}/`)) ?? null

/**
 * { view, ticker, day } from a location. The path names the view; ?view= only carries the settings overlay, or a
 * legacy link (/?view=live, /schedule?view=news) that DeskRoute redirects to its canonical path.
 */
export function readUrl(pathname = '/', search = '') {
  const q = new URLSearchParams(search)
  const asked = q.get('view')
  const base = viewOfPath(pathname)
  const view = OVERLAYS.includes(asked) ? asked : (DESK_VIEWS.includes(asked) && (!base || base === 'schedule') ? asked : (base ?? 'schedule'))
  const t = (q.get('ticker') ?? '').toUpperCase()
  const d = q.get('day') ?? ''
  return { view, ticker: /^[A-Z][A-Z.]{0,9}$/.test(t) ? t : null, day: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null }
}

/** The canonical URL for a state. Settings keeps the view it opened over in the path. */
export function urlFor({ view, ticker, day }, basePath = '/schedule') {
  const q = new URLSearchParams()
  let path = `/${view}`
  if (OVERLAYS.includes(view)) {
    path = `/${viewOfPath(basePath) ?? 'schedule'}`
    q.set('view', view)
  }
  if (ticker) q.set('ticker', ticker)
  if (day) q.set('day', day)
  const s = q.toString()
  return `${path}${s ? `?${s}` : ''}`
}

/** A legacy ?view= link's canonical URL, or null when the location already is canonical. */
export function canonicalUrl(pathname, search) {
  const asked = new URLSearchParams(search).get('view')
  if (!DESK_VIEWS.includes(asked)) return null
  return urlFor(readUrl(pathname, search), pathname)
}

/** [state, update(patch, { push })] — push adds a history entry (view changes); otherwise the URL is replaced. */
export function useUrlState() {
  const location = useLocation()
  const navigate = useNavigate()
  const state = useMemo(() => readUrl(location.pathname, location.search), [location.pathname, location.search])
  // Two updates in one handler (pick a ticker, then a view) must build on each other, not on the stale render.
  const ref = useRef(state)
  const pathRef = useRef(location.pathname)
  useLayoutEffect(() => { ref.current = state; pathRef.current = location.pathname }, [state, location.pathname])
  const update = useCallback((patch, { push = false } = {}) => {
    const next = { ...ref.current, ...patch }
    if (next.view === ref.current.view && next.ticker === ref.current.ticker && next.day === ref.current.day) return
    const to = urlFor(next, pathRef.current)
    ref.current = next
    pathRef.current = to.split('?')[0]
    navigate(to, { replace: !push })
  }, [navigate])
  return [state, update]
}
