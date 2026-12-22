/**
 * profileClient.js — real HTTP auth client.
 * All functions call the server /api/auth/* and /api/account/* endpoints.
 * The old in-memory stub has been replaced.
 */

async function apiFetch(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    credentials: 'include', // send httpOnly cookie
    // Only declare a JSON body when there is one: the API rejects an empty JSON body
    // (which silently broke sign-out and broker disconnect).
    headers: { ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
    ...options
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    // Keep the status (the sign-in page tells a suspended account apart by 403) and read either error shape.
    const message = typeof json.error === 'string' ? json.error : json.error?.message
    throw Object.assign(new Error(message || `HTTP ${res.status}`), { status: res.status, code: json.code ?? json.error?.code ?? null })
  }
  return json
}

// ── Session ──────────────────────────────────────────────────────────────────

// In-memory cache to prevent duplicate auth calls during React StrictMode double-render
let cachedUser = null
let cachedUserExpiry = 0
const USER_CACHE_TTL_MS = 15_000

let cachedBrokerStatus = null
let cachedBrokerStatusExpiry = 0
const BROKER_STATUS_CACHE_TTL_MS = 15_000

/** Returns the current user from the server cookie, or null if not logged in. */
export async function getSessionUser() {
  const now = Date.now()
  if (cachedUser && now < cachedUserExpiry) {
    return cachedUser
  }

  try {
    const user = await apiFetch('/auth/me')
    cachedUser = user
    cachedUserExpiry = now + USER_CACHE_TTL_MS
    return user
  } catch {
    return null
  }
}

// ── Auth ─────────────────────────────────────────────────────────────────────

// A new session never inherits the previous account's cached user or broker status
// (a session can end without a sign-out, e.g. when it expires).
function forgetSession() {
  cachedUser = null
  cachedUserExpiry = 0
  cachedBrokerStatus = null
  cachedBrokerStatusExpiry = 0
}

/** Clears the in-memory session and broker-status caches (used by tests between runs). */
export function resetSessionCache() {
  forgetSession()
}

export async function loginWithCredentials(email, password) {
  forgetSession()
  return apiFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  })
}

export async function registerWithCredentials(email, password, fullName) {
  return apiFetch('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, fullName })
  })
}

export async function logoutFromServer() {
  // Forget the account even when the request fails: the caller signs out locally regardless.
  try {
    return await apiFetch('/auth/logout', { method: 'POST' })
  } finally {
    forgetSession()
  }
}

// ── Broker credentials ───────────────────────────────────────────────────────

export async function saveBrokerCredentials(apiKey, apiSecret, paper = true) {
  const result = await apiFetch('/account/broker-credentials', {
    method: 'POST',
    body: JSON.stringify({ apiKey, apiSecret, paper })
  })
  // Invalidate broker status cache after saving
  cachedBrokerStatus = null
  cachedBrokerStatusExpiry = 0
  return result
}

export async function disconnectBroker() {
  const result = await apiFetch('/account/broker-credentials', { method: 'DELETE' })
  cachedBrokerStatus = null
  cachedBrokerStatusExpiry = 0
  return result
}

export async function getBrokerStatus() {
  const now = Date.now()
  if (cachedBrokerStatus && now < cachedBrokerStatusExpiry) {
    return cachedBrokerStatus
  }

  const status = await apiFetch('/account/broker-credentials')
  cachedBrokerStatus = status
  cachedBrokerStatusExpiry = now + BROKER_STATUS_CACHE_TTL_MS
  return status
}

export async function fetchReconcileStatus() {
  return apiFetch('/account/reconcile-status')
}

export async function triggerReconcile() {
  return apiFetch('/account/reconcile', { method: 'POST' })
}

// ── Profile updates ──────────────────────────────────────────────────────────
// These are placeholders — implement the server endpoints when needed.

export async function resetPassword(currentPassword, nextPassword) {
  return apiFetch('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, password: nextPassword })
  })
}
