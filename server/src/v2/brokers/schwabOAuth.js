/**
 * Charles Schwab Commercial OAuth 2.0 lifecycle (read-only fill sync).
 *
 * Matches docs/ops/SCHWAB_OAUTH_APP_PACKET.md:
 * - Authorize: https://api.schwabapi.com/v1/oauth/authorize
 * - Token:     https://api.schwabapi.com/v1/oauth/token (HTTP Basic + form-urlencoded)
 * - Accounts:  https://api.schwabapi.com/trader/v1/accounts/accountNumbers
 * - Access token lifetime: ~30 min (refreshed 5 min early)
 * - Refresh token ceiling: 7 days from creation (never extended by refresh)
 * - Fail-closed: expired/failed refresh tokens are never retried in a loop.
 *
 * Never logs, returns, or audits raw codes, access tokens, refresh tokens, or client secrets.
 */
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { decrypt, encrypt } from '../../utils/encryption.js'
import { BrokerReadError } from './adapter.js'
import { BrokerConnectError } from './connect.js'
import { createSchwabReadAdapter } from './schwabRead.js'

export const SCHWAB_AUTHORIZE_URL = 'https://api.schwabapi.com/v1/oauth/authorize'
export const SCHWAB_TOKEN_URL = 'https://api.schwabapi.com/v1/oauth/token'
export const SCHWAB_ACCOUNT_NUMBERS_URL = 'https://api.schwabapi.com/trader/v1/accounts/accountNumbers'
export const SCHWAB_ACCESS_REFRESH_BUFFER_MS = 5 * 60 * 1000
export const SCHWAB_REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const SCHWAB_STATE_TTL_MS = 10 * 60 * 1000
export const SCHWAB_TERMINAL_REFRESH_ERRORS = Object.freeze(['schwab_refresh_expired', 'schwab_refresh_failed'])
const DEFAULT_ACCESS_TTL_SEC = 1800
const DEFAULT_TIMEOUT_MS = 8_000

const b64url = (input) => Buffer.from(input).toString('base64url')

export function schwabConfig(env = process.env) {
  return {
    clientId: String(env?.SCHWAB_OAUTH_CLIENT_ID ?? '').trim(),
    clientSecret: String(env?.SCHWAB_OAUTH_CLIENT_SECRET ?? '').trim(),
    redirectUri: String(env?.SCHWAB_OAUTH_REDIRECT_URI ?? '').trim(),
  }
}

export function isSchwabConfigured(env = process.env) {
  const { clientId, clientSecret, redirectUri } = schwabConfig(env)
  if (!clientId || !clientSecret || !redirectUri) return false
  try {
    const parsed = new URL(redirectUri)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

function stateSigningSecret(env = process.env) {
  const { clientSecret } = schwabConfig(env)
  const key = String(env?.ENCRYPTION_KEY_CURRENT || env?.ENCRYPTION_KEY || env?.JWT_SECRET || '').trim()
  return `${clientSecret}:${key}`
}

function signStatePayload(encodedPayload, env = process.env) {
  return createHmac('sha256', stateSigningSecret(env)).update(encodedPayload).digest('base64url')
}

export function createSchwabState({ userId, now = new Date(), env = process.env } = {}) {
  if (!userId) throw new BrokerConnectError('User required to start Schwab OAuth.', 'BAD_STATE', 400)
  const payload = {
    u: String(userId),
    exp: now.getTime() + SCHWAB_STATE_TTL_MS,
    n: randomBytes(8).toString('hex'),
  }
  const encoded = b64url(JSON.stringify(payload))
  const sig = signStatePayload(encoded, env)
  return `${encoded}.${sig}`
}

export function verifySchwabState(state, { expectedUserId, now = new Date(), env = process.env } = {}) {
  if (typeof state !== 'string' || !state.includes('.')) return { ok: false, reason: 'invalid_state' }
  const parts = state.split('.')
  if (parts.length !== 2) return { ok: false, reason: 'invalid_state' }
  const [encoded, sig] = parts
  if (!encoded || !sig) return { ok: false, reason: 'invalid_state' }

  const expectedSig = signStatePayload(encoded, env)
  const sigBuf = Buffer.from(sig)
  const expBuf = Buffer.from(expectedSig)
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, reason: 'invalid_state' }
  }

  let payload
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    return { ok: false, reason: 'invalid_state' }
  }

  if (!payload || typeof payload.exp !== 'number' || payload.exp <= now.getTime()) {
    return { ok: false, reason: 'expired_state' }
  }
  if (!expectedUserId || String(payload.u) !== String(expectedUserId)) {
    return { ok: false, reason: 'invalid_state' }
  }
  return { ok: true, userId: String(payload.u) }
}

export function buildSchwabAuthorizeUrl({ userId, env = process.env, now = new Date() } = {}) {
  if (!isSchwabConfigured(env)) {
    throw new BrokerConnectError('Schwab OAuth is not configured in this environment.', 'SCHWAB_NOT_CONFIGURED', 503)
  }
  const { clientId, redirectUri } = schwabConfig(env)
  const state = createSchwabState({ userId, now, env })
  const url = new URL(SCHWAB_AUTHORIZE_URL)
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('state', state)
  return { authorizeUrl: url.toString(), state }
}

