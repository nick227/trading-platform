/**
 * The broker provider registry: which stored connections sync, and how each provider's read adapter is built.
 *
 * Every caller asks it: the sync step (sync.syncBrokerConnection checks eligibility before it claims a row, so no
 * caller can bypass it), manual refresh, Settings "Refresh now", the desk and the worker loop. Adding a provider
 * means adding one entry here and its read adapter; nothing else spells out the syncable-provider rule.
 *
 *   SYNC_CONNECTION_WHERE   Prisma filter for the structurally syncable rows (active, right auth mode, not legacy /
 *                           pending_account). isSyncConnection(row) is the same rule on a row.
 *   syncEligibility(row)    { ok, reason }: structure, then the provider's per-user switch (the Schwab allowlist),
 *                           then whatever blocks a sync (Schwab: a terminal token error or an expired refresh token).
 *                           reason: not_syncable | not_enabled | reconnect_required.
 *   adapterForConnection()  the provider's BrokerReadAdapter for a syncable row.
 */
import { decrypt } from '../../utils/encryption.js'
import { BrokerReadError, LEGACY_SYNC_STATUS, PENDING_ACCOUNT_SYNC_STATUS } from './adapter.js'
import { createAlpacaReadAdapter } from './alpacaRead.js'
import { createSchwabReadAdapter } from './schwabRead.js'
import { liveReadAllowed } from './connect.js'
import { ensureFreshSchwabAccessToken, isSchwabEnabledForUser, SCHWAB_TERMINAL_REFRESH_ERRORS } from './schwabOAuth.js'

/** Alpaca API keys: decrypts them; refuses live keys unless the user is on the live-read allowlist. */
export function alpacaKeyAdapter(connection, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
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

const PROVIDERS = Object.freeze({
  alpaca: {
    authMode: 'api_key',
    enabledFor: () => true, // key sync is on for everyone; live keys are refused inside the adapter
    blocked: () => null,
    adapter: async (_db, row, { env, fetchImpl }) => alpacaKeyAdapter(row, { env, fetchImpl }),
  },
  schwab: {
    authMode: 'oauth2',
    enabledFor: (userId, env) => isSchwabEnabledForUser(userId, env), // configured, and the user is on the allowlist
    // Fail-closed: a refresh that failed for good or a refresh token past its 7 days needs the user to log in again.
    blocked: (row, now) => (SCHWAB_TERMINAL_REFRESH_ERRORS.includes(row.lastError)
      || (row.refreshExpiresAt && new Date(row.refreshExpiresAt).getTime() <= now.getTime()) ? 'reconnect_required' : null),
    adapter: async (db, row, { env, fetchImpl, now }) => createSchwabReadAdapter({
      accessToken: await ensureFreshSchwabAccessToken(db, row, { env, fetchImpl, now }), accountHash: row.externalAccountId, fetchImpl,
    }),
  },
})

const NOT_SYNCING = Object.freeze([LEGACY_SYNC_STATUS, PENDING_ACCOUNT_SYNC_STATUS])
const authModeOf = (row) => row?.authMode ?? 'api_key' // the column defaults to api_key

export const SYNC_CONNECTION_WHERE = Object.freeze({
  status: 'active',
  syncStatus: { notIn: NOT_SYNCING },
  OR: Object.entries(PROVIDERS).map(([provider, p]) => ({ provider, authMode: p.authMode })),
})

/** The columns syncEligibility reads; add them to any select whose rows it checks. */
export const SYNC_ELIGIBILITY_SELECT = Object.freeze({
  id: true, userId: true, provider: true, authMode: true, status: true, syncStatus: true, lastError: true, refreshExpiresAt: true,
})

/** The SYNC_CONNECTION_WHERE rule on one row. */
export function isSyncConnection(row) {
  const p = PROVIDERS[row?.provider]
  return Boolean(p) && authModeOf(row) === p.authMode && row.status === 'active' && !NOT_SYNCING.includes(row.syncStatus)
}

/** May this connection sync now? `userId` defaults to the row's (pass it when the select leaves it out). */
export function syncEligibility(row, { env = process.env, now = new Date(), userId = row?.userId } = {}) {
  if (!isSyncConnection(row)) return { ok: false, reason: 'not_syncable' }
  const p = PROVIDERS[row.provider]
  if (!p.enabledFor(userId, env)) return { ok: false, reason: 'not_enabled' }
  const blocked = p.blocked(row, now)
  if (blocked) return { ok: false, reason: blocked }
  return { ok: true, reason: null }
}

/** The provider's read adapter for a syncable connection (decrypts / refreshes its credentials). */
export async function adapterForConnection(db, connection, { env = process.env, fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  if (!isSyncConnection(connection)) throw new BrokerReadError('not_a_sync_connection')
  return PROVIDERS[connection.provider].adapter(db, connection, { env, fetchImpl, now })
}

export const LIVE_BROKER_ENVIRONMENTS = Object.freeze(['schwab_live', 'alpaca_live'])
export const PAPER_BROKER_ENVIRONMENTS = Object.freeze(['alpaca_paper'])

/** Active, syncable live broker connection (excludes pending_account and legacy rows). */
export const isLiveSyncConnection = (row) => isSyncConnection(row) && LIVE_BROKER_ENVIRONMENTS.includes(row?.environment)

/** Paper trading connection whose fills isolate when a live broker is active. */
export const isPaperConnection = (row) => PAPER_BROKER_ENVIRONMENTS.includes(row?.environment)

/** Derives Paper-vs-Live isolation state from a user's BrokerConnection rows. Pure. */
export function paperIsolationFromConnections(rows = []) {
  const list = Array.isArray(rows) ? rows : []
  const hasLiveBroker = list.some((r) => isLiveSyncConnection(r))
  const paperConnectionIds = new Set(list.filter((r) => isPaperConnection(r)).map((r) => r.id))
  return { hasLiveBroker, paperConnectionIds }
}

/** Loads a user's Paper-vs-Live isolation state directly from BrokerConnection rows. */
export async function loadPaperIsolation(db, userId) {
  if (!db?.brokerConnection?.findMany) return { hasLiveBroker: false, paperConnectionIds: new Set() }
  const rows = await db.brokerConnection.findMany({
    where: { userId },
    select: { id: true, provider: true, authMode: true, environment: true, status: true, syncStatus: true },
  })
  return paperIsolationFromConnections(rows)
}
