// One thread across Schedule · Live · News: the view is the path (/schedule, /live, /news), the active ticker and the
// picked day are query params, so a reload or a shared link lands on the same screen and Back/Forward step between
// views. React Router owns the location; this hook only reads it and navigates.
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export const VIEWS = Object.freeze([['schedule', 'Schedule'], ['live', 'Live'], ['portfolio', 'Portfolio'], ['explore', 'Explore'], ['news', 'News']])
export const DESK_VIEWS = Object.freeze(VIEWS.map(([id]) => id))
// The top bar (MP4): Live and News are no longer destinations. Their views stay reachable from a trade
// (Open chart, All news) with a way back, so no capability is lost.
export const NAV_VIEWS = Object.freeze(VIEWS.filter(([id]) => !['live', 'news'].includes(id)))

const VALID_FOCUS = new Set(['trade', 'review', 'why', 'money', 'window', 'status'])

const viewOfPath = (pathname = '') => DESK_VIEWS.find((v) => pathname === `/${v}` || pathname.startsWith(`/${v}/`)) ?? null

/**
 * { view, ticker, day, focus } from a location. The path names the view; ?view= only appears on a legacy link
 * (/?view=live, /schedule?view=news) that DeskRoute redirects to its canonical path.
 */
export function readUrl(pathname = '/', search = '') {
  const q = new URLSearchParams(search)
  const asked = q.get('view')
  const base = viewOfPath(pathname)
  // Settings and Admin are centre views of the same workspace, not separate pages.
  const view = /^\/(settings|admin)(\/|$)/.test(pathname) ? 'settings'
    : DESK_VIEWS.includes(asked) && (!base || base === 'schedule') ? asked : (base ?? 'schedule')
  const t = (q.get('ticker') ?? '').toUpperCase()
  const d = q.get('day') ?? ''
  const f = (q.get('focus') ?? '').toLowerCase()
  const tab = view === 'portfolio' && q.get('tab') === 'history' ? 'history' : null
  const ds = view === 'explore' ? (q.get('dataset') ?? '') : ''
  const dataset = /^[a-zA-Z0-9:._-]{1,120}$/.test(ds) ? ds : null
  return {
    view,
    ticker: /^[A-Z][A-Z.]{0,9}$/.test(t) ? t : null,
    day: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null,
    focus: VALID_FOCUS.has(f) ? f : null,
    ...(tab ? { tab } : {}),
    ...(dataset ? { dataset } : {}),
  }
}

/** The canonical URL for a state. */
export function urlFor({ view, ticker, day, focus = null, tab = null, dataset = null }) {
  const q = new URLSearchParams()
  const path = `/${DESK_VIEWS.includes(view) ? view : 'schedule'}`
  if (ticker) q.set('ticker', ticker)
  if (day) q.set('day', day)
  if (focus && VALID_FOCUS.has(focus)) q.set('focus', focus)
  if (view === 'portfolio' && tab === 'history') q.set('tab', 'history')
  if (view === 'explore' && dataset) q.set('dataset', dataset)
  const s = q.toString()
  return `${path}${s ? `?${s}` : ''}`
}

/**
 * A legacy ?view= link's canonical URL, or null when the location already is canonical. The old desk preferences
 * overlay (?view=settings) now lives on the Settings home.
 */
export function canonicalUrl(pathname, search) {
  const asked = new URLSearchParams(search).get('view')
  if (asked === 'settings') return '/settings/risk'
  if (!DESK_VIEWS.includes(asked)) return null
  return urlFor(readUrl(pathname, search))
}

/** [state, update(patch, { push })] — push adds a history entry (view changes); otherwise the URL is replaced. */
export function useUrlState() {
  const location = useLocation()
  const navigate = useNavigate()
  const state = useMemo(() => readUrl(location.pathname, location.search), [location.pathname, location.search])
  // Two updates in one handler (pick a ticker, then a view) must build on each other, not on the stale render.
  const ref = useRef(state)
  useLayoutEffect(() => { ref.current = state }, [state])
  const update = useCallback((patch, { push = false } = {}) => {
    const next = { ...ref.current, focus: null, ...patch }
    if (
      next.view === ref.current.view
      && next.ticker === ref.current.ticker
      && next.day === ref.current.day
      && next.focus === ref.current.focus
      && (next.tab ?? null) === (ref.current.tab ?? null)
      && (next.dataset ?? null) === (ref.current.dataset ?? null)
    ) return
    ref.current = next
    navigate(urlFor(next), { replace: !push })
  }, [navigate])
  return [state, update]
}