function basicAuthHeader(clientId, clientSecret) {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`
}

export async function exchangeSchwabCode({
  code,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = new Date(),
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (!isSchwabConfigured(env)) {
    throw new BrokerConnectError('Schwab OAuth is not configured in this environment.', 'SCHWAB_NOT_CONFIGURED', 503)
  }
  const trimmedCode = String(code ?? '').trim()
  if (!trimmedCode) throw new BrokerConnectError('Missing authorization code.', 'INVALID_CODE', 400)

  const { clientId, clientSecret, redirectUri } = schwabConfig(env)
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: trimmedCode,
    redirect_uri: redirectUri,
  })

  let res
  try {
    res = await fetchImpl(SCHWAB_TOKEN_URL, {
      method: 'POST',
      headers: {
        authorization: basicAuthHeader(clientId, clientSecret),
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new BrokerConnectError('Could not reach Schwab to exchange authorization code.', 'TOKEN_EXCHANGE_FAILED', 502)
  }

  if (!res.ok) {
    throw new BrokerConnectError('Schwab rejected the authorization code.', 'TOKEN_EXCHANGE_FAILED', res.status === 400 || res.status === 401 ? 400 : 502)
  }

  let data
  try {
    data = await res.json()
  } catch {
    throw new BrokerConnectError('Schwab returned an invalid token response.', 'TOKEN_EXCHANGE_FAILED', 502)
  }

  const accessToken = typeof data?.access_token === 'string' ? data.access_token.trim() : ''
  const refreshToken = typeof data?.refresh_token === 'string' ? data.refresh_token.trim() : ''
  if (!accessToken || !refreshToken) {
    throw new BrokerConnectError('Schwab token response was missing required tokens.', 'TOKEN_EXCHANGE_FAILED', 502)
  }

  const expiresInSec = Number(data.expires_in) > 0 ? Number(data.expires_in) : DEFAULT_ACCESS_TTL_SEC
  return {
    accessToken,
    refreshToken,
    accessExpiresAt: new Date(now.getTime() + expiresInSec * 1000),
    refreshExpiresAt: new Date(now.getTime() + SCHWAB_REFRESH_TTL_MS),
    scope: typeof data.scope === 'string' && data.scope.trim() ? data.scope.trim() : 'readonly',
  }
}

export async function refreshSchwabToken({
  refreshToken,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = new Date(),
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (!isSchwabConfigured(env)) {
    throw new BrokerReadError('schwab_not_configured')
  }
  const { clientId, clientSecret } = schwabConfig(env)
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: String(refreshToken ?? ''),
  })

  let res
  try {
    res = await fetchImpl(SCHWAB_TOKEN_URL, {
      method: 'POST',
      headers: {
        authorization: basicAuthHeader(clientId, clientSecret),
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: body.toString(),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new BrokerReadError('schwab_token_unreachable', { retryable: true })
  }

  if (!res.ok) {
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new BrokerReadError('schwab_refresh_failed', { credential: true })
    }
    throw new BrokerReadError('schwab_token_unreachable', { retryable: res.status === 429 || res.status >= 500 })
  }

  let data
  try {
    data = await res.json()
  } catch {
    throw new BrokerReadError('schwab_token_unreachable')
  }

  const accessToken = typeof data?.access_token === 'string' ? data.access_token.trim() : ''
  if (!accessToken) {
    throw new BrokerReadError('schwab_refresh_failed', { credential: true })
  }
  const nextRefreshToken = typeof data?.refresh_token === 'string' && data.refresh_token.trim()
    ? data.refresh_token.trim()
    : refreshToken
  const expiresInSec = Number(data.expires_in) > 0 ? Number(data.expires_in) : DEFAULT_ACCESS_TTL_SEC
  return {
    accessToken,
    refreshToken: nextRefreshToken,
    accessExpiresAt: new Date(now.getTime() + expiresInSec * 1000),
  }
}

export async function fetchSchwabAccountNumbers({
  accessToken,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  let res
  try {
    res = await fetchImpl(SCHWAB_ACCOUNT_NUMBERS_URL, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new BrokerConnectError('Could not reach Schwab to look up accounts.', 'BROKER_UNREACHABLE', 502)
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new BrokerConnectError('Schwab rejected the access token.', 'ACCOUNT_LOOKUP_FAILED', 400)
    }
    throw new BrokerConnectError('Could not load Schwab account numbers.', 'BROKER_UNREACHABLE', 502)
  }

  let list
  try {
    list = await res.json()
  } catch {
    throw new BrokerConnectError('Schwab returned an invalid account list.', 'BROKER_UNREACHABLE', 502)
  }

  const entries = (Array.isArray(list) ? list : [])
    .filter((entry) => entry && typeof entry.hashValue === 'string' && entry.hashValue.trim())
    .map((entry) => ({
      accountNumber: String(entry.accountNumber ?? '').trim(),
      hashValue: entry.hashValue.trim(),
    }))

  if (!entries.length) {
    throw new BrokerConnectError('No Schwab trading accounts were found for this login.', 'NO_SCHWAB_ACCOUNT', 400)
  }
  return entries
}

export async function completeSchwabOAuth(db, {
  userId,
  code,
  state,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = new Date(),
  makeAdapter = createSchwabReadAdapter,
} = {}) {
  if (!isSchwabConfigured(env)) {
    throw new BrokerConnectError('Schwab OAuth is not configured in this environment.', 'SCHWAB_NOT_CONFIGURED', 503)
  }
  if (!String(code ?? '').trim()) {
    throw new BrokerConnectError('Missing Schwab authorization code.', 'INVALID_CODE', 400)
  }
  const verified = verifySchwabState(state, { expectedUserId: userId, now, env })
  if (!verified.ok) {
    throw new BrokerConnectError('Schwab sign-in session expired or did not match. Please try again.', verified.reason.toUpperCase(), 400)
  }

  const tokens = await exchangeSchwabCode({ code, env, fetchImpl, now })
  const accounts = await fetchSchwabAccountNumbers({ accessToken: tokens.accessToken, fetchImpl })
  const primary = accounts[0]

  let account
  try {
    account = await makeAdapter({ accessToken: tokens.accessToken, accountHash: primary.hashValue, fetchImpl }).getAccount()
  } catch (err) {
    if (err instanceof BrokerReadError && err.credential) {
      throw new BrokerConnectError('Schwab denied read access to the account.', 'ACCOUNT_LOOKUP_FAILED', 400)
    }
    throw new BrokerConnectError('Could not reach Schwab to verify the account.', 'BROKER_UNREACHABLE', 502)
  }

  const data = {
    encryptedApiKey: '',
    encryptedApiSecret: '',
    encryptedAccessToken: encrypt(tokens.accessToken),
    encryptedRefreshToken: encrypt(tokens.refreshToken),
    accessExpiresAt: tokens.accessExpiresAt,
    refreshExpiresAt: tokens.refreshExpiresAt,
    scopes: tokens.scope || 'readonly',
    keyVersion: 1,
    status: 'active',
    authMode: 'oauth2',
    lastVerifiedAt: now,
    disconnectedAt: null,
    revokedAt: null,
    syncStatus: 'idle',
    lastError: null,
    syncLeaseUntil: null,
    accountSnapshot: {
      equity: account.equity,
      buyingPower: account.buyingPower,
      cash: account.cash,
      currency: account.currency,
      status: account.status,
      at: now.toISOString(),
    },
  }

  const externalAccountId = String(primary.hashValue).slice(0, 128)
  const existing = await db.brokerConnection.findFirst({
    where: { userId, provider: 'schwab', environment: 'schwab_live', externalAccountId },
    select: { id: true },
  })
  if (existing) {
    await db.brokerConnection.update({ where: { id: existing.id }, data })
    return { id: existing.id, rotated: true }
  }
  const row = await db.brokerConnection.create({
    data: { id: `bcn_${randomUUID()}`, userId, provider: 'schwab', environment: 'schwab_live', externalAccountId, ...data },
  })
  return { id: row.id, rotated: false }
}

export async function ensureFreshSchwabAccessToken(db, connection, {
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = new Date(),
} = {}) {
  if (SCHWAB_TERMINAL_REFRESH_ERRORS.includes(connection?.lastError)) {
    throw new BrokerReadError(connection.lastError, { credential: true })
  }
  if (connection?.refreshExpiresAt && new Date(connection.refreshExpiresAt).getTime() <= now.getTime()) {
    throw new BrokerReadError('schwab_refresh_expired', { credential: true })
  }

  const accessFresh = connection?.accessExpiresAt
    && new Date(connection.accessExpiresAt).getTime() > now.getTime() + SCHWAB_ACCESS_REFRESH_BUFFER_MS
  if (accessFresh && connection?.encryptedAccessToken) {
    try {
      return decrypt(connection.encryptedAccessToken)
    } catch {
      throw new BrokerReadError('credentials_unreadable', { credential: true })
    }
  }

  if (!isSchwabConfigured(env)) {
    throw new BrokerReadError('schwab_not_configured')
  }

  let refreshToken
  try {
    refreshToken = decrypt(connection?.encryptedRefreshToken)
  } catch {
    throw new BrokerReadError('credentials_unreadable', { credential: true })
  }
  if (!refreshToken) {
    throw new BrokerReadError('credentials_unreadable', { credential: true })
  }

  const refreshed = await refreshSchwabToken({ refreshToken, env, fetchImpl, now })
  const updateData = {
    encryptedAccessToken: encrypt(refreshed.accessToken),
    accessExpiresAt: refreshed.accessExpiresAt,
  }
  if (refreshed.refreshToken && refreshed.refreshToken !== refreshToken) {
    updateData.encryptedRefreshToken = encrypt(refreshed.refreshToken)
  }
  // Never extend refreshExpiresAt — 7-day ceiling from original OAuth authorization.
  await db.brokerConnection.update({ where: { id: connection.id }, data: updateData })
  return refreshed.accessToken
}
