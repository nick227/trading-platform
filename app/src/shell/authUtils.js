// Pure auth and routing helpers separated from React components for clean Vite Fast Refresh.
export function safeNextPath(raw, fallback = '/schedule') {
  if (!raw || typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return fallback
  return trimmed
}

// A deep link survives the detours sign-in can take (verify email → onboarding → welcome). It rides along as ?next=,
// and is also remembered for this tab, because the verification link arrives by email without it.
const NEXT_KEY = 'cadencedesk.next'
const DETOURS = ['/login', '/verify-email', '/onboarding', '/welcome', '/signup']

/** A safe next path worth carrying, or null (defaults, auth pages and unsafe values are dropped). */
export function carriedNext(raw) {
  const safe = safeNextPath(raw, null)
  if (!safe || safe === '/' || safe === '/schedule') return null
  return DETOURS.some((p) => safe === p || safe.startsWith(`${p}?`) || safe.startsWith(`${p}/`)) ? null : safe
}

/** `path` with ?next= appended when there is a next worth carrying. */
export function withNext(path, raw) {
  const next = carriedNext(raw)
  if (!next) return path
  return `${path}${path.includes('?') ? '&' : '?'}next=${encodeURIComponent(next)}`
}

export function rememberNext(raw) {
  const next = carriedNext(raw)
  try { if (next) window.sessionStorage.setItem(NEXT_KEY, next) } catch { /* storage off */ }
}

/** The next from the URL, else the one remembered for this tab. */
export function recallNext(raw) {
  const fromUrl = carriedNext(raw)
  if (fromUrl) return fromUrl
  try { return carriedNext(window.sessionStorage.getItem(NEXT_KEY)) } catch { return null }
}

export function forgetNext() {
  try { window.sessionStorage.removeItem(NEXT_KEY) } catch { /* storage off */ }
}

// Legacy /api/auth/me omits emailVerifiedAt and onboardingCompletedAt (undefined).
// Gate only when explicitly null so existing CalendarApp tests keep passing unchanged.
export function isEmailVerified(user) {
  if (!user) return false
  return user.emailVerifiedAt !== null
}

export function isOnboardingComplete(user) {
  if (!user) return false
  return user.onboardingCompletedAt !== null
}

export function isAdminUser(user) {
  return Boolean(user && user.role === 'admin')
}
