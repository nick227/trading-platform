import { describe, it, expect, beforeEach, vi } from 'vitest'
import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import jwt from '@fastify/jwt'
import { Writable } from 'node:stream'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { sessionToken } from '../support/authFixture.js'
import { encrypt, decrypt } from '../../src/utils/encryption.js'
import {
  SCHWAB_AUTHORIZE_URL,
  SCHWAB_REFRESH_TTL_MS,
  SCHWAB_TOKEN_URL,
  SCHWAB_ACCOUNT_NUMBERS_URL,
  SCHWAB_ACCOUNTS_URL,
  buildSchwabAuthorizeUrl,
  completeSchwabOAuth,
  createSchwabState,
  ensureFreshSchwabAccessToken,
  isSchwabConfigured,
  isSchwabEnabledForUser,
  sanitizeReturnTo,
  schwabAllowedForUser,
  verifySchwabState,
} from '../../src/v2/brokers/schwabOAuth.js'
import { refreshUserConnections, syncBrokerConnection } from '../../src/v2/brokers/sync.js'
import { loadBroker, loadDay } from '../../src/v2/dayView.js'
import { startConnection, syncConnection } from '../../src/services/shell/connections.js'
import { createBrokerSyncLoop } from '../../../worker/src/v2/brokerSyncLoop.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/clients/engine.js', () => ({ engineClient: {}, warmCache: async () => {} }))

const { default: registerRoutes } = await import('../../src/loaders/routes.js')

const ENV = {
  SCHWAB_OAUTH_CLIENT_ID: 'schwab-client-id-123',
  SCHWAB_OAUTH_CLIENT_SECRET: 'schwab-client-secret-xyz',
  SCHWAB_OAUTH_REDIRECT_URI: 'https://cadencedesk.app/api/connections/oauth/schwab/callback',
  ENCRYPTION_KEY_CURRENT: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
}

const jsonRes = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
})

