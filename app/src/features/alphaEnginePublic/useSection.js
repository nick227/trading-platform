import { useEffect, useState } from 'react'

/**
 * Runs one section's loader. status: 'loading' | 'ready' | 'hidden'. A rejected promise, or an empty result,
 * hides the section: the public page never shows an engine error.
 */
export function useSection(loader, deps = []) {
  const [state, setState] = useState({ status: 'loading', data: null })
  useEffect(() => {
    let live = true
    setState({ status: 'loading', data: null })
    Promise.resolve()
      .then(loader)
      .then((data) => {
        if (live) setState(data ? { status: 'ready', data } : { status: 'hidden', data: null })
      })
      .catch(() => {
        if (live) setState({ status: 'hidden', data: null })
      })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return state
}
