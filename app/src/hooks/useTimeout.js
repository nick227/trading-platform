import { useCallback, useEffect, useRef } from 'react'

/**
 * A component-owned timer: schedule(fn, ms) replaces any pending call, and unmounting cancels it.
 * For short-lived UI states ("Link copied", a success notice) that must not outlive their component.
 */
export function useTimeout() {
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  return useCallback((fn, ms) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(fn, ms)
  }, [])
}