describe('schwabOAuth', () => {
  let db
  const now = new Date('2026-12-22T15:00:00.000Z')

  beforeEach(async () => {
    db = createMemoryPrisma()
    h.db = db
    await db.user.create({
      data: {
        id: 'usr_s1',
        email: 's1@example.test',
        fullName: 'Schwab User',
        role: 'user',
        status: 'active',
        passwordHash: 'x',
        emailVerifiedAt: now,
        marketDataAttestation: 'none',
        subscription: { status: 'ACTIVE', plan: 'BETA', endsAt: new Date('2027-03-22T00:00:00Z') },
      },
    })
  })

  it('isSchwabConfigured requires all three env vars and a valid URL', () => {
    expect(isSchwabConfigured({})).toBe(false)
    expect(isSchwabConfigured({ SCHWAB_OAUTH_CLIENT_ID: 'a', SCHWAB_OAUTH_CLIENT_SECRET: 'b' })).toBe(false)
    expect(isSchwabConfigured({ ...ENV, SCHWAB_OAUTH_REDIRECT_URI: 'not-a-url' })).toBe(false)
    expect(isSchwabConfigured(ENV)).toBe(true)
  })

  it('signs and verifies CSRF state with expiry and user binding', () => {
    const state = createSchwabState({ userId: 'usr_s1', now, env: ENV })
    expect(verifySchwabState(state, { expectedUserId: 'usr_s1', now, env: ENV })).toEqual({ ok: true, userId: 'usr_s1', returnTo: '/settings/connections' })
    expect(verifySchwabState(state, { expectedUserId: 'usr_other', now, env: ENV })).toEqual({ ok: false, reason: 'invalid_state' })
    expect(verifySchwabState(`${state}x`, { expectedUserId: 'usr_s1', now, env: ENV })).toEqual({ ok: false, reason: 'invalid_state' })
    expect(verifySchwabState(state, { expectedUserId: 'usr_s1', now: new Date(now.getTime() + 11 * 60_000), env: ENV })).toEqual({ ok: false, reason: 'expired_state' })
    expect(sanitizeReturnTo('/schedule')).toBe('/schedule')
    expect(sanitizeReturnTo('https://evil.test')).toBe('/settings/connections')
    const schedState = createSchwabState({ userId: 'usr_s1', now, env: ENV, returnTo: '/schedule' })
    expect(verifySchwabState(schedState, { expectedUserId: 'usr_s1', now, env: ENV }).returnTo).toBe('/schedule')
  })

  it('enforces V2_SCHWAB_ALLOWED_USER_IDS allowlist when set', async () => {
    const allowEnv = { ...ENV, V2_SCHWAB_ALLOWED_USER_IDS: 'usr_dogfood,usr_owner' }
    expect(schwabAllowedForUser('usr_s1', ENV)).toBe(true)
    expect(schwabAllowedForUser('usr_s1', allowEnv)).toBe(false)
    expect(schwabAllowedForUser('usr_dogfood', allowEnv)).toBe(true)
    expect(isSchwabEnabledForUser('usr_s1', allowEnv)).toBe(false)
    expect(isSchwabEnabledForUser('usr_dogfood', allowEnv)).toBe(true)

    const blockedStart = await startConnection('schwab', { userId: 'usr_s1', env: allowEnv, now })
    expect(blockedStart).toEqual({ provider: 'schwab', enabled: false, authorizeUrl: null })

    const state = createSchwabState({ userId: 'usr_s1', now, env: allowEnv })
    await expect(completeSchwabOAuth(db, { userId: 'usr_s1', code: 'c1', state, env: allowEnv, fetchImpl: vi.fn(), now }))
      .rejects.toMatchObject({ code: 'SCHWAB_NOT_ALLOWED', statusCode: 403 })

    expect((await loadBroker(db, { userId: 'usr_s1', now, env: allowEnv })).schwab.configured).toBe(false)
    expect((await loadBroker(db, { userId: 'usr_dogfood', now, env: allowEnv })).schwab.configured).toBe(true)
  })

  it('builds Schwab authorize URL when configured and fails closed when unset', () => {
    expect(() => buildSchwabAuthorizeUrl({ userId: 'usr_s1', env: {}, now })).toThrow(/not configured/i)
    const { authorizeUrl, state } = buildSchwabAuthorizeUrl({ userId: 'usr_s1', env: ENV, now })
    const u = new URL(authorizeUrl)
    expect(`${u.origin}${u.pathname}`).toBe(SCHWAB_AUTHORIZE_URL)
    expect(u.searchParams.get('client_id')).toBe(ENV.SCHWAB_OAUTH_CLIENT_ID)
    expect(u.searchParams.get('redirect_uri')).toBe(ENV.SCHWAB_OAUTH_REDIRECT_URI)
    expect(u.searchParams.get('response_type')).toBe('code')
    expect(u.searchParams.get('state')).toBe(state)
    expect(verifySchwabState(state, { expectedUserId: 'usr_s1', now, env: ENV }).ok).toBe(true)
  })

  it('completes OAuth code exchange, encrypts tokens, stores 7-day ceiling, and rotates on reconnect', async () => {
    const calls = []
    const fetchImpl = vi.fn(async (url, init = {}) => {
      calls.push({ url, init })
      if (url === SCHWAB_TOKEN_URL) {
        return jsonRes({
          access_token: 'ACCESS_SECRET_TOKEN',
          refresh_token: 'REFRESH_SECRET_TOKEN',
          expires_in: 1800,
          scope: 'api',
        })
      }
      if (url === SCHWAB_ACCOUNT_NUMBERS_URL) {
        return jsonRes([{ accountNumber: '12345678', hashValue: 'HASH_ABC_123' }])
      }
      if (url.startsWith('https://api.schwabapi.com/trader/v1/accounts/HASH_ABC_123')) {
        return jsonRes({
          securitiesAccount: {
            accountNumber: '12345678',
            currentBalances: { liquidationValue: 50250, buyingPower: 100500, cashBalance: 25000 },
          },
        })
      }
      throw new Error(`unexpected URL: ${url}`)
    })

    const state = createSchwabState({ userId: 'usr_s1', now, env: ENV })
    const first = await completeSchwabOAuth(db, { userId: 'usr_s1', code: 'AUTH_CODE_1', state, env: ENV, fetchImpl, now })
    expect(first.rotated).toBe(false)

    const tokenCall = calls.find((c) => c.url === SCHWAB_TOKEN_URL)
    expect(tokenCall.init.method).toBe('POST')
    expect(tokenCall.init.headers.authorization).toBe(`Basic ${Buffer.from(`${ENV.SCHWAB_OAUTH_CLIENT_ID}:${ENV.SCHWAB_OAUTH_CLIENT_SECRET}`).toString('base64')}`)
    expect(tokenCall.init.body).toContain('grant_type=authorization_code')
    expect(tokenCall.init.body).toContain('code=AUTH_CODE_1')

    const row = await db.brokerConnection.findUnique({ where: { id: first.id } })
    expect(row).toMatchObject({
      userId: 'usr_s1',
      provider: 'schwab',
      environment: 'schwab_live',
      authMode: 'oauth2',
      externalAccountId: 'HASH_ABC_123',
      encryptedApiKey: '',
      encryptedApiSecret: '',
      status: 'active',
      scopes: 'api',
      syncStatus: 'idle',
      lastError: null,
    })
    expect(row.encryptedAccessToken).not.toContain('ACCESS_SECRET_TOKEN')
    expect(row.encryptedRefreshToken).not.toContain('REFRESH_SECRET_TOKEN')
    expect(decrypt(row.encryptedAccessToken)).toBe('ACCESS_SECRET_TOKEN')
    expect(decrypt(row.encryptedRefreshToken)).toBe('REFRESH_SECRET_TOKEN')
    expect(new Date(row.refreshExpiresAt).getTime()).toBe(now.getTime() + SCHWAB_REFRESH_TTL_MS)
    expect(row.accountSnapshot.equity).toBe(50250)

    const second = await completeSchwabOAuth(db, { userId: 'usr_s1', code: 'AUTH_CODE_2', state, env: ENV, fetchImpl, now })
    expect(second).toEqual({ id: first.id, rotated: true, needsAccountSelection: false, returnTo: '/settings/connections' })
    expect((await db.brokerConnection.findMany({ where: { userId: 'usr_s1', provider: 'schwab' } })).length).toBe(1)
  })

  it('uses cached access token, refreshes near expiry without extending 7-day ceiling, and fails closed', async () => {
    const refreshExpiresAt = new Date(now.getTime() + 4 * 24 * 3600_000)
    const conn = await db.brokerConnection.create({
      data: {
        id: 'bcn_s1',
        userId: 'usr_s1',
        provider: 'schwab',
        environment: 'schwab_live',
        authMode: 'oauth2',
        externalAccountId: 'HASH_1',
        encryptedApiKey: '',
        encryptedApiSecret: '',
        encryptedAccessToken: encrypt('OLD_ACCESS'),
        encryptedRefreshToken: encrypt('OLD_REFRESH'),
        accessExpiresAt: new Date(now.getTime() + 20 * 60_000),
        refreshExpiresAt,
        status: 'active',
        syncStatus: 'idle',
      },
    })

    const fetchImpl = vi.fn(async () => jsonRes({
      access_token: 'NEW_ACCESS',
      refresh_token: 'NEW_REFRESH',
      expires_in: 1800,
    }))

    // Fresh access token -> no network call
    expect(await ensureFreshSchwabAccessToken(db, conn, { env: ENV, fetchImpl, now })).toBe('OLD_ACCESS')
    expect(fetchImpl).not.toHaveBeenCalled()

    // Within 5 min of expiry -> refreshes and keeps original refreshExpiresAt
    const nearExpiry = await db.brokerConnection.update({
      where: { id: conn.id },
      data: { accessExpiresAt: new Date(now.getTime() + 2 * 60_000) },
    })
    expect(await ensureFreshSchwabAccessToken(db, nearExpiry, { env: ENV, fetchImpl, now })).toBe('NEW_ACCESS')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const after = await db.brokerConnection.findUnique({ where: { id: conn.id } })
    expect(decrypt(after.encryptedAccessToken)).toBe('NEW_ACCESS')
    expect(decrypt(after.encryptedRefreshToken)).toBe('NEW_REFRESH')
    expect(new Date(after.refreshExpiresAt).getTime()).toBe(refreshExpiresAt.getTime())

    // Expired refresh token -> fail closed, zero fetch calls
    fetchImpl.mockClear()
    const expired = { ...after, refreshExpiresAt: new Date(now.getTime() - 1000) }
    await expect(ensureFreshSchwabAccessToken(db, expired, { env: ENV, fetchImpl, now })).rejects.toMatchObject({ code: 'schwab_refresh_expired', credential: true })
    expect(fetchImpl).not.toHaveBeenCalled()

    // Terminal lastError -> fail closed, never retry loop
    const failed = { ...after, lastError: 'schwab_refresh_failed' }
    await expect(ensureFreshSchwabAccessToken(db, failed, { env: ENV, fetchImpl, now })).rejects.toMatchObject({ code: 'schwab_refresh_failed', credential: true })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('syncs fills and positions end-to-end via Schwab OAuth2 and surfaces status in loadBroker', async () => {
    const conn = await db.brokerConnection.create({
      data: {
        id: 'bcn_sync',
        userId: 'usr_s1',
        provider: 'schwab',
        environment: 'schwab_live',
        authMode: 'oauth2',
        externalAccountId: 'HASH_SYNC',
        encryptedApiKey: '',
        encryptedApiSecret: '',
        encryptedAccessToken: encrypt('EXPIRING_ACCESS'),
        encryptedRefreshToken: encrypt('VALID_REFRESH'),
        accessExpiresAt: new Date(now.getTime() + 60_000),
        refreshExpiresAt: new Date(now.getTime() + 36 * 3600_000),
        status: 'active',
        syncStatus: 'idle',
      },
    })

    const fetchImpl = vi.fn(async (url) => {
      if (url === SCHWAB_TOKEN_URL) {
        return jsonRes({ access_token: 'FRESH_TOKEN', expires_in: 1800 })
      }
      if (url.includes('/orders?status=FILLED')) {
        return jsonRes([
          {
            orderId: 9001,
            orderLegCollection: [{ legId: 1, instruction: 'BUY', instrument: { symbol: 'NVDA' } }],
            orderActivityCollection: [{
              activityType: 'EXECUTION',
              executionLegs: [{ legId: 1, quantity: 10, price: 140.5, time: '2026-12-22T14:55:00.000Z' }],
            }],
          },
        ])
      }
      if (url.includes('/orders?status=WORKING')) return jsonRes([])
      if (url.includes('fields=positions')) {
        return jsonRes({
          securitiesAccount: {
            positions: [{ instrument: { symbol: 'NVDA', assetType: 'EQUITY' }, longQuantity: 10, shortQuantity: 0, averagePrice: 140.5 }],
          },
        })
      }
      return jsonRes({
        securitiesAccount: {
          accountNumber: '888888',
          currentBalances: { liquidationValue: 41000, buyingPower: 82000, cashBalance: 20000 },
        },
      })
    })

    const res = await syncBrokerConnection(db, conn.id, { now, env: ENV, fetchImpl, log: { info: () => {}, error: () => {} } })
    expect(res.ok).toBe(true)
    expect(res.imported).toBe(1)
    expect(res.positions).toBe(1)

    const broker = await loadBroker(db, { userId: 'usr_s1', now, env: ENV })
    expect(broker.connected).toBe(true)
    expect(broker.provider).toBe('schwab')
    expect(broker.paperExecutionEnabled).toBe(false)
    expect(broker.paperOrders).toEqual([])
    expect(broker.positions).toHaveLength(1)
    expect(broker.positions[0].symbol).toBe('NVDA')
    expect(broker.schwab).toMatchObject({
      connected: true,
      configured: true,
      syncStatus: 'ok',
      reconnectWarning: true,
      account: { equity: 41000, buyingPower: 82000 },
    })

    // refreshUserConnections picks up configured Schwab rows
    const refreshed = await refreshUserConnections(db, 'usr_s1', { now, env: ENV, fetchImpl, log: { info: () => {}, error: () => {} } })
    expect(refreshed.map((r) => r.id)).toContain(conn.id)

    // startConnection + syncConnection respect env configuration
    const started = await startConnection('schwab', { userId: 'usr_s1', env: ENV, now })
    expect(started.enabled).toBe(true)
    expect(started.authorizeUrl).toContain(SCHWAB_AUTHORIZE_URL)
    const synced = await syncConnection(db, 'usr_s1', conn.id, { now: new Date(now.getTime() + 10_000), env: ENV, sync: async () => ({ ok: true, imported: 0 }) })
    expect(synced.ok).toBe(true)
  })

  it('route POST /api/v2/broker/refresh throttles a Schwab-only user to one sync per 5 s', async () => {
    const prevEnv = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]))
    Object.assign(process.env, ENV)
    const app = Fastify({ logger: false })
    await app.register(cookie)
    await app.register(jwt, { secret: 'test', cookie: { cookieName: 'access_token', signed: false } })
    await registerRoutes(app)
    await app.ready()
    const fetchSpy = vi.fn(async () => jsonRes({}))
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const real = Date.now()
      await db.brokerConnection.create({ data: { id: 'bcn_only', userId: 'usr_s1', provider: 'schwab', authMode: 'oauth2', environment: 'schwab_live', status: 'active',
        syncStatus: 'ok', lastSyncedAt: new Date(real - 2_000), refreshExpiresAt: new Date(real + 48 * 3600_000) } })
      const headers = { authorization: `Bearer ${sessionToken(app, 'usr_s1')}` }
      const res = await app.inject({ method: 'POST', url: '/api/v2/broker/refresh', headers })
      expect(res.statusCode).toBe(200)
      expect(res.json().data).toEqual({ throttled: true, results: [] })
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
      await app.close()
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })

  it('route /oauth/schwab/callback redirects on success/error and never logs secrets', async () => {
    const prevEnv = {
      SCHWAB_OAUTH_CLIENT_ID: process.env.SCHWAB_OAUTH_CLIENT_ID,
      SCHWAB_OAUTH_CLIENT_SECRET: process.env.SCHWAB_OAUTH_CLIENT_SECRET,
      SCHWAB_OAUTH_REDIRECT_URI: process.env.SCHWAB_OAUTH_REDIRECT_URI,
      ENCRYPTION_KEY_CURRENT: process.env.ENCRYPTION_KEY_CURRENT,
    }
    Object.assign(process.env, ENV)
    const logs = []
    const stream = new Writable({ write(chunk, _enc, cb) { logs.push(chunk.toString()); cb() } })
    const app = Fastify({ logger: { level: 'trace', stream } })
    await app.register(cookie)
    await app.register(jwt, { secret: 'test', cookie: { cookieName: 'access_token', signed: false } })
    await registerRoutes(app)
    await app.ready()

    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (url === SCHWAB_TOKEN_URL) return jsonRes({ access_token: 'SUPER_SECRET_ACC', refresh_token: 'SUPER_SECRET_REF', expires_in: 1800 })
      if (url === SCHWAB_ACCOUNT_NUMBERS_URL) return jsonRes([{ accountNumber: '42', hashValue: 'HASH_ROUTE' }])
      return jsonRes({ securitiesAccount: { accountNumber: '42', currentBalances: { liquidationValue: 12000, buyingPower: 24000, cashBalance: 6000 } } })
    }))

    try {
      const headers = { authorization: `Bearer ${sessionToken(app, 'usr_s1')}` }
      const startRes = await app.inject({ method: 'POST', url: '/api/connections/schwab/start', headers, payload: {} })
      expect(startRes.statusCode).toBe(200)
      expect(startRes.json().enabled).toBe(true)
      const state = new URL(startRes.json().authorizeUrl).searchParams.get('state')

      const badRes = await app.inject({ method: 'GET', url: '/api/connections/oauth/schwab/callback?code=c1&state=tampered', headers })
      expect(badRes.statusCode).toBe(302)
      expect(badRes.headers.location).toBe('/settings/connections?schwab=error&reason=invalid_state')

      const okRes = await app.inject({ method: 'GET', url: `/api/connections/oauth/schwab/callback?code=ROUTE_CODE_99&state=${encodeURIComponent(state)}`, headers })
      expect(okRes.statusCode).toBe(302)
      expect(okRes.headers.location).toBe('/settings/connections?schwab=connected')

      const joinedLogs = logs.join('')
      expect(joinedLogs).not.toContain('SUPER_SECRET_ACC')
      expect(joinedLogs).not.toContain('SUPER_SECRET_REF')
      expect(joinedLogs).not.toContain(ENV.SCHWAB_OAUTH_CLIENT_SECRET)
    } finally {
      vi.unstubAllGlobals()
      await app.close()
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })

  it('multi-account Schwab requires account picker, masks numbers, supports switching & remembers selection', async () => {
    const prevEnv = {
      SCHWAB_OAUTH_CLIENT_ID: process.env.SCHWAB_OAUTH_CLIENT_ID,
      SCHWAB_OAUTH_CLIENT_SECRET: process.env.SCHWAB_OAUTH_CLIENT_SECRET,
      SCHWAB_OAUTH_REDIRECT_URI: process.env.SCHWAB_OAUTH_REDIRECT_URI,
      ENCRYPTION_KEY_CURRENT: process.env.ENCRYPTION_KEY_CURRENT,
    }
    Object.assign(process.env, ENV)
    const app = Fastify()
    await app.register(cookie)
    await app.register(jwt, { secret: 'test', cookie: { cookieName: 'access_token', signed: false } })
    await registerRoutes(app)
    await app.ready()

    const fetchMock = vi.fn(async (url) => {
      if (url === SCHWAB_TOKEN_URL) return jsonRes({ access_token: 'MULTI_ACC', refresh_token: 'MULTI_REF', expires_in: 1800 })
      if (url === SCHWAB_ACCOUNT_NUMBERS_URL) {
        return jsonRes([
          { accountNumber: '111122223334', hashValue: 'HASH_MAIN' },
          { accountNumber: '555566667778', hashValue: 'HASH_ROTH' },
        ])
      }
      if (url === SCHWAB_ACCOUNTS_URL) {
        return jsonRes([
          { securitiesAccount: { accountNumber: '111122223334', type: 'MARGIN' } },
          { securitiesAccount: { accountNumber: '555566667778', type: 'ROTH_IRA' } },
        ])
      }
      if (url.includes('HASH_ROTH')) {
        return jsonRes({ securitiesAccount: { accountNumber: '555566667778', currentBalances: { liquidationValue: 18000, buyingPower: 18000, cashBalance: 18000 } } })
      }
      return jsonRes({ securitiesAccount: { accountNumber: '111122223334', currentBalances: { liquidationValue: 64000, buyingPower: 128000, cashBalance: 32000 } } })
    })
    vi.stubGlobal('fetch', fetchMock)

    try {
      const headers = { authorization: `Bearer ${sessionToken(app, 'usr_s1')}` }
      const startRes = await app.inject({ method: 'POST', url: '/api/connections/schwab/start', headers, payload: { returnTo: '/schedule' } })
      const state = new URL(startRes.json().authorizeUrl).searchParams.get('state')

      const cbRes = await app.inject({ method: 'GET', url: `/api/connections/oauth/schwab/callback?code=CODE_MULTI&state=${encodeURIComponent(state)}`, headers })
      expect(cbRes.statusCode).toBe(302)
      expect(cbRes.headers.location).toMatch(/^\/settings\/connections\?schwab=select_account&connectionId=bcn_/)

      const listPending = (await app.inject({ method: 'GET', url: '/api/connections', headers })).json()
      expect(listPending.body ?? JSON.stringify(listPending)).not.toContain('111122223334')
      expect(JSON.stringify(listPending)).not.toContain('555566667778')
      const schwabRow = listPending.connections[0]
      expect(schwabRow.needsAccountSelection).toBe(true)
      expect(schwabRow.accounts).toEqual([
        { hashValue: 'HASH_MAIN', masked: '••••3334', accountType: 'MARGIN', label: 'Margin · ••••3334' },
        { hashValue: 'HASH_ROTH', masked: '••••7778', accountType: 'ROTH_IRA', label: 'Roth IRA · ••••7778' },
      ])

      // Blocked from sync while pending account selection
      expect(await syncBrokerConnection(db, schwabRow.id, { now, env: ENV, fetchImpl: fetchMock, log: { info: () => {}, error: () => {} } }))
        .toMatchObject({ ok: false, skipped: 'busy_or_inactive' })
      await expect(syncConnection(db, 'usr_s1', schwabRow.id, { now, env: ENV }))
        .rejects.toMatchObject({ code: 'ACCOUNT_REQUIRED', statusCode: 409 })

      // Select Main account
      const pickMain = await app.inject({ method: 'POST', url: `/api/connections/${schwabRow.id}/account`, headers, payload: { accountHash: 'HASH_MAIN' } })
      expect(pickMain.statusCode).toBe(200)
      expect(pickMain.json().connections[0]).toMatchObject({
        needsAccountSelection: false,
        accountHash: 'HASH_MAIN',
        accountLabel: 'Margin · ••••3334',
        sync: { status: 'idle', account: { equity: 64000 } },
      })

      // Switch to Roth IRA without re-authing (resets positions)
      await db.brokerPosition.create({ data: { id: 'bp_old', userId: 'usr_s1', brokerConnectionId: schwabRow.id, symbol: 'NVDA', qty: 10, protection: 'none' } })
      const pickRoth = await app.inject({ method: 'POST', url: `/api/connections/${schwabRow.id}/account`, headers, payload: { accountHash: 'HASH_ROTH' } })
      expect(pickRoth.statusCode).toBe(200)
      expect(pickRoth.json().connections[0]).toMatchObject({
        accountHash: 'HASH_ROTH',
        accountLabel: 'Roth IRA · ••••7778',
        sync: { status: 'idle', account: { equity: 18000 } },
      })
      expect(await db.brokerPosition.findMany({ where: { brokerConnectionId: schwabRow.id } })).toEqual([])

      // Reconnecting remembers Roth IRA and redirects back to /schedule
      const cbAgain = await app.inject({ method: 'GET', url: `/api/connections/oauth/schwab/callback?code=CODE_RE&state=${encodeURIComponent(state)}`, headers })
      expect(cbAgain.statusCode).toBe(302)
      expect(cbAgain.headers.location).toBe('/schedule?schwab=connected')
    } finally {
      vi.unstubAllGlobals()
      await app.close()
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  })

  it('worker brokerSyncLoop polls active Schwab OAuth2 and skips pending_account and terminal errors', async () => {
    await db.brokerConnection.create({ data: { id: 'bcn_ok', userId: 'usr_s1', provider: 'schwab', authMode: 'oauth2', status: 'active', syncStatus: 'idle', refreshExpiresAt: new Date(now.getTime() + 48 * 3600_000) } })
    await db.brokerConnection.create({ data: { id: 'bcn_pending', userId: 'usr_s1', provider: 'schwab', authMode: 'oauth2', status: 'active', syncStatus: 'pending_account', refreshExpiresAt: new Date(now.getTime() + 48 * 3600_000) } })
    await db.brokerConnection.create({ data: { id: 'bcn_term', userId: 'usr_s1', provider: 'schwab', authMode: 'oauth2', status: 'active', syncStatus: 'error', lastError: 'schwab_refresh_failed', refreshExpiresAt: new Date(now.getTime() + 48 * 3600_000) } })
    await db.brokerConnection.create({ data: { id: 'bcn_exp', userId: 'usr_s1', provider: 'schwab', authMode: 'oauth2', status: 'active', syncStatus: 'idle', refreshExpiresAt: new Date(now.getTime() - 1000) } })

    const synced = []
    const loop = createBrokerSyncLoop({
      prisma: db,
      env: ENV,
      now: () => now,
      log: { info: () => {}, warn: () => {}, error: () => {} },
      sync: async (_db, id) => { synced.push(id); return { ok: true, imported: 0 } },
    })
    await loop._tick()
    expect(synced).toEqual(['bcn_ok'])
  })

  it('multi-broker loadBroker & loadDay prefer Schwab over Alpaca Paper and tag provider on positions & fills', async () => {
    await db.brokerConnection.create({
      data: {
        id: 'bcn_alpaca', userId: 'usr_s1', provider: 'alpaca', authMode: 'api_key', environment: 'alpaca_paper', status: 'active', syncStatus: 'ok',
        accountSnapshot: { equity: 25000, buyingPower: 50000 },
      },
    })
    await db.brokerConnection.create({
      data: {
        id: 'bcn_schwab', userId: 'usr_s1', provider: 'schwab', authMode: 'oauth2', environment: 'schwab_live', status: 'active', syncStatus: 'ok',
        refreshExpiresAt: new Date(now.getTime() + 12 * 3600_000),
        accountSnapshot: { equity: 72000, buyingPower: 144000, accountLabel: 'Margin · ••••3334' },
      },
    })
    const ev = await db.calendarEvent.create({
      data: {
        id: 'evt_mb', userId: 'usr_s1', session: '2026-12-22', symbol: 'NVDA', kind: 'trade', state: 'in_trade',
        versions: [{ id: 'v_mb', eventId: 'evt_mb', version: 1, stopPrice: 136.5 }],
      },
    })
    await db.brokerPosition.create({ data: { id: 'bp_s', userId: 'usr_s1', brokerConnectionId: 'bcn_schwab', eventId: ev.id, symbol: 'NVDA', qty: 10, protection: 'none' } })
    await db.brokerPosition.create({ data: { id: 'bp_a', userId: 'usr_s1', brokerConnectionId: 'bcn_alpaca', symbol: 'SPY', qty: 5, protection: 'none' } })
    await db.tradeFill.create({ data: { id: 'tf_s', userId: 'usr_s1', eventId: ev.id, session: '2026-12-22', side: 'buy', price: 140, qty: 10, filledAt: now, source: 'broker', brokerConnectionId: 'bcn_schwab' } })

    const prevMode = { a: process.env.V2_EXECUTION_ENABLED, b: process.env.V2_EXECUTION_MODE, c: process.env.V2_PAPER_EXECUTION_ENABLED }
    process.env.V2_EXECUTION_ENABLED = 'true'
    process.env.V2_EXECUTION_MODE = 'paper'
    process.env.V2_PAPER_EXECUTION_ENABLED = 'true'
    try {
      const broker = await loadBroker(db, { userId: 'usr_s1', now, events: [ev], env: { ...ENV, V2_EXECUTION_ENABLED: 'true', V2_EXECUTION_MODE: 'paper', V2_PAPER_EXECUTION_ENABLED: 'true' } })
      expect(broker.provider).toBe('schwab')
      expect(broker.accountLabel).toBe('Margin · ••••3334')
      expect(broker.account.equity).toBe(72000)
      expect(broker.alpaca.connected).toBe(true)
      expect(broker.schwab.reconnectUrgent).toBe(true)
      expect(broker.paperExecutionEnabled).toBe(true)
      expect(broker.positions.find((p) => p.symbol === 'NVDA').provider).toBe('schwab')
      expect(broker.positions.find((p) => p.symbol === 'NVDA').planStop).toBe(136.5)
      expect(broker.positions.find((p) => p.symbol === 'SPY').provider).toBe('alpaca')

      const day = await loadDay(db, { userId: 'usr_s1', session: '2026-12-22', now, loadEarnings: async () => ({ items: [] }) })
      expect(day.events[0].fills[0].brokerProvider).toBe('schwab')
    } finally {
      if (prevMode.a === undefined) delete process.env.V2_EXECUTION_ENABLED; else process.env.V2_EXECUTION_ENABLED = prevMode.a
      if (prevMode.b === undefined) delete process.env.V2_EXECUTION_MODE; else process.env.V2_EXECUTION_MODE = prevMode.b
      if (prevMode.c === undefined) delete process.env.V2_PAPER_EXECUTION_ENABLED; else process.env.V2_PAPER_EXECUTION_ENABLED = prevMode.c
    }
  })
})
