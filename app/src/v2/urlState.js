// One thread across Schedule · Live · News: the view, the active ticker and the picked day live in the URL, so a
// reload or a shared link lands on the same screen, and Back/Forward step between views.
import { useCallback, useEffect, useRef, useState } from 'react'

export const VIEWS = Object.freeze([['schedule', 'Schedule'], ['live', 'Live'], ['news', 'News']])
const VIEW_IDS = [...VIEWS.map(([id]) => id), 'settings'] // Settings opens from the top bar, not the switcher

export function readUrl(search = typeof window === 'undefined' ? '' : window.location.search) {
  const q = new URLSearchParams(search)
  const view = VIEW_IDS.includes(q.get('view')) ? q.get('view') : 'schedule'
  const t = (q.get('ticker') ?? '').toUpperCase()
  const d = q.get('day') ?? ''
  return { view, ticker: /^[A-Z][A-Z.]{0,9}$/.test(t) ? t : null, day: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null }
}

/** The query string for a state; defaults are left out so the plain URL means "Schedule, today". */
export function searchFor({ view, ticker, day }) {
  const q = new URLSearchParams()
  if (view && view !== 'schedule') q.set('view', view)
  if (ticker) q.set('ticker', ticker)
  if (day) q.set('day', day)
  const s = q.toString()
  return s ? `?${s}` : ''
}

/** [state, update(patch, { push })] — push adds a history entry (view changes); otherwise the URL is replaced. */
export function useUrlState() {
  const [state, setState] = useState(() => readUrl())
  const ref = useRef(state)
  useEffect(() => {
    const onPop = () => { ref.current = readUrl(); setState(ref.current) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const update = useCallback((patch, { push = false } = {}) => {
    const next = { ...ref.current, ...patch }
    if (next.view === ref.current.view && next.ticker === ref.current.ticker && next.day === ref.current.day) return
    ref.current = next
    const url = `${window.location.pathname}${searchFor(next)}${window.location.hash}`
    window.history[push ? 'pushState' : 'replaceState'](null, '', url)
    setState(next)
  }, [])
  return [state, update]
}
