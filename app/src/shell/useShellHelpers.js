import { useCallback, useEffect, useRef, useState } from 'react'
import { BRAND } from '../config/brand.js'

// Syncs html[data-shell-theme] while shell pages are mounted so scrollbars and overscroll match the page theme.
export function useDocumentShellTheme(theme = 'light') {
  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const root = document.documentElement
    const prev = root.dataset.shellTheme
    root.dataset.shellTheme = theme
    return () => {
      if (prev === undefined) delete root.dataset.shellTheme
      else root.dataset.shellTheme = prev
    }
  }, [theme])
}

// Sets a clear per-route document title using the centralized working brand.
export function usePageTitle(title) {
  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const prev = document.title
    document.title = title ? `${title} · ${BRAND.name}` : BRAND.name
    return () => {
      document.title = prev
    }
  }, [title])
}

// Async query hook with cancellation guard and zero synchronous setState calls inside useEffect.
export function useShellQuery(fetcher) {
  const fetcherRef = useRef(fetcher)
  const [state, setState] = useState({ data: null, loading: true, error: null })

  useEffect(() => {
    fetcherRef.current = fetcher
  }, [fetcher])

  useEffect(() => {
    let active = true
    Promise.resolve()
      .then(() => fetcherRef.current())
      .then((data) => {
        if (active) setState({ data, loading: false, error: null })
      })
      .catch((err) => {
        if (active) setState({ data: null, loading: false, error: err?.message ?? 'Could not load data.' })
      })
    return () => {
      active = false
    }
  }, [])

  const reload = useCallback(async () => {
    setState((prev) => ({ ...prev, error: null }))
    try {
      const data = await fetcherRef.current()
      setState({ data, loading: false, error: null })
      return data
    } catch (err) {
      setState((prev) => ({ ...prev, loading: false, error: err?.message ?? 'Could not load data.' }))
      return null
    }
  }, [])

  const setData = useCallback((updater) => {
    setState((prev) => ({
      ...prev,
      data: typeof updater === 'function' ? updater(prev.data) : updater,
    }))
  }, [])

  return { ...state, reload, setData }
}
