/**
 * /api/billing and /api/connections (SPEC_APP_SHELL_AUTH_AND_PAGES.md §4.2–4.3, §6 item 13).
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { Writable } from 'node:stream'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { sessionToken } from '../support/authFixture.js'

const h = vi.hoisted(() => ({ db: null, logs: [] }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/clients/engine.js', () => ({ engineClient: {}, warmCache: async () => {} }))

const { default: Fastify } = await import('fastify')
const { default: cookie } = await import('@fastify/cookie')
const { default: jwt } = await import('@fastify/jwt')
const { default: registerRoutes } = await import('../../src/loaders/routes.js')
const { connectionView } = await import('../../src/services/shell/connections.js')

const SENTINELS = ['ENC_KEY_SENTINEL', 'ENC_SECRET_SENTINEL', 'ENC_ACCESS_SENTINEL', 'ENC_REFRESH_SENTINEL']
let app
const fetchSpy = vi.fn(async () => { throw new Error('no network in this test') })

beforeAll(async () => {
  h.db = createMemoryPrisma()
  // Capture every log line the app writes, to prove no token value is ever logged.
  const stream = new Writable({ write(chunk, _enc, cb) { h.logs.push(chunk.toString()); cb() } })
  app = Fastify({ logger: { level: 'trace', stream } })
  await app.register(cookie)
  await app.register(jwt, { secret: 'test', cookie: { cookieName: 'access_token', signed: false } })
  await registerRoutes(app)
  await app.ready()
  vi.stubGlobal('fetch', fetchSpy)
})
afterAll(async () => { vi.unstubAllGlobals(); await app.close() })
beforeEach(async () => {
  h.db.reset()
  h.logs.length = 0
  fetchSpy.mockClear()
  for (const [id, email] of [['usr_a', 'a@example.test'], ['usr_b', 'b@example.test']]) {
    await h.db.user.create({ data: { id, email, fullName: id, role: 'user', status: 'active', passwordHash: 'x', emailVerifiedAt: new Date(), marketDataAttestation: 'none', subscription: { status: 'ACTIVE', plan: 'BETA', endsAt: new Date('2027-03-22T00:00:00Z') } } })
  }
})

const as = (id) => ({ authorization: `Bearer ${sessionToken(app, id)}` })
const call = (method, url, id, payload) => app.inject({ method, url, payload, headers: id ? as(id) : {} })
const secretConn = (over = {}) => h.db.brokerConnection.create({
  data: {
    id: 'bc_a', userId: 'usr_a', provider: 'schwab', authMode: 'oauth2', environment: 'alpaca_paper', externalAccountId: 'acct', status: 'active',
    encryptedApiKey: SENTINELS[0], encryptedApiSecret: SENTINELS[1], encryptedAccessToken: SENTINELS[2], encryptedRefreshToken: SENTINELS[3],
    refreshExpiresAt: new Date(Date.now() + 72 * 3600_000), ...over,
  },
})

describe('auth on both route groups', () => {
  it('needs a session; a suspended account gets 403', async () => {
    for (const url of ['/api/billing/summary', '/api/connections']) expect((await call('GET', url)).statusCode).toBe(401)
    await h.db.user.update({ where: { id: 'usr_a' }, data: { status: 'suspended' } })
    expect((await call('GET', '/api/billing/summary', 'usr_a')).statusCode).toBe(403)
  })
})

describe('/api/billing', () => {
  it("summary: beta plan, attestation, and the user's own AI spend against the shared guard (never the platform total)", async () => {
    const period = new Date().toISOString().slice(0, 7)
    await h.db.aiUsageBucket.create({ data: { id: `v2_desk:${period}`, period, budgetCents: 2500, reservedCents: 0, spentCents: 900 } })
    const call_ = (id, userId, actualCents) => h.db.aiUsageCall.create({ data: { id, botId: 'v2_desk', userId, period, jobKey: id, model: 'm', status: 'completed', reservedCents: 3, actualCents } })
    await call_('c1', 'usr_a', 40)
    await call_('c2', 'usr_a', 2)
    await call_('c3', 'usr_b', 858)
    await h.db.aiUsageCall.create({ data: { id: 'c4', botId: 'v2_desk', userId: 'usr_a', period, jobKey: 'c4', model: 'm', status: 'reserved', reservedCents: 3, actualCents: null } })
    await h.db.aiUsageCall.create({ data: { id: 'c5', botId: 'tmpl_other', userId: 'usr_a', period, jobKey: 'c5', model: 'm', status: 'completed', reservedCents: 3, actualCents: 500 } })

    const res = await call('GET', '/api/billing/summary', 'usr_a')
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({
      plan: 'BETA', planLabel: 'Closed Beta', priceCents: 0, status: 'ACTIVE', endsAt: '2027-03-22T00:00:00.000Z',
      marketDataAttestation: 'none', attestationRequired: false, checkoutEnabled: false,
      aiUsage: { spentCents: 42, budgetCents: 2500, scope: 'platform_guard', paused: false },
    })
    expect(res.body).not.toContain('900')
    expect(JSON.stringify(res.json().aiUsage)).not.toMatch(/platform(Spent|Total)/)
  })

  it('paused once the shared budget is used up', async () => {
    const period = new Date().toISOString().slice(0, 7)
    await h.db.aiUsageBucket.create({ data: { id: `v2_desk:${period}`, period, budgetCents: 2500, reservedCents: 6, spentCents: 2494 } })
    expect((await call('GET', '/api/billing/summary', 'usr_a')).json().aiUsage).toMatchObject({ paused: true, spentCents: 0 })
  })

  it('attestation: valid values with a timestamp, bad values refused', async () => {
    const ok = await call('PUT', '/api/billing/attestation', 'usr_a', { attestation: 'non_professional' })
    expect(ok.json()).toEqual({ marketDataAttestation: 'non_professional', marketDataAttestedAt: expect.any(String) })
    expect((await h.db.user.findUnique({ where: { id: 'usr_a' } })).marketDataAttestation).toBe('non_professional')
    const bad = await call('PUT', '/api/billing/attestation', 'usr_a', { attestation: 'amateur' })
    expect(bad.statusCode).toBe(400)
    expect(bad.json().error.code).toBe('BAD_ATTESTATION')
    expect((await call('PUT', '/api/billing/attestation', 'usr_a', { attestation: 'none' })).json().marketDataAttestedAt).toBeNull()
  })

  it('checkout and portal: 409 BILLING_NOT_ENABLED, no network call', async () => {
    for (const url of ['/api/billing/checkout', '/api/billing/portal']) {
      const res = await call('POST', url, 'usr_a', {})
      expect(res.statusCode).toBe(409)
      expect(res.json().error).toEqual({ code: 'BILLING_NOT_ENABLED', message: 'Paid plans start at public launch. The closed beta is free.' })
    }
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('/api/connections', () => {
  it('lists only my connections, with no secret values, and every provider not enabled yet', async () => {
    await secretConn()
    await h.db.brokerConnection.create({ data: { id: 'bc_b', userId: 'usr_b', provider: 'alpaca', externalAccountId: 'b', encryptedApiKey: 'B_KEY', encryptedApiSecret: 'B_SECRET' } })
    const res = await call('GET', '/api/connections', 'usr_a')
    expect(res.statusCode).toBe(200)
    expect(res.json().connections.map((c) => c.id)).toEqual(['bc_a'])
    expect(res.json().connections[0]).toMatchObject({ provider: 'schwab', authMode: 'oauth2', authLabel: 'OAuth', status: 'active', reconnectWarning: false })
    for (const s of [...SENTINELS, 'B_KEY', 'encrypted']) expect(res.body).not.toContain(s)
    expect(res.json().providers).toEqual(['tradier', 'alpaca', 'snaptrade', 'schwab'].map((id) => expect.objectContaining({ id, enabled: false })))
  })

  it('legacy Alpaca API-key rows are labelled as such', async () => {
    await h.db.brokerConnection.create({ data: { id: 'bc_l', userId: 'usr_a', provider: 'alpaca', externalAccountId: 'l', encryptedApiKey: 'K', encryptedApiSecret: 'S' } })
    expect((await call('GET', '/api/connections', 'usr_a')).json().connections[0]).toMatchObject({ authMode: 'api_key', authLabel: 'API key (legacy)' })
  })

  it('start: unknown provider 404, known provider not enabled (no authorize URL)', async () => {
    expect((await call('POST', '/api/connections/robinhood/start', 'usr_a', {})).statusCode).toBe(404)
    expect((await call('POST', '/api/connections/tradier/start', 'usr_a', {})).json()).toEqual({ provider: 'tradier', enabled: false, authorizeUrl: null })
  })

  it('sync: own sync connection → 409 SYNC_NOT_ENABLED; someone else’s → 404', async () => {
    await secretConn()
    const res = await call('POST', '/api/connections/bc_a/sync', 'usr_a', {})
    expect(res.statusCode).toBe(409)
    expect(res.json().error.code).toBe('SYNC_NOT_ENABLED')
    expect((await call('POST', '/api/connections/bc_a/sync', 'usr_b', {})).statusCode).toBe(404)
  })

  it('disconnect wipes every token, marks disconnected + revoked, audits ids only, and logs no token value', async () => {
    await secretConn()
    await h.db.portfolio.create({ data: { id: 'prt_a', userId: 'usr_a', environment: 'alpaca_paper', brokerConnectionId: 'bc_a', status: 'active', accountKind: 'brokerage' } })
    const res = await call('DELETE', '/api/connections/bc_a', 'usr_a')
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ ok: true, connection: { id: 'bc_a', status: 'disconnected', revokedAt: expect.any(String) }, stream: { closed: false } })

    const row = await h.db.brokerConnection.findUnique({ where: { id: 'bc_a' } })
    expect(row).toMatchObject({ status: 'disconnected', encryptedApiKey: '', encryptedApiSecret: '', encryptedAccessToken: null, encryptedRefreshToken: null })
    expect(row.revokedAt).toBeTruthy()
    expect(row.disconnectedAt).toBeTruthy()

    const [audit] = await h.db.adminAuditLog.findMany({ where: { action: 'user_disconnect_connection' } })
    expect(audit).toMatchObject({ adminId: 'usr_a', targetType: 'broker_connection', targetId: 'bc_a' })
    const everything = h.logs.join('\n') + JSON.stringify(audit) + res.body
    for (const s of SENTINELS) expect(everything).not.toContain(s)
    expect(h.logs.join('\n')).toContain('connection_disconnected') // the capture really sees route logs

    // Idempotent: again is fine and stays wiped.
    expect((await call('DELETE', '/api/connections/bc_a', 'usr_a')).statusCode).toBe(200)
  })

  it("can't disconnect another user's connection", async () => {
    await secretConn()
    expect((await call('DELETE', '/api/connections/bc_a', 'usr_b')).statusCode).toBe(404)
    expect((await h.db.brokerConnection.findUnique({ where: { id: 'bc_a' } })).encryptedAccessToken).toBe(SENTINELS[2])
  })

  it('Schwab reconnect warning: on at 47 h before refresh expiry, off at 49 h (server clock)', async () => {
    const now = new Date('2026-12-22T12:00:00Z')
    const at = (hours) => connectionView({ id: 'x', provider: 'schwab', status: 'active', refreshExpiresAt: new Date(now.getTime() + hours * 3600_000) }, now).reconnectWarning
    expect(at(47)).toBe(true)
    expect(at(49)).toBe(false)
    expect(at(-1)).toBe(true)
    expect(connectionView({ id: 'x', provider: 'tradier', status: 'active', refreshExpiresAt: new Date(now.getTime() + 3600_000) }, now).reconnectWarning).toBe(false)
    await secretConn({ refreshExpiresAt: new Date(Date.now() + 47 * 3600_000) })
    expect((await call('GET', '/api/connections', 'usr_a')).json().connections[0].reconnectWarning).toBe(true)
  })
})
