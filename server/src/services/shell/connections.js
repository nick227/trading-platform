/**
 * /settings/connections: per-user broker connections (BYO OAuth quotes and read-only fill sync).
 *
 * No provider has partner credentials yet, so connect and sync answer "not enabled". Disconnect is real:
 * every stored credential is wiped, the row is marked disconnected + revoked, bound portfolios/bots are halted
 * (accountDomainService), the user's quote stream hook runs, and an audit row records ids only. Token values
 * are never selected into a response or written to a log.
 */
import { disconnectUserBrokerConnections } from '../accountDomainService.js'
import { logAdminAction } from '../adminService.js'
import { keyEnvironmentsFor } from '../../v2/brokers/connect.js'
import { PENDING_ACCOUNT_SYNC_STATUS } from '../../v2/brokers/adapter.js'
import { LIVE_BROKER_ENVIRONMENTS, syncEligibility } from '../../v2/brokers/registry.js'
import { simulationSessionDateAt } from '../../execution/simulation/calendar.js'
import { rebuildDay } from '../../v2/ledger.js'
import { buildSchwabAuthorizeUrl, isSchwabConfigured, isSchwabEnabledForUser } from '../../v2/brokers/schwabOAuth.js'
import { syncBrokerConnection } from '../../v2/brokers/sync.js'
import { loadHealthSummary } from '../../v2/healthSummary.js'

export const PROVIDERS = Object.freeze({
  tradier: { kind: 'quotes', envKey: 'TRADIER_OAUTH_CLIENT_ID', revokeUrl: null },
  alpaca: { kind: 'quotes', envKey: 'ALPACA_OAUTH_CLIENT_ID', revokeUrl: null },
  snaptrade: { kind: 'sync', envKey: 'SNAPTRADE_CLIENT_ID', revokeUrl: null },
  schwab: { kind: 'sync', envKey: 'SCHWAB_OAUTH_CLIENT_ID', revokeUrl: null },
})
export const RECONNECT_WARNING_MS = 48 * 60 * 60 * 1000

export class ConnectionError extends Error {
  constructor(message, code, statusCode = 400) { super(message); this.code = code; this.statusCode = statusCode }
}

// Providers stay disabled until partner OAuth credentials are configured (and allowlisted for dogfooding).
export const providerEnabled = (id, env = process.env, userId = null) => (
  id === 'schwab' ? (userId ? isSchwabEnabledForUser(userId, env) : isSchwabConfigured(env)) : false
)

/** Hook for the BYO-quotes slice: close this user's live stream for the connection. No per-user streams exist yet. */
export async function closeUserStream(_userId, _connectionId) {
  return { closed: false, reason: 'no_per_user_streams' }
}

const iso = (d) => (d ? new Date(d).toISOString() : null)

const num = (v) => (v == null ? null : Number(v))

export function connectionView(row, now = new Date()) {
  const refresh = row.refreshExpiresAt ? new Date(row.refreshExpiresAt) : null
  // Slice 1: Alpaca API keys are read-only fill sync (the OAuth "quotes" connection is a different thing).
  const keySync = row.provider === 'alpaca' && (row.authMode ?? 'api_key') === 'api_key'
  const schwabSync = row.provider === 'schwab' && row.authMode === 'oauth2'
  const snap = row.accountSnapshot ?? null
  return {
    id: row.id,
    provider: row.provider,
    kind: keySync ? 'sync' : PROVIDERS[row.provider]?.kind ?? null,
    authMode: row.authMode ?? 'api_key',
    authLabel: (row.authMode ?? 'api_key') === 'oauth2' ? 'OAuth' : 'API key (legacy)',
    environment: row.environment ?? null,
    status: row.status,
    scopes: row.scopes ?? null,
    accessExpiresAt: iso(row.accessExpiresAt),
    refreshExpiresAt: iso(refresh),
    // Server clock: within 48 hours of the Schwab refresh token's expiry (or past it) while still connected.
    reconnectWarning: row.provider === 'schwab' && row.status === 'active' && refresh != null && refresh.getTime() - now.getTime() <= RECONNECT_WARNING_MS,
    lastVerifiedAt: iso(row.lastVerifiedAt),
    disconnectedAt: iso(row.disconnectedAt),
    revokedAt: iso(row.revokedAt),
    createdAt: iso(row.createdAt),
    accountLabel: snap?.accountLabel ?? snap?.accountNumberMasked ?? null,
    accountHash: schwabSync && row.syncStatus !== PENDING_ACCOUNT_SYNC_STATUS ? (row.externalAccountId ?? null) : null,
    needsAccountSelection: schwabSync && row.status === 'active' && row.syncStatus === PENDING_ACCOUNT_SYNC_STATUS,
    accounts: schwabSync && Array.isArray(snap?.availableAccounts) ? snap.availableAccounts : [],
    sync: (keySync || schwabSync) ? {
      status: row.syncStatus ?? 'idle', lastSyncedAt: iso(row.lastSyncedAt), lastError: row.lastError ?? null,
      account: snap && (snap.equity != null || snap.buyingPower != null || snap.cash != null)
        ? { equity: num(snap.equity), buyingPower: num(snap.buyingPower), cash: num(snap.cash), currency: snap.currency ?? 'USD', at: snap.at ?? null }
        : null,
    } : null,
  }
}

// Explicit select: encrypted columns are never read for listing.
const SAFE_SELECT = {
  id: true, provider: true, authMode: true, environment: true, externalAccountId: true, status: true, scopes: true, accessExpiresAt: true,
  refreshExpiresAt: true, lastVerifiedAt: true, disconnectedAt: true, revokedAt: true, createdAt: true,
  syncStatus: true, lastSyncedAt: true, lastError: true, accountSnapshot: true,
}

