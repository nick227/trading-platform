// One provider registry decides which broker connections sync, and how their read adapter is built. The API
// (refresh, Settings "Refresh now"), the sync step itself and the worker loop all ask it, so the Schwab allowlist
// and the reconnect-required skips hold everywhere, test injection included.
import { describe, it, expect, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { memoryPrisma } from './support/memoryPrisma.js'
import { encrypt } from '../../src/utils/encryption.js'
import { SYNC_CONNECTION_WHERE, isSyncConnection, syncEligibility, adapterForConnection } from '../../src/v2/brokers/registry.js'
import { PENDING_ACCOUNT_SYNC_STATUS, LEGACY_SYNC_STATUS } from '../../src/v2/brokers/adapter.js'
import { syncBrokerConnection, refreshUserConnections, syncableConnections } from '../../src/v2/brokers/sync.js'
import { syncConnection } from '../../src/services/shell/connections.js'
import { createBrokerSyncLoop } from '../../../worker/src/v2/brokerSyncLoop.js'
import { DeskError, errorResponse } from '../../src/v2/deskError.js'
import { SymbolError } from '../../src/v2/symbols.js'
import { AlertChannelError } from '../../src/v2/alertChannels.js'
import { RitualError } from '../../src/v2/rituals.js'
import { SettingsError } from '../../src/v2/settings.js'
import { EventError } from '../../src/v2/events.js'
import { ExecutionRefusal } from '../../src/v2/execution/shadow.js'

const U = 'usr_1'
const NOW = new Date('2026-12-21T15:30:00Z') // Monday, market open
const quiet = { info() {}, warn() {}, error() {} }
const SCHWAB = {
  SCHWAB_OAUTH_CLIENT_ID: 'id', SCHWAB_OAUTH_CLIENT_SECRET: 'secret', SCHWAB_OAUTH_REDIRECT_URI: 'https://example.test/cb',
}
const ALLOWED = { ...SCHWAB, V2_SCHWAB_ALLOWED_USER_IDS: U }
const NOT_ALLOWED = { ...SCHWAB, V2_SCHWAB_ALLOWED_USER_IDS: 'someone_else' }
const later = new Date(NOW.getTime() + 48 * 3600_000)

const alpaca = (over = {}) => ({ id: 'bcn_a', userId: U, provider: 'alpaca', authMode: 'api_key', environment: 'alpaca_paper', status: 'active', syncStatus: 'ok', ...over })
const schwab = (over = {}) => ({ id: 'bcn_s', userId: U, provider: 'schwab', authMode: 'oauth2', environment: 'schwab_live', status: 'active', syncStatus: 'ok', refreshExpiresAt: later, lastError: null, ...over })

const emptyAdapter = () => ({
  getAccount: async () => ({ equity: 1, buyingPower: 1, cash: 1, currency: 'USD', status: 'ACTIVE' }),
  listFills: async () => [], listPositions: async () => [], listOpenOrders: async () => [],
})

async function dbWith(rows) {
  const db = memoryPrisma()
  for (const r of rows) await db.brokerConnection.create({ data: r })
  return db
}

describe('provider registry: which connections sync', () => {
  const rows = [
    alpaca(), alpaca({ id: 'a_legacy', syncStatus: LEGACY_SYNC_STATUS }), alpaca({ id: 'a_off', status: 'disconnected' }),
    alpaca({ id: 'a_oauth', authMode: 'oauth2' }), schwab(), schwab({ id: 's_pending', syncStatus: PENDING_ACCOUNT_SYNC_STATUS }),
    schwab({ id: 's_keys', authMode: 'api_key' }), { ...alpaca({ id: 'tradier' }), provider: 'tradier' },
  ]

  it('the database filter and the row check select the same connections', async () => {
    const db = await dbWith(rows)
    const viaWhere = (await db.brokerConnection.findMany({ where: SYNC_CONNECTION_WHERE })).map((r) => r.id).sort()
    const viaCheck = rows.filter(isSyncConnection).map((r) => r.id).sort()
    expect(viaWhere).toEqual(['bcn_a', 'bcn_s'])
    expect(viaCheck).toEqual(viaWhere)
  })

  it('eligibility: structure, the per-user Schwab allowlist, and reconnect-required', () => {
    expect(syncEligibility(alpaca(), { env: {}, now: NOW })).toEqual({ ok: true, reason: null })
    expect(syncEligibility(alpaca({ syncStatus: 'legacy' }), { env: {}, now: NOW })).toMatchObject({ ok: false, reason: 'not_syncable' })
    expect(syncEligibility(schwab(), { env: ALLOWED, now: NOW })).toEqual({ ok: true, reason: null })
    expect(syncEligibility(schwab(), { env: NOT_ALLOWED, now: NOW })).toMatchObject({ ok: false, reason: 'not_enabled' })
    expect(syncEligibility(schwab(), { env: {}, now: NOW })).toMatchObject({ ok: false, reason: 'not_enabled' }) // not configured
    expect(syncEligibility(schwab({ lastError: 'schwab_refresh_failed' }), { env: ALLOWED, now: NOW })).toMatchObject({ ok: false, reason: 'reconnect_required' })
    expect(syncEligibility(schwab({ refreshExpiresAt: new Date(NOW.getTime() - 1) }), { env: ALLOWED, now: NOW })).toMatchObject({ ok: false, reason: 'reconnect_required' })
    // A row selected without userId (Settings) passes the owner explicitly.
    const { userId: _drop, ...noUser } = schwab()
    expect(syncEligibility(noUser, { env: ALLOWED, now: NOW, userId: U })).toMatchObject({ ok: true })
  })

  it('builds the provider’s read adapter, and refuses a connection that does not sync', async () => {
    const keyed = alpaca({ encryptedApiKey: encrypt('PK'), encryptedApiSecret: encrypt('SK') })
    expect((await adapterForConnection(memoryPrisma(), keyed, { env: {} })).provider).toBe('alpaca')
    await expect(adapterForConnection(memoryPrisma(), alpaca({ syncStatus: 'legacy' }), { env: {} })).rejects.toMatchObject({ code: 'not_a_sync_connection' })
    await expect(adapterForConnection(memoryPrisma(), alpaca({ environment: 'alpaca_live', encryptedApiKey: encrypt('PK'), encryptedApiSecret: encrypt('SK') }), { env: {} }))
      .rejects.toMatchObject({ code: 'live_read_not_allowed' })
    const fresh = schwab({ encryptedAccessToken: encrypt('tok'), accessExpiresAt: later, externalAccountId: 'HASH' })
    expect((await adapterForConnection(memoryPrisma(), fresh, { env: ALLOWED, now: NOW })).provider).toBe('schwab')
  })
})

describe('the sync step enforces eligibility itself', () => {
  it('a non-allowlisted Schwab connection is never synced, even with an injected adapter', async () => {
    const db = await dbWith([schwab()])
    const makeAdapter = vi.fn(emptyAdapter)
    expect(await syncBrokerConnection(db, 'bcn_s', { now: NOW, log: quiet, env: NOT_ALLOWED, makeAdapter })).toMatchObject({ ok: false, skipped: 'not_enabled' })
    expect(makeAdapter).not.toHaveBeenCalled()
    expect(db.brokerConnection.rows[0]).toMatchObject({ syncStatus: 'ok', syncLeaseUntil: null })
    expect(await syncBrokerConnection(db, 'bcn_s', { now: NOW, log: quiet, env: ALLOWED, makeAdapter })).toMatchObject({ ok: true })
  })

  it('a Schwab connection that needs reconnecting is skipped without touching the broker', async () => {
    const db = await dbWith([schwab({ lastError: 'schwab_refresh_expired', syncStatus: 'error' })])
    const makeAdapter = vi.fn(emptyAdapter)
    expect(await syncBrokerConnection(db, 'bcn_s', { now: NOW, log: quiet, env: ALLOWED, makeAdapter })).toMatchObject({ ok: false, skipped: 'reconnect_required' })
    expect(makeAdapter).not.toHaveBeenCalled()
  })
})

describe('manual refresh', () => {
  const fleet = () => [
    alpaca(), schwab(), schwab({ id: 's_term', lastError: 'schwab_refresh_failed' }), schwab({ id: 's_exp', refreshExpiresAt: new Date(NOW.getTime() - 1) }),
  ]

  it('syncs eligible connections and skips terminal-token and expired-refresh Schwab rows', async () => {
    const db = await dbWith(fleet())
    const out = await refreshUserConnections(db, U, { now: NOW, log: quiet, env: ALLOWED, makeAdapter: emptyAdapter })
    expect(out.map((r) => r.id).sort()).toEqual(['bcn_a', 'bcn_s'])
  })

  it('an injected adapter cannot bypass the Schwab allowlist', async () => {
    const db = await dbWith(fleet())
    const out = await refreshUserConnections(db, U, { now: NOW, log: quiet, env: NOT_ALLOWED, makeAdapter: emptyAdapter })
    expect(out.map((r) => r.id)).toEqual(['bcn_a'])
  })

  it('syncableConnections (the refresh throttle’s rows) includes Schwab', async () => {
    const db = await dbWith([schwab({ lastSyncedAt: NOW })])
    expect(await syncableConnections(db, U, { env: ALLOWED, now: NOW })).toMatchObject([{ id: 'bcn_s', lastSyncedAt: NOW }])
  })

  it('Settings “Refresh now” asks a Schwab connection that needs reconnecting to reconnect', async () => {
    const db = await dbWith([schwab({ lastError: 'schwab_refresh_failed' })])
    await expect(syncConnection(db, U, 'bcn_s', { now: NOW, env: ALLOWED, sync: vi.fn() })).rejects.toMatchObject({ code: 'RECONNECT_REQUIRED', statusCode: 409 })
  })
})

describe('worker loop uses the same registry', () => {
  it('never syncs a Schwab connection outside the allowlist, even with an injected sync', async () => {
    const db = await dbWith([alpaca(), schwab()])
    const sync = vi.fn(async () => ({ ok: true, imported: 0 }))
    await createBrokerSyncLoop({ prisma: db, log: quiet, now: () => NOW, env: NOT_ALLOWED, sync })._tick()
    expect(sync.mock.calls.map((c) => c[1])).toEqual(['bcn_a'])
    sync.mockClear()
    await createBrokerSyncLoop({ prisma: db, log: quiet, now: () => NOW, env: ALLOWED, sync })._tick()
    expect(sync.mock.calls.map((c) => c[1]).sort()).toEqual(['bcn_a', 'bcn_s'])
  })
})

describe('single definitions', () => {
  const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith('.js') ? [join(dir, f)] : []))
  const src = [...files(new URL('../../src', import.meta.url).pathname), ...files(new URL('../../../worker/src', import.meta.url).pathname)]
  const count = (re) => src.filter((f) => re.test(readFileSync(f, 'utf8'))).map((f) => f.split('/src/').pop())

  it('PENDING_ACCOUNT_SYNC_STATUS is defined once', () => {
    expect(count(/export const PENDING_ACCOUNT_SYNC_STATUS\s*=/)).toEqual(['v2/brokers/adapter.js'])
  })

  it('no other module spells out the syncable-provider filter', () => {
    expect(count(/provider: 'schwab', authMode: 'oauth2' \}/)).toEqual([])
  })
})

