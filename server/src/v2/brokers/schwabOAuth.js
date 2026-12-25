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
import { simulationSessionDateAt } from '../../execution/simulation/calendar.js'
import { rebuildDay } from '../ledger.js'
import { BrokerReadError, PENDING_ACCOUNT_SYNC_STATUS } from './adapter.js'
import { BrokerConnectError } from './connect.js'
import { createSchwabReadAdapter } from './schwabRead.js'

export const SCHWAB_AUTHORIZE_URL = 'https://api.schwabapi.com/v1/oauth/authorize'
export const SCHWAB_TOKEN_URL = 'https://api.schwabapi.com/v1/oauth/token'
export const SCHWAB_ACCOUNT_NUMBERS_URL = 'https://api.schwabapi.com/trader/v1/accounts/accountNumbers'
export const SCHWAB_ACCOUNTS_URL = 'https://api.schwabapi.com/trader/v1/accounts'
export const SCHWAB_ACCESS_REFRESH_BUFFER_MS = 5 * 60 * 1000
export const SCHWAB_REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const SCHWAB_STATE_TTL_MS = 10 * 60 * 1000
export const SCHWAB_TERMINAL_REFRESH_ERRORS = Object.freeze(['schwab_refresh_expired', 'schwab_refresh_failed'])
const ALLOWED_RETURN_TO = Object.freeze(['/schedule', '/settings/connections', '/onboarding'])
const DEFAULT_ACCESS_TTL_SEC = 1800
const DEFAULT_TIMEOUT_MS = 8_000

const b64url = (input) => Buffer.from(input).toString('base64url')

export function sanitizeReturnTo(value) {
  const s = typeof value === 'string' ? value.trim() : ''
  return ALLOWED_RETURN_TO.includes(s) ? s : '/settings/connections'
}

/** Optional allowlist for Individual-app dogfooding; empty = Commercial mode (all users). */
export function schwabAllowedForUser(userId, env = process.env) {
  const ids = String(env?.V2_SCHWAB_ALLOWED_USER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!ids.length) return true
  return Boolean(userId) && ids.includes(String(userId))
}

export function isSchwabEnabledForUser(userId, env = process.env) {
  return isSchwabConfigured(env) && schwabAllowedForUser(userId, env)
}

export function maskAccountNumber(num) {
  const digits = String(num ?? '').replace(/\D/g, '')
  if (digits.length >= 4) return `••••${digits.slice(-4)}`
  const raw = String(num ?? '').trim()
  if (raw.length >= 4) return `••••${raw.slice(-4)}`
  return '••••'
}

export function formatAccountLabel({ accountType = null, nickname = null, description = null, masked = '••••' } = {}) {
  const raw = [nickname, accountType, description].filter((v) => typeof v === 'string' && v.trim()).join(' ').toUpperCase()
  let kind = null
  if (raw.includes('ROTH')) kind = 'Roth IRA'
  else if (raw.includes('ROLLOVER')) kind = 'Rollover IRA'
  else if (raw.includes('IRA')) kind = 'IRA'
  else if (raw.includes('MARGIN')) kind = 'Margin'
  else if (raw.includes('CASH')) kind = 'Cash'
  else if (typeof nickname === 'string' && nickname.trim()) kind = nickname.trim().slice(0, 32)
  else if (typeof accountType === 'string' && accountType.trim()) {
    kind = accountType.trim().replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 32)
  }
  return kind ? `${kind} · ${masked}` : `Account · ${masked}`
}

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