export async function listConnections(db, userId, { now = new Date(), env = process.env } = {}) {
  const rows = await db.brokerConnection.findMany({ where: { userId }, select: SAFE_SELECT, orderBy: { createdAt: 'desc' } })
  return {
    connections: rows.map((r) => connectionView(r, now)),
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, kind: p.kind, enabled: providerEnabled(id, env, userId) })),
    // Read-only fill sync with pasted API keys: paper always; live only for allowlisted users (off by default).
    keySync: { alpaca: { enabled: true, environments: keyEnvironmentsFor(userId, env) } },
    health: await loadHealthSummary(db, userId, { now, env }),
  }
}

export async function startConnection(provider, { userId = null, env = process.env, now = new Date(), returnTo = '/settings/connections' } = {}) {
  if (!PROVIDERS[provider]) throw new ConnectionError('Unknown provider.', 'UNKNOWN_PROVIDER', 404)
  if (provider === 'schwab' && isSchwabEnabledForUser(userId, env) && userId) {
    const { authorizeUrl } = buildSchwabAuthorizeUrl({ userId, env, now, returnTo })
    return { provider: 'schwab', enabled: true, authorizeUrl }
  }
  return { provider, enabled: providerEnabled(provider, env, userId), authorizeUrl: null }
}

async function ownConnection(db, userId, id) {
  const row = await db.brokerConnection.findFirst({ where: { id: String(id), userId }, select: SAFE_SELECT })
  if (!row) throw new ConnectionError('Connection not found.', 'NOT_FOUND', 404)
  return row
}

/** "Refresh now". Active sync connections sync at once (at most every 5 s); unconfigured OAuth sync stays disabled. */
export const REFRESH_MIN_MS = 5_000
export async function syncConnection(db, userId, id, { now = new Date(), log = null, env = process.env, sync = syncBrokerConnection } = {}) {
  const row = await ownConnection(db, userId, id)
  if (row.provider === 'schwab' && row.authMode === 'oauth2' && row.status === 'active' && row.syncStatus === PENDING_ACCOUNT_SYNC_STATUS) {
    throw new ConnectionError('Pick a Schwab account before syncing.', 'ACCOUNT_REQUIRED', 409)
  }
  const eligible = syncEligibility(row, { env, now, userId })
  if (eligible.reason === 'reconnect_required') throw new ConnectionError('Reconnect Schwab to resume syncing.', 'RECONNECT_REQUIRED', 409)
  if (eligible.ok) {
    if (row.lastSyncedAt && now.getTime() - new Date(row.lastSyncedAt).getTime() < REFRESH_MIN_MS) {
      return { ok: true, throttled: true, connection: connectionView(row, now) }
    }
    const result = await sync(db, row.id, { now, env, ...(log ? { log } : {}) })
    const after = await db.brokerConnection.findFirst({ where: { id: row.id, userId }, select: SAFE_SELECT })
    return { ok: result.ok, imported: result.imported ?? 0, error: result.error ?? null, skipped: result.skipped ?? null, connection: connectionView(after, now) }
  }
  if (row.status !== 'active') throw new ConnectionError('Reconnect first.', 'NOT_CONNECTED', 409)
  if (PROVIDERS[row.provider]?.kind !== 'sync') throw new ConnectionError('This connection streams quotes; it has no fill sync.', 'NOT_SYNC_PROVIDER', 400)
  throw new ConnectionError('Fill sync is not active in this environment yet.', 'SYNC_NOT_ENABLED', 409)
}

/** DELETE /api/connections/:id. Idempotent: a second call re-wipes and reports the same final state. */
export async function disconnectConnection(db, userId, id, { log = null, ipAddress = null, now = new Date() } = {}) {
  const row = await ownConnection(db, userId, id)
  // Provider token revocation would go here (PROVIDERS[...].revokeUrl); none is configured, and it runs
  // before the wipe because it needs the token.
  const halted = row.status === 'active'
    ? await disconnectUserBrokerConnections(userId, { brokerConnectionId: row.id, includeLegacyAccount: false, prismaClient: db })
    : null
  // Belt and braces (and for rows already disconnected before tokens existed): nothing secret survives.
  await db.brokerConnection.updateMany({
    where: { id: row.id, userId },
    data: {
      encryptedApiKey: '', encryptedApiSecret: '', encryptedAccessToken: null, encryptedRefreshToken: null,
      status: 'disconnected', ...(row.revokedAt ? {} : { revokedAt: now }), ...(row.disconnectedAt ? {} : { disconnectedAt: now }),
    },
  })
  // The sync's view of the broker goes with the keys: no stale positions or stop banners after a disconnect.
  if (db.brokerPosition?.deleteMany) await db.brokerPosition.deleteMany({ where: { brokerConnectionId: row.id } })
  if (LIVE_BROKER_ENVIRONMENTS.includes(row.environment) && db?.riskDayState?.upsert && db?.tradeFill?.findMany) {
    try { await rebuildDay(db, userId, simulationSessionDateAt(now)) } catch { /* best-effort recalibration */ }
  }
  const stream = await closeUserStream(userId, row.id)
  await logAdminAction({
    adminId: userId, action: 'user_disconnect_connection', targetType: 'broker_connection', targetId: row.id,
    payload: { provider: row.provider, authMode: row.authMode ?? 'api_key', portfoliosHalted: halted?.portfoliosHalted ?? 0, botsPaused: halted?.botsPaused ?? 0 },
    ipAddress, prismaClient: db,
  })
  log?.info?.({ userId, connectionId: row.id, provider: row.provider }, 'connection_disconnected') // ids only
  const after = await db.brokerConnection.findFirst({ where: { id: row.id, userId }, select: SAFE_SELECT })
  return { ok: true, connection: connectionView(after, now), stream }
}
