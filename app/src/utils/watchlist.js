import { get, put } from '../api/client'
const WATCHLIST_KEY = 'watchlist_v1'
let accountId = null
let generation = 0
let revision = 0
let queue = Promise.resolve()
const storageKey = () => accountId ? `watchlist_account_${accountId}` : WATCHLIST_KEY
const emit = () => window.dispatchEvent(new CustomEvent('watchlist:updated', { detail: loadWatchlist() }))
function storeList(list) { localStorage.setItem(storageKey(), JSON.stringify(normalizeWatchlist(list))); emit() }

export async function setWatchlistAccount(id) {
  accountId = id || null
  const token = ++generation
  revision = 0
  emit()
  if (!accountId) return
  const owner = accountId
  const initialRevision = revision
  try {
    const data = await get('/market/watchlist')
    if (token !== generation || revision !== initialRevision) return
    if (localStorage.getItem(`${storageKey()}_pending`)) await saveWatchlist(loadWatchlist())
    else storeList(data.symbols || [])
  } catch {
    if (owner === accountId) window.dispatchEvent(new CustomEvent('watchlist:error', { detail: 'Watchlist could not sync. Your account changes remain on this device; retry by reloading.' }))
  }
}

export function normalizeWatchlist(value) {
  const list = Array.isArray(value) ? value : []
  return list
    .map((item) => String(item ?? '').toUpperCase().trim())
    .filter(Boolean)
    .filter((symbol, idx, arr) => arr.indexOf(symbol) === idx)
}

export function loadWatchlist() {
  try {
    const raw = localStorage.getItem(storageKey())
    const parsed = raw ? JSON.parse(raw) : []
    return normalizeWatchlist(parsed)
  } catch {
    return []
  }
}

export function saveWatchlist(list) {
  const next = normalizeWatchlist(list)
  const owner = accountId
  const token = generation
  const edit = ++revision
  try {
    storeList(next)
    if (!owner) return Promise.resolve()
    const key = storageKey()
    localStorage.setItem(`${key}_pending`, 'true')
    queue = queue.catch(() => {}).then(async () => {
      if (token !== generation || edit !== revision) return
      try {
        await put('/market/watchlist', { accountId: owner, symbols: next })
        if (token === generation && edit === revision) localStorage.removeItem(`${key}_pending`)
      } catch {
        if (token === generation) window.dispatchEvent(new CustomEvent('watchlist:error', { detail: 'Watchlist could not save to your account. Your changes remain on this device; retry by reloading.' }))
      }
    })
    return queue
  } catch { return Promise.resolve() }
}

export function isWatched(list, symbol) {
  const tkr = String(symbol ?? '').toUpperCase().trim()
  if (!tkr) return false
  return normalizeWatchlist(list).includes(tkr)
}

export function addToWatchlist(list, symbol) {
  const tkr = String(symbol ?? '').toUpperCase().trim()
  if (!tkr) return normalizeWatchlist(list)
  return [tkr, ...normalizeWatchlist(list).filter((t) => t !== tkr)]
}

export function removeFromWatchlist(list, symbol) {
  const tkr = String(symbol ?? '').toUpperCase().trim()
  if (!tkr) return normalizeWatchlist(list)
  return normalizeWatchlist(list).filter((t) => t !== tkr)
}

export function toggleWatchlist(list, symbol) {
  return isWatched(list, symbol) ? removeFromWatchlist(list, symbol) : addToWatchlist(list, symbol)
}

