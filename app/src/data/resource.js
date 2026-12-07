/**
 * The one store for API data a screen reads and may keep fresh.
 *
 * Every rule a polled or shared read needs lives here, once:
 * - Multiple consumers: one entry per key, shared by every component that reads it.
 * - Deduplication: at most one request in flight per entry; concurrent reads share it.
 * - Stale data: a reader that mounts refetches data older than its staleMs. A failed
 *   refresh keeps the last good data and reports the error beside it.
 * - Polling: one timer per entry, at the shortest interval any current reader asked for,
 *   timed from the last attempt so a failing endpoint is not retried in a tight loop.
 *   Paused while the tab is hidden; due refreshes run as soon as it is visible again.
 * - Cancellation: fetchers receive an AbortSignal. A request is aborted when its last
 *   reader leaves or its account ends, and a late answer is never applied.
 * - Account isolation: 'account' resources are keyed by the signed-in account. Signing in,
 *   out or switching accounts aborts their requests and drops their data.
 * - Cleanup: a key with no readers stops its timer at once and drops its data after GC_MS,
 *   so going back to a page shows what it showed while it refreshes.
 */

export const DEFAULT_STALE_MS = 15_000
const GC_MS = 5 * 60_000
export const GUEST = 'guest'

const EMPTY = Object.freeze({ data: undefined, error: null, updatedAt: 0, fetching: false })
const entries = new Map()
const accountListeners = new Set()
// undefined until the session is known; GUEST when signed out.
let account

const now = () => Date.now()
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

export function resourceKey(key, scope = 'public', acct = account) {
  return scope === 'account' ? `account:${acct}:${key}` : `public:${key}`
}

function entryFor(k) {
  let e = entries.get(k)
  if (!e) {
    e = { key: k, snapshot: EMPTY, listeners: new Set(), readers: new Map(), fetcher: null, controller: null, promise: null, followUp: null, attemptAt: 0, invalid: false, timer: null, gcTimer: null, generation: 0 }
    entries.set(k, e)
  }
  return e
}

function publish(e, patch) {
  e.snapshot = Object.freeze({ ...e.snapshot, ...patch })
  for (const listener of [...e.listeners]) listener()
}

function currentFetcher(e) {
  let fetcher = e.fetcher
  for (const reader of e.readers.values()) fetcher = reader.fetch ?? fetcher
  return fetcher
}

function abort(e) {
  if (e.controller) e.controller.abort()
}

function run(e) {
  if (e.promise) return e.promise
  const fetcher = currentFetcher(e)
  if (!fetcher) return Promise.resolve(e.snapshot.data)
  const controller = new AbortController()
  const generation = e.generation
  const current = () => generation === e.generation && !controller.signal.aborted
  e.controller = controller
  e.attemptAt = now()
  // Readers see fetching only as refreshing (a request while data is shown). Before the first
  // answer it changes nothing they render, so it is not published: no render before data exists.
  if (e.snapshot.data !== undefined) publish(e, { fetching: true })
  let started
  try {
    started = Promise.resolve(fetcher({ signal: controller.signal }))
  } catch (error) {
    started = Promise.reject(error)
  }
  const promise = started
    .then(
      data => {
        if (!current()) return
        e.invalid = false
        publish(e, { data: data ?? null, error: null, updatedAt: now(), fetching: false })
      },
      error => { if (current()) publish(e, { error, fetching: false }) }
    )
    .finally(() => {
      if (e.promise !== promise) return
      e.promise = null
      e.controller = null
      if (e.snapshot.fetching) publish(e, { fetching: false })
    })
  e.promise = promise
  return promise
}

function interval(e) {
  let ms = Infinity
  for (const reader of e.readers.values()) if (reader.refreshMs > 0) ms = Math.min(ms, reader.refreshMs)
  return ms
}

function schedule(e) {
  clearTimeout(e.timer)
  e.timer = null
  const ms = interval(e)
  if (!Number.isFinite(ms) || hidden() || entries.get(e.key) !== e) return
  const due = Math.max(0, e.attemptAt + ms - now())
  e.timer = setTimeout(() => {
    e.timer = null
    run(e).finally(() => schedule(e))
  }, due)
}

const isStale = (e, staleMs) => e.invalid || !e.snapshot.updatedAt || now() - e.snapshot.updatedAt > staleMs

