import { useCallback, useEffect, useRef, useState } from 'react'
import { get, post, put, del } from '../api/client.js'

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/**
 * Polls a GET endpoint (path null = idle); keeps the last good data on a failed refresh and reports the error.
 * Costs: no tick while the tab is hidden (one refresh when it comes back), and never two requests in flight.
 */
export function usePolling(path, params, intervalMs) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const key = `${path}?${new URLSearchParams(params).toString()}`
  const keyRef = useRef(key)
  keyRef.current = key
  const inFlight = useRef(false)

  const load = useCallback(async (signal) => {
    inFlight.current = true
    try {
      const data = await get(path, params, { signal })
      if (keyRef.current === key) setState({ data, error: null, loading: false })
    } catch (error) {
      if (error?.name === 'AbortError') return
      if (keyRef.current === key) setState((s) => ({ data: s.data, error, loading: false }))
    } finally {
      inFlight.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const ctrlRef = useRef(null)
  useEffect(() => {
    if (!path) { setState({ data: null, error: null, loading: false }); return undefined }
    const ctrl = new AbortController()
    ctrlRef.current = ctrl
    setState({ data: null, error: null, loading: true })
    load(ctrl.signal)
    return () => ctrl.abort()
  }, [load, path])

  // The interval is its own effect: changing it never clears the data or refetches at once.
  useEffect(() => {
    if (!path || !intervalMs) return undefined
    const tick = () => { if (!hidden() && !inFlight.current && !ctrlRef.current?.signal.aborted) load(ctrlRef.current?.signal) }
    const t = setInterval(tick, intervalMs)
    const onVisible = () => { if (!hidden()) tick() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible) }
  }, [load, intervalMs, path])

  const reload = useCallback(() => (path ? load() : Promise.resolve()), [load, path])
  return { ...state, reload }
}

/** GET from the v2 API; resolves to `data`, rejects with the server's plain message. */
export async function getV2(path, params, opts) {
  try {
    return await get(path, params, opts)
  } catch (err) {
    throw Object.assign(new Error(err?.serverMessage ?? 'Something went wrong — try again'), { code: err?.code ?? null })
  }
}

/** POST to the v2 API; resolves to `data`, rejects with the server's plain message. */
export async function postV2(path, body) {
  try {
    return await post(path, body)
  } catch (err) {
    throw Object.assign(new Error(err?.serverMessage ?? 'Something went wrong — try again'), { code: err?.code ?? null })
  }
}

/** DELETE on the v2 API; same error shape as postV2. */
export async function delV2(path) {
  try {
    return await del(path)
  } catch (err) {
    throw Object.assign(new Error(err?.serverMessage ?? 'Something went wrong — try again'), { code: err?.code ?? null })
  }
}

/** PUT on the v2 API; same error shape as postV2. */
export async function putV2(path, body) {
  try {
    return await put(path, body)
  } catch (err) {
    throw Object.assign(new Error(err?.serverMessage ?? 'Something went wrong — try again'), { code: err?.code ?? null })
  }
}
