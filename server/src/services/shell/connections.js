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

// The OAuth flows themselves (authorize URL, callback, token exchange) arrive with each partner approval.
// Until then a provider is never "enabled", even if a client id is present.
export const providerEnabled = () => false

/** Hook for the BYO-quotes slice: close this user's live stream for the connection. No per-user streams exist yet. */
export async function closeUserStream(_userId, _connectionId) {
  return { closed: false, reason: 'no_per_user_streams' }
}

const iso = (d) => (d ? new Date(d).toISOString() : null)

export function connectionView(row, now = new Date()) {
  const refresh = row.refreshExpiresAt ? new Date(row.refreshExpiresAt) : null
  return {
    id: row.id,
    provider: row.provider,
    kind: PROVIDERS[row.provider]?.kind ?? null,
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
  }
}

// Explicit select: encrypted columns are never read for listing.
const SAFE_SELECT = {
  id: true, provider: true, authMode: true, environment: true, status: true, scopes: true, accessExpiresAt: true,
  refreshExpiresAt: true, lastVerifiedAt: true, disconnectedAt: true, revokedAt: true, createdAt: true,
}

export async function listConnections(db, userId, { now = new Date(), env = process.env } = {}) {
  const rows = await db.brokerConnection.findMany({ where: { userId }, select: SAFE_SELECT, orderBy: { createdAt: 'desc' } })
  return {
    connections: rows.map((r) => connectionView(r, now)),
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, kind: p.kind, enabled: providerEnabled(id, env) })),
  }
}

export async function startConnection(provider, { env = process.env } = {}) {
  if (!PROVIDERS[provider]) throw new ConnectionError('Unknown provider.', 'UNKNOWN_PROVIDER', 404)
  return { provider, enabled: providerEnabled(provider, env), authorizeUrl: null }
}

async function ownConnection(db, userId, id) {
  const row = await db.brokerConnection.findFirst({ where: { id: String(id), userId }, select: SAFE_SELECT })
  if (!row) throw new ConnectionError('Connection not found.', 'NOT_FOUND', 404)
  return row
}

export async function syncConnection(db, userId, id) {
  const row = await ownConnection(db, userId, id)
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
