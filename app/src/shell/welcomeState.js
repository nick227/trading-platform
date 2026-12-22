// Persists whether the first-run /welcome manual has been dismissed on this browser.
export const WELCOME_DISMISSED_KEY = 'cadencedesk.welcomeDismissed'

export function isWelcomeDismissed() {
  try {
    return window.localStorage.getItem(WELCOME_DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

export function dismissWelcome() {
  try {
    window.localStorage.setItem(WELCOME_DISMISSED_KEY, '1')
  } catch {
    // Ignore storage errors (e.g., private browsing).
  }
}

// Check typeof === 'string' so legacy/test payloads with onboardingCompletedAt === undefined are not redirected.
export function shouldShowWelcome(user) {
  return Boolean(user && typeof user.onboardingCompletedAt === 'string' && !isWelcomeDismissed())
}
