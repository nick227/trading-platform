// Whether the first-run /welcome manual has been dismissed. The account remembers it (User.welcomeDismissedAt), so it
// shows once per person, not once per browser; the old per-browser flag still counts and is copied to the account.
import { dismissWelcomeOnServer } from '../api/shellClient.js'

export const WELCOME_DISMISSED_KEY = 'cadencedesk.welcomeDismissed'

export function isWelcomeDismissed() {
  try {
    return window.localStorage.getItem(WELCOME_DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

/** Close the manual: this browser at once, the account in the background. Returns the server's answer (or null). */
export function dismissWelcome() {
  try {
    window.localStorage.setItem(WELCOME_DISMISSED_KEY, '1')
  } catch {
    // Ignore storage errors (e.g., private browsing).
  }
  return dismissWelcomeOnServer().catch(() => null)
}

// Check typeof === 'string' so legacy/test payloads with onboardingCompletedAt === undefined are not redirected.
export function shouldShowWelcome(user) {
  return Boolean(user && typeof user.onboardingCompletedAt === 'string' && !user.welcomeDismissedAt && !isWelcomeDismissed())
}

/** Dismissed on this browser before the account remembered it: tell the account once. */
export function needsWelcomeSync(user) {
  return Boolean(user && user.welcomeDismissedAt === null && isWelcomeDismissed())
}
