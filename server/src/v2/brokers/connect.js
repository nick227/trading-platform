/**
 * Connecting a broker for read-only fill sync, and building the adapter for a stored connection.
 *
 * Slice 1 accepts Alpaca API keys for PAPER accounts only. Alpaca keys can trade (there is no read-only key
 * scope), so live keys are refused unless the user is on V2_BROKER_LIVE_READ_USER_IDS (off by default; for the
 * owner's own dogfooding). Keys are verified against /v2/account before anything is stored, stored encrypted
 * (AES-256-GCM, utils/encryption.js), and never returned, logged or written to an audit row.
 */
import { randomUUID } from 'node:crypto'
import { encrypt, decrypt } from '../../utils/encryption.js'
import { BrokerReadError } from './adapter.js'
import { createAlpacaReadAdapter } from './alpacaRead.js'
import { createSchwabReadAdapter } from './schwabRead.js'
import { ensureFreshSchwabAccessToken } from './schwabOAuth.js'

export const KEY_ENVIRONMENTS = Object.freeze(['alpaca_paper', 'alpaca_live'])

export class BrokerConnectError extends Error {
  constructor(message, code, statusCode = 400) { super(message); this.code = code; this.statusCode = statusCode }
}

/** Live read is per-user and off unless the operator lists the user id. */
export function liveReadAllowed(userId, env = process.env) {
  const ids = String(env.V2_BROKER_LIVE_READ_USER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  return Boolean(userId) && ids.includes(String(userId))
}

export function keyEnvironmentsFor(userId, env = process.env) {
  return liveReadAllowed(userId, env) ? [...KEY_ENVIRONMENTS] : ['alpaca_paper']
}

/** A stored connection the sync loop reads: Alpaca API keys, active. */
// Rows that predate Slice 1 (old TradeLoom key connections) are marked syncStatus 'legacy' by the migration and are
// never synced until the user connects the account again from Settings → Connections.
export const LEGACY_SYNC_STATUS = 'legacy'
export const PENDING_ACCOUNT_SYNC_STATUS = 'pending_account'
export const isKeySyncConnection = (row) => row?.provider === 'alpaca' && (row.authMode ?? 'api_key') === 'api_key' && row.status === 'active'
  && row.syncStatus !== LEGACY_SYNC_STATUS
export const isSchwabSyncConnection = (row) => row?.provider === 'schwab' && row?.authMode === 'oauth2' && row?.status === 'active'
  && row?.syncStatus !== LEGACY_SYNC_STATUS && row?.syncStatus !== PENDING_ACCOUNT_SYNC_STATUS
export const isSyncConnection = (row) => isKeySyncConnection(row) || isSchwabSyncConnection(row)

/** The read adapter for a stored connection (decrypts its keys). Refuses live without the allowlist. */
export function adapterFor(connection, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
  if (!isKeySyncConnection(connection)) throw new BrokerReadError('not_a_sync_connection')
  if (connection.environment === 'alpaca_live' && !liveReadAllowed(connection.userId, env)) throw new BrokerReadError('live_read_not_allowed')
  let apiKey; let apiSecret
  try {
    apiKey = decrypt(connection.encryptedApiKey)
    apiSecret = decrypt(connection.encryptedApiSecret)
  } catch {
    throw new BrokerReadError('credentials_unreadable', { credential: true })
  }
  return createAlpacaReadAdapter({ apiKey, apiSecret, environment: connection.environment, fetchImpl })
}

/** Async read adapter builder supporting both Alpaca API-key sync and Schwab OAuth2 sync (with token refresh). */
export async function adapterForConnection(db, connection, { env = process.env, fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  if (isKeySyncConnection(connection)) return adapterFor(connection, { env, fetchImpl })
  if (isSchwabSyncConnection(connection)) {
    const accessToken = await ensureFreshSchwabAccessToken(db, connection, { env, fetchImpl, now })
    return createSchwabReadAdapter({ accessToken, accountHash: connection.externalAccountId, fetchImpl })
  }
  throw new BrokerReadError('not_a_sync_connection')
}

/**
 * POST /api/connections/alpaca/keys. Verifies the keys, then creates or rotates the user's connection for that
 * Alpaca account. Returns the stored row's id (the caller lists connections for the view).
 */
export async function connectAlpacaKeys(db, { userId, apiKey, apiSecret, environment = 'alpaca_paper', env = process.env, fetchImpl = globalThis.fetch, now = new Date(), makeAdapter = createAlpacaReadAdapter }) {
  const key = String(apiKey ?? '').trim()
  const secret = String(apiSecret ?? '').trim()
  if (!key || !secret || key.length > 128 || secret.length > 256) throw new BrokerConnectError('Enter your Alpaca API key ID and secret.', 'BAD_KEYS')
  if (!KEY_ENVIRONMENTS.includes(environment)) throw new BrokerConnectError('Unknown Alpaca environment.', 'BAD_ENVIRONMENT')
  if (environment === 'alpaca_live' && !liveReadAllowed(userId, env)) {
    throw new BrokerConnectError('Live accounts connect through Alpaca OAuth, which is not available yet. Use paper keys for now.', 'LIVE_READ_NOT_ALLOWED', 403)
  }
  let account
  try {
    account = await makeAdapter({ apiKey: key, apiSecret: secret, environment, fetchImpl }).getAccount()
  } catch (err) {
    if (err instanceof BrokerReadError && err.credential) {
      throw new BrokerConnectError(environment === 'alpaca_paper' ? 'Alpaca rejected these keys. Paper keys come from the Paper Trading dashboard.' : 'Alpaca rejected these keys.', 'INVALID_KEYS', 400)
    }
    throw new BrokerConnectError('Could not reach Alpaca to check the keys. Try again.', 'BROKER_UNREACHABLE', 502)
  }
  const externalAccountId = String(account.accountNumber ?? '').slice(0, 128)
  if (!externalAccountId) throw new BrokerConnectError('Alpaca returned no account number.', 'BROKER_UNREACHABLE', 502)
  const data = {
    encryptedApiKey: encrypt(key), encryptedApiSecret: encrypt(secret), keyVersion: 1, status: 'active', authMode: 'api_key',
    lastVerifiedAt: now, disconnectedAt: null, revokedAt: null, syncStatus: 'idle', lastError: null, syncLeaseUntil: null,
    accountSnapshot: { equity: account.equity, buyingPower: account.buyingPower, cash: account.cash, currency: account.currency, status: account.status, at: now.toISOString() },
  }
  const existing = await db.brokerConnection.findFirst({ where: { userId, provider: 'alpaca', environment, externalAccountId }, select: { id: true } })
  if (existing) {
    await db.brokerConnection.update({ where: { id: existing.id }, data })
    return { id: existing.id, rotated: true }
  }
  const row = await db.brokerConnection.create({ data: { id: `bcn_${randomUUID()}`, userId, provider: 'alpaca', environment, externalAccountId, ...data } })
  return { id: row.id, rotated: false }
}
