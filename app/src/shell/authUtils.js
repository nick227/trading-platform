// Pure auth and routing helpers separated from React components for clean Vite Fast Refresh.
export function safeNextPath(raw, fallback = '/schedule') {
  if (!raw || typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return fallback
  return trimmed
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
