// One rule for where people go after signing in or creating an account:
// back to where they were, otherwise Portfolio.

export const DEFAULT_DESTINATION = '/portfolio'

const AUTH_PREFIXES = ['/auth', '/login', '/register']

/** A same-site path worth returning to, or null. Rejects other origins and the auth pages themselves. */
export function safeDestination(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return null
  if (value.startsWith('//') || value.startsWith('/\\')) return null
  const path = value.split(/[?#]/)[0]
  if (AUTH_PREFIXES.some(prefix => path === prefix || path.startsWith(`${prefix}/`))) return null
  return value
}

/** Path + query + hash of a router location. */
export function locationPath(location) {
  if (!location) return ''
  return `${location.pathname ?? ''}${location.search ?? ''}${location.hash ?? ''}`
}

/**
 * Link to the auth page that returns to `next` afterwards.
 * The home page needs no `next`: Portfolio is already the right default from there.
 */
export function authPath(next, mode) {
  const params = new URLSearchParams()
  if (mode === 'register' || mode === 'login') params.set('mode', mode)
  const destination = safeDestination(next)
  if (destination && destination !== '/') params.set('next', destination)
  const query = params.toString()
  return query ? `/auth?${query}` : '/auth'
}