export function createSchwabState({ userId, now = new Date(), env = process.env, returnTo = '/settings/connections' } = {}) {
  if (!userId) throw new BrokerConnectError('User required to start Schwab OAuth.', 'BAD_STATE', 400)
  const payload = {
    u: String(userId),
    exp: now.getTime() + SCHWAB_STATE_TTL_MS,
    n: randomBytes(8).toString('hex'),
    r: sanitizeReturnTo(returnTo),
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
  return { ok: true, userId: String(payload.u), returnTo: sanitizeReturnTo(payload.r) }
}

export function buildSchwabAuthorizeUrl({ userId, env = process.env, now = new Date(), returnTo = '/settings/connections' } = {}) {
  if (!isSchwabConfigured(env)) {
    throw new BrokerConnectError('Schwab OAuth is not configured in this environment.', 'SCHWAB_NOT_CONFIGURED', 503)
  }
  const { clientId, redirectUri } = schwabConfig(env)
  const state = createSchwabState({ userId, now, env, returnTo })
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

export async function fetchSchwabAccountsWithMetadata({
  accessToken,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const numbers = await fetchSchwabAccountNumbers({ accessToken, fetchImpl, timeoutMs })
  const metaByNumber = new Map()
  try {
    const res = await fetchImpl(SCHWAB_ACCOUNTS_URL, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: 'application/json',
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (res?.ok) {
      const list = await res.json()
      for (const item of Array.isArray(list) ? list : []) {
        const sa = item?.securitiesAccount ?? item ?? null
        const num = String(sa?.accountNumber ?? '').trim()
        if (!num) continue
        metaByNumber.set(num, {
          accountType: sa?.type ?? sa?.accountType ?? null,
          nickname: sa?.nickname ?? null,
          description: sa?.description ?? null,
        })
      }
    }
  } catch {
    // Best-effort enrichment only; /accountNumbers remains authoritative.
  }

  // Never persist raw account numbers — only hashValue + masked label.
  return numbers.map((entry) => {
    const meta = metaByNumber.get(entry.accountNumber) ?? {}
    const masked = maskAccountNumber(entry.accountNumber)
    const accountType = meta.accountType ?? null
    const label = formatAccountLabel({
      accountType,
      nickname: meta.nickname ?? null,
      description: meta.description ?? null,
      masked,
    })
    return { hashValue: entry.hashValue, masked, accountType, label }
  })
}

async function recalibrateTodayRisk(db, userId, now) {
  if (!db?.riskDayState?.upsert || !db?.tradeFill?.findMany) return
  try {
    await rebuildDay(db, userId, simulationSessionDateAt(now))
  } catch {
    // Best-effort: never fail OAuth connect/account-select if risk tables are unavailable.
  }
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
  if (!schwabAllowedForUser(userId, env)) {
    throw new BrokerConnectError('Schwab OAuth is restricted to allowlisted accounts in this environment.', 'SCHWAB_NOT_ALLOWED', 403)
  }
  if (!String(code ?? '').trim()) {
    throw new BrokerConnectError('Missing Schwab authorization code.', 'INVALID_CODE', 400)
  }
  const verified = verifySchwabState(state, { expectedUserId: userId, now, env })
  if (!verified.ok) {
    throw new BrokerConnectError('Schwab sign-in session expired or did not match. Please try again.', verified.reason.toUpperCase(), 400)
  }

  const tokens = await exchangeSchwabCode({ code, env, fetchImpl, now })
  const availableAccounts = await fetchSchwabAccountsWithMetadata({ accessToken: tokens.accessToken, fetchImpl })

  const existing = await db.brokerConnection.findFirst({
    where: { userId, provider: 'schwab', environment: 'schwab_live' },
    orderBy: { createdAt: 'desc' },
  })

  let chosen = null
  let needsAccountSelection = false
  if (availableAccounts.length === 1) {
    chosen = availableAccounts[0]
  } else if (existing && existing.syncStatus !== PENDING_ACCOUNT_SYNC_STATUS) {
    chosen = availableAccounts.find((a) => a.hashValue === existing.externalAccountId) ?? null
    if (!chosen) needsAccountSelection = true
  } else {
    needsAccountSelection = true
  }

  let accountSnapshot
  if (needsAccountSelection) {
    accountSnapshot = {
      availableAccounts,
      at: now.toISOString(),
    }
  } else {
    let account
    try {
      account = await makeAdapter({ accessToken: tokens.accessToken, accountHash: chosen.hashValue, fetchImpl }).getAccount()
    } catch (err) {
      if (err instanceof BrokerReadError && err.credential) {
        throw new BrokerConnectError('Schwab denied read access to the account.', 'ACCOUNT_LOOKUP_FAILED', 400)
      }
      throw new BrokerConnectError('Could not reach Schwab to verify the account.', 'BROKER_UNREACHABLE', 502)
    }
    accountSnapshot = {
      equity: account.equity,
      buyingPower: account.buyingPower,
      cash: account.cash,
      currency: account.currency,
      status: account.status,
      accountNumberMasked: chosen.masked,
      accountLabel: chosen.label,
      availableAccounts,
      at: now.toISOString(),
    }
  }

  const externalAccountId = String((chosen ?? availableAccounts[0]).hashValue).slice(0, 128)
  const data = {
    externalAccountId,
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
    syncStatus: needsAccountSelection ? PENDING_ACCOUNT_SYNC_STATUS : 'idle',
    lastError: null,
    syncLeaseUntil: null,
    accountSnapshot,
  }

  if (existing) {
    await db.brokerConnection.update({ where: { id: existing.id }, data })
    if (!needsAccountSelection) await recalibrateTodayRisk(db, userId, now)
    return { id: existing.id, rotated: true, needsAccountSelection, returnTo: verified.returnTo }
  }
  const row = await db.brokerConnection.create({
    data: { id: `bcn_${randomUUID()}`, userId, provider: 'schwab', environment: 'schwab_live', ...data },
  })
  if (!needsAccountSelection) await recalibrateTodayRisk(db, userId, now)
  return { id: row.id, rotated: false, needsAccountSelection, returnTo: verified.returnTo }
}

/** Selects or switches the active Schwab account hash on an existing OAuth2 connection (no re-auth). */
export async function selectSchwabAccount(db, {
  userId,
  connectionId,
  accountHash,
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = new Date(),
  makeAdapter = createSchwabReadAdapter,
} = {}) {
  if (!schwabAllowedForUser(userId, env)) {
    throw new BrokerConnectError('Schwab OAuth is restricted to allowlisted accounts in this environment.', 'SCHWAB_NOT_ALLOWED', 403)
  }
  const connection = await db.brokerConnection.findFirst({
    where: { id: String(connectionId), userId, provider: 'schwab', authMode: 'oauth2', status: 'active' },
  })
  if (!connection) {
    throw new BrokerConnectError('Active Schwab connection not found.', 'NOT_FOUND', 404)
  }
  const targetHash = String(accountHash ?? '').trim()
  if (!targetHash) {
    throw new BrokerConnectError('Pick a Schwab account to continue.', 'INVALID_ACCOUNT', 400)
  }

  let accessToken
  try {
    accessToken = await ensureFreshSchwabAccessToken(db, connection, { env, fetchImpl, now })
  } catch (err) {
    if (err instanceof BrokerReadError) {
      throw new BrokerConnectError('Your Schwab session expired. Please reconnect.', String(err.code).toUpperCase(), 409)
    }
    throw err
  }

  let availableAccounts = Array.isArray(connection.accountSnapshot?.availableAccounts)
    ? connection.accountSnapshot.availableAccounts
    : []
  let chosen = availableAccounts.find((a) => a.hashValue === targetHash) ?? null
  if (!chosen) {
    availableAccounts = await fetchSchwabAccountsWithMetadata({ accessToken, fetchImpl })
    chosen = availableAccounts.find((a) => a.hashValue === targetHash) ?? null
  }
  if (!chosen) {
    throw new BrokerConnectError('Selected Schwab account was not found on this login.', 'INVALID_ACCOUNT', 400)
  }

  let account
  try {
    account = await makeAdapter({ accessToken, accountHash: chosen.hashValue, fetchImpl }).getAccount()
  } catch (err) {
    if (err instanceof BrokerReadError && err.credential) {
      throw new BrokerConnectError('Schwab denied read access to the selected account.', 'ACCOUNT_LOOKUP_FAILED', 400)
    }
    throw new BrokerConnectError('Could not reach Schwab to verify the selected account.', 'BROKER_UNREACHABLE', 502)
  }

  const switched = connection.externalAccountId !== chosen.hashValue || connection.syncStatus === PENDING_ACCOUNT_SYNC_STATUS
  await db.brokerConnection.update({
    where: { id: connection.id },
    data: {
      externalAccountId: String(chosen.hashValue).slice(0, 128),
      syncStatus: 'idle',
      lastError: null,
      lastVerifiedAt: now,
      ...(switched ? { lastCursor: null } : {}),
      accountSnapshot: {
        equity: account.equity,
        buyingPower: account.buyingPower,
        cash: account.cash,
        currency: account.currency,
        status: account.status,
        accountNumberMasked: chosen.masked,
        accountLabel: chosen.label,
        availableAccounts,
        at: now.toISOString(),
      },
    },
  })
  if (switched && db.brokerPosition?.deleteMany) {
    await db.brokerPosition.deleteMany({ where: { brokerConnectionId: connection.id } })
  }
  await recalibrateTodayRisk(db, userId, now)
  return { id: connection.id, accountLabel: chosen.label, accountHash: chosen.hashValue }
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
