import { get, post, put, patch, del } from './client.js'
import { getSessionUser, loginWithCredentials, logoutFromServer } from './profileClient.js'

// Matches client.js so endpoints that bypass client.js (e.g. DELETE with JSON body) honor VITE_API_URL.
export function buildApiUrl(path) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001'
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_URL
      ? import.meta.env.VITE_API_URL
      : typeof process !== 'undefined' && process.env?.VITE_API_URL
        ? process.env.VITE_API_URL
        : null
  const baseUrl = (envUrl || `${origin}/api`).replace(/\/+$/, '')
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${baseUrl}${normalizedPath}`
}

function unwrapError(err, fallback) {
  const message = err?.serverMessage ?? (err?.message && !err.message.startsWith('HTTP') ? err.message : fallback)
  return Object.assign(new Error(message), { code: err?.code ?? null, status: err?.status ?? null })
}

async function call(fn, fallback = 'Something went wrong. Please try again.') {
  try {
    return await fn()
  } catch (err) {
    throw unwrapError(err, fallback)
  }
}

// Re-exported session helpers from existing profileClient
export { getSessionUser, loginWithCredentials, logoutFromServer }

// Public
export const submitWaitlist = (payload) => call(() => post('/public/waitlist', payload), 'Could not submit waitlist request.')

// Auth & Invite
export const validateInviteCode = (code) => call(() => get('/auth/invites/validate', { code }), 'Invite code is not valid.')
export const signupWithInvite = (payload) => call(() => post('/auth/signup', payload), 'Could not create your account.')
export const submitTwoFactorLogin = (payload) => call(() => post('/auth/login/2fa', payload), 'Invalid verification code.')
export const verifyEmailToken = (token) => call(() => get('/auth/verify-email', { token }), 'Verification link is invalid or expired.')
export const resendVerificationEmail = () => call(() => post('/auth/verify-email/resend', {}), 'Could not resend verification email.')
export const requestPasswordReset = (email) => call(() => post('/auth/forgot-password', { email }), 'Could not submit password reset request.')
export const confirmPasswordReset = (token, password) => call(() => post('/auth/reset-password', { token, password }), 'Could not reset password.')
export const dismissWelcomeOnServer = () => call(() => post('/auth/welcome/dismiss', {}), 'Could not save that.')
export const completeOnboarding = () => call(() => post('/auth/onboarding/complete', {}), 'Could not finish onboarding.')

// v2 Settings (shared with existing CalendarApp endpoints)
export const getV2Settings = () => call(() => get('/v2/settings'), 'Could not load settings.')
export const saveV2Preferences = (prefs) => call(() => put('/v2/settings/preferences', prefs), 'Could not save preferences.')
export const saveV2Risk = (risk) => call(() => put('/v2/settings/risk', risk), 'Could not save risk rules.')
export const saveV2Watchlist = (symbols) => call(() => put('/v2/settings/watchlist', { symbols }), 'Could not save watchlist.')

// Account settings
export const updateProfile = (payload) => call(() => put('/account/profile', payload), 'Could not update profile.')
export const changeAccountPassword = (currentPassword, password) => call(() => post('/auth/change-password', { currentPassword, password }), 'Could not update password.')
export const getTwoFactorStatus = () => call(() => get('/account/2fa'), 'Could not load two-factor status.')
export const startTwoFactorSetup = () => call(() => post('/account/2fa/setup', {}), 'Could not start two-factor setup.')
export const enableTwoFactor = (code) => call(() => post('/account/2fa/enable', { code }), 'Invalid authenticator code.')
export const disableTwoFactor = (payload) => call(() => post('/account/2fa/disable', payload), 'Could not disable two-factor authentication.')
export const listSessions = () => call(() => get('/auth/sessions'), 'Could not load active sessions.')
export const revokeSession = (sessionId) => call(() => del(`/auth/sessions/${encodeURIComponent(sessionId)}`), 'Could not revoke session.')
export const revokeOtherSessions = () => call(() => post('/auth/sessions/revoke-others', {}), 'Could not sign out other devices.')
export const requestAccountExport = (format = 'json') => call(() => post('/account/export', { format }), 'Could not start data export.')
export const deleteAccount = (payload) => call(
  async () => {
    const res = await fetch(buildApiUrl('/account'), {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw Object.assign(new Error(json?.error?.message ?? json?.error ?? `HTTP ${res.status}`), {
        status: res.status,
        code: json?.error?.code ?? null,
        serverMessage: json?.error?.message ?? (typeof json?.error === 'string' ? json.error : null),
      })
    }
    return json.data ?? json
  },
  'Could not delete account.'
)

// Billing
export const getBillingSummary = () => call(() => get('/billing/summary'), 'Could not load billing summary.')
export const getV2AiUsage = () => call(() => get('/v2/ai/usage'), 'Could not load AI usage.')
export const saveMarketDataAttestation = (attestation) => call(() => put('/billing/attestation', { attestation }), 'Could not save subscriber status.')
export const createCheckoutSession = () => call(() => post('/billing/checkout', {}), 'Could not open checkout.')
export const createBillingPortal = () => call(() => post('/billing/portal', {}), 'Could not open billing portal.')

// Broker connections (BYO OAuth & read-only fill sync)
export const listConnections = () => call(() => get('/connections'), 'Could not load connections.')
export const startConnectionOAuth = (provider, body = {}) => call(() => post(`/connections/${encodeURIComponent(provider)}/start`, body), 'Could not start connection.')
export const selectConnectionAccount = (id, accountHash) => call(() => post(`/connections/${encodeURIComponent(id)}/account`, { accountHash }), 'Could not select broker account.')
export const syncConnectionNow = (id) => call(() => post(`/connections/${encodeURIComponent(id)}/sync`, {}), 'Could not refresh fills.')
export const revokeConnection = (id) => call(() => del(`/connections/${encodeURIComponent(id)}`), 'Could not disconnect provider.')
export const connectAlpacaKeys = (body) => call(() => post('/connections/alpaca/keys', body), 'Could not connect Alpaca.')

// Admin ops
export const getAdminOverview = () => call(() => get('/admin/overview'), 'Could not load admin overview.')
export const createAdminInvite = (payload) => call(() => post('/admin/invites', payload), 'Could not create invite code.')
export const revokeAdminInvite = (id) => call(() => post(`/admin/invites/${encodeURIComponent(id)}/revoke`, {}), 'Could not revoke invite code.')
export const approveWaitlistEntry = (id) => call(() => post(`/admin/waitlist/${encodeURIComponent(id)}/invite`, {}), 'Could not issue invite.')
export const retrySymbolBackfill = (symbol) => call(() => post(`/admin/backfill/${encodeURIComponent(symbol)}/retry`, {}), 'Could not retry backfill.')
export const searchAdminUsers = (query) => call(() => get('/admin/users', { q: query }), 'Could not search users.')
export const setAdminUserStatus = (id, status) => call(() => post(`/admin/users/${encodeURIComponent(id)}/status`, { status }), 'Could not update user status.')

// Alert channels: Web Push devices + Discord / Telegram webhooks (server unwraps to { data })
const v2data = (p) => p.then((res) => res?.data ?? res)
export const getAlertChannels = () => call(() => v2data(get('/v2/alerts/channels')), 'Could not load alert channels.')
export const savePushSubscription = (payload) => call(() => v2data(post('/v2/alerts/push-subscriptions', payload)), 'Could not turn on push for this device.')
export const removePushSubscription = (id) => call(() => v2data(del(`/v2/alerts/push-subscriptions/${encodeURIComponent(id)}`)), 'Could not remove this device.')
export const createAlertWebhook = (payload) => call(() => v2data(post('/v2/alerts/webhooks', payload)), 'Could not add the webhook.')
export const updateAlertWebhook = (id, payload) => call(() => v2data(patch(`/v2/alerts/webhooks/${encodeURIComponent(id)}`, payload)), 'Could not update the webhook.')
export const deleteAlertWebhook = (id) => call(() => v2data(del(`/v2/alerts/webhooks/${encodeURIComponent(id)}`)), 'Could not remove the webhook.')
export const saveAlertPreferences = (payload) => call(() => v2data(patch('/v2/alerts/preferences', payload)), 'Could not save the alert setting.')
export const sendAlertTest = () => call(() => v2data(post('/v2/alerts/test', {})), 'Could not send a test ping.')