let visibilityBound = false
function bindVisibility() {
  if (visibilityBound || typeof document === 'undefined') return
  visibilityBound = true
  document.addEventListener('visibilitychange', () => {
    for (const e of entries.values()) if (e.readers.size) schedule(e)
  })
}

function collectLater(e) {
  clearTimeout(e.gcTimer)
  e.gcTimer = setTimeout(() => {
    if (!e.readers.size && !e.listeners.size && entries.get(e.key) === e) entries.delete(e.key)
  }, GC_MS)
}

// ── Store API (the hook in useResource.js is the usual way in) ───────────────

export function subscribe(k, listener) {
  const e = entryFor(k)
  e.listeners.add(listener)
  return () => e.listeners.delete(listener)
}

export const read = k => entries.get(k)?.snapshot ?? EMPTY

/** Registers a reader: fetches if stale, polls at refreshMs. Returns the release function. */
export function retain(k, { fetch, refreshMs = 0, staleMs = DEFAULT_STALE_MS } = {}) {
  const e = entryFor(k)
  clearTimeout(e.gcTimer)
  const id = Symbol('reader')
  e.readers.set(id, { fetch, refreshMs })
  bindVisibility()
  if (isStale(e, staleMs)) run(e)
  schedule(e)
  return () => {
    e.readers.delete(id)
    schedule(e)
    if (e.readers.size) return
    // A reader that remounts at once (route change, StrictMode) keeps the request.
    setTimeout(() => { if (!e.readers.size) abort(e) }, 0)
    collectLater(e)
  }
}

/**
 * Refetches now. A request already in flight may predate the caller's change (a mutation),
 * so one follow-up request starts when it settles; concurrent refreshes share that follow-up.
 */
export function refreshResource(k) {
  const e = entries.get(k)
  if (!e) return Promise.resolve()
  if (!e.promise) return run(e)
  if (!e.followUp) {
    const inFlight = e.promise
    e.followUp = inFlight.then(() => {
      e.followUp = null
      return entries.get(k) === e ? run(e) : undefined
    })
  }
  return e.followUp
}

/** Replaces or updates an entry's data, e.g. after a mutation the server confirmed. */
export function setResourceData(k, update) {
  const e = entryFor(k)
  const data = typeof update === 'function' ? update(e.snapshot.data) : update
  e.invalid = false
  publish(e, { data: data ?? null, error: null, updatedAt: now() })
  if (!e.readers.size) collectLater(e)
}

/** Loads a key before anyone reads it (e.g. on hover); fresh data is not refetched. */
export function prefetchResource(key, fetcher, { scope = 'public', staleMs = DEFAULT_STALE_MS } = {}) {
  if (scope === 'account' && account === undefined) return Promise.resolve(undefined)
  const e = entryFor(resourceKey(key, scope))
  e.fetcher = fetcher
  if (!e.readers.size) collectLater(e)
  return isStale(e, staleMs) ? run(e).then(() => e.snapshot.data) : Promise.resolve(e.snapshot.data)
}

/** Marks every key starting with prefix stale and refetches the ones being read. */
export function invalidateResources(prefix, { scope = 'public' } = {}) {
  const start = resourceKey(prefix, scope)
  for (const e of entries.values()) {
    if (!e.key.startsWith(start)) continue
    e.invalid = true
    if (e.readers.size) run(e)
  }
}

// ── Account isolation ───────────────────────────────────────────────────────

export const getResourceAccount = () => account
export function subscribeResourceAccount(listener) {
  accountListeners.add(listener)
  return () => accountListeners.delete(listener)
}

/** Called by AuthProvider once the session is known and whenever it changes. */
export function setResourceAccount(id) {
  const next = id ?? GUEST
  if (next === account) return
  account = next
  for (const [k, e] of entries) {
    if (!k.startsWith('account:')) continue
    e.generation += 1
    abort(e)
    clearTimeout(e.timer)
    clearTimeout(e.gcTimer)
    entries.delete(k)
  }
  for (const listener of [...accountListeners]) listener()
}

/** Test helper: forget everything, including the account. */
export function resetResourcesForTest() {
  for (const e of entries.values()) {
    abort(e)
    clearTimeout(e.timer)
    clearTimeout(e.gcTimer)
  }
  entries.clear()
  account = undefined
  for (const listener of [...accountListeners]) listener()
}