describe('DeskError: one error shape for the v2 routes', () => {
  it('every desk error maps to the response the routes already sent', () => {
    expect(errorResponse(new SymbolError('No such stock', 'UNKNOWN_SYMBOL', 404))).toEqual({ statusCode: 404, body: { error: { code: 'UNKNOWN_SYMBOL', message: 'No such stock' } } })
    expect(errorResponse(new AlertChannelError('Bad hook'))).toEqual({ statusCode: 400, body: { error: { code: 'BAD_REQUEST', message: 'Bad hook' } } })
    expect(errorResponse(new RitualError('Pick one', 'BAD_READINESS'))).toEqual({ statusCode: 400, body: { error: { code: 'BAD_READINESS', message: 'Pick one' } } })
    expect(errorResponse(new SettingsError('Too low', 'LIMIT_BELOW_RISK', 400, 'dailyLossLimitCents')))
      .toEqual({ statusCode: 400, body: { error: { code: 'LIMIT_BELOW_RISK', message: 'Too low', field: 'dailyLossLimitCents' } } })
    expect(JSON.parse(JSON.stringify(errorResponse(new SettingsError('x', 'X')).body))).toEqual({ error: { code: 'X', message: 'x' } })
    expect(errorResponse(new EventError('Bad levels', 'BAD_LEVELS', 400, ['NOT_LONG'])))
      .toEqual({ statusCode: 400, body: { error: { code: 'BAD_LEVELS', message: 'Bad levels', reasons: ['NOT_LONG'] } } })
    expect(errorResponse(new ExecutionRefusal('DAY_LOCKED', { lockReason: 'daily_loss' })))
      .toEqual({ statusCode: 409, body: { error: { code: 'DAY_LOCKED', message: 'DAY_LOCKED', detail: { lockReason: 'daily_loss' } } } })
    expect(errorResponse(Object.assign(new Error('session must be YYYY-MM-DD'), { statusCode: 400 })))
      .toEqual({ statusCode: 400, body: { error: { code: 'BAD_REQUEST', message: 'session must be YYYY-MM-DD' } } })
    expect(errorResponse(new Error('boom'))).toBeNull()
  })

  it('desk errors keep their own fields for callers that read them', () => {
    const refusal = new ExecutionRefusal('BUDGET_RESERVATION_EXCEEDED', { openCents: 1 })
    expect(refusal).toBeInstanceOf(DeskError)
    expect(refusal).toMatchObject({ reason: 'BUDGET_RESERVATION_EXCEEDED', detail: { openCents: 1 }, code: 'BUDGET_RESERVATION_EXCEEDED' })
    expect(new EventError('m', 'C', 409, ['r'])).toMatchObject({ reasons: ['r'], statusCode: 409 })
    expect(new SettingsError('m', 'C', 400, 'f').field).toBe('f')
  })
})
