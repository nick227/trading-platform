import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import {
  DEFAULT_STALE_MS,
  getResourceAccount,
  read,
  refreshResource,
  resourceKey,
  retain,
  setResourceData,
  subscribe,
  subscribeResourceAccount
} from './resource'

const NONE = () => () => {}
const IDLE = Object.freeze({ data: undefined, error: null, updatedAt: 0, fetching: false })

/**
 * Reads one API resource through the shared store (see resource.js for the rules).
 *
 *   const { data, error, loading } = useResource(`bots/${id}`, ({ signal }) => get(`/bots/${id}`, {}, { signal }), {
 *     scope: 'account',   // private to the signed-in account
 *     refreshMs: 30_000,  // poll while this component is mounted and the tab is visible
 *   })
 *
 * key: a string naming the data (null or enabled: false reads nothing).
 * fetcher: ({ signal }) => Promise; the latest one passed is used.
 * Returns data (undefined until loaded, then the fetcher's answer or null), error (the last failure, kept beside older data),
 * loading (nothing loaded yet), refreshing, updatedAt, refresh() and mutate(update).
 */
export function useResource(key, fetcher, { scope = 'public', refreshMs = 0, staleMs = DEFAULT_STALE_MS, enabled = true } = {}) {
  const account = useSyncExternalStore(subscribeResourceAccount, getResourceAccount, getResourceAccount)
  const active = enabled && key != null && !(scope === 'account' && account === undefined)
  const k = active ? resourceKey(key, scope, account) : null

  const fetcherRef = useRef(fetcher)
  useEffect(() => { fetcherRef.current = fetcher })

  const subscribeKey = useCallback(listener => (k ? subscribe(k, listener) : NONE()), [k])
  const getSnapshot = useCallback(() => (k ? read(k) : IDLE), [k])
  const snapshot = useSyncExternalStore(subscribeKey, getSnapshot, getSnapshot)

  useEffect(() => {
    if (!k) return undefined
    return retain(k, { fetch: args => fetcherRef.current(args), refreshMs, staleMs })
  }, [k, refreshMs, staleMs])

  const refresh = useCallback(() => (k ? refreshResource(k) : Promise.resolve()), [k])
  const mutate = useCallback(update => { if (k) setResourceData(k, update) }, [k])

  return {
    data: snapshot.data,
    error: snapshot.error,
    loading: active && snapshot.data === undefined && !snapshot.error,
    refreshing: snapshot.fetching && snapshot.data !== undefined,
    updatedAt: snapshot.updatedAt,
    refresh,
    mutate
  }
}
