import { describe, it, expect, vi, beforeEach } from 'vitest'
import Fastify from 'fastify'
import { memoryPrisma } from './support/memoryPrisma.js'

let mockAuthUser = null
vi.mock('../../src/middleware/authenticate.js', () => ({
  attachUser: async (request) => {
    request.user = mockAuthUser
  },
  authenticate: async (request, reply) => {
    if (!mockAuthUser) return reply.code(401).send({ error: 'Authentication failed' })
    request.user = mockAuthUser
  },
  requireVerified: async (request, reply) => {
    if (request.user && !request.user.emailVerifiedAt) {
      return reply.code(403).send({ error: { code: 'EMAIL_UNVERIFIED', message: 'Verify your email' } })
    }
  },
}))

import v2ProfileRoutes from '../../src/routes/v2/profiles.js'
import {
  createMyProfile,
  updateMyProfile,
  updateMyPrivacy,
  publishRecap,
  deleteRecap,
  getProfileByHandle,
  listProfileRecaps,
  listProfilePlans,
  listDirectory,
  followProfile,
  unfollowProfile,
  listFollowing,
  listFollowingRecaps,
  deriveBrokerVerification,
  classifyTradeFillSource,
  computeVisibleAfter,
} from '../../src/v2/profiles.js'

const NOW = new Date('2026-12-22T18:00:00.000Z') // Tuesday mid-session

async function seedClosedTrade(db, {
  userId = 'u_alex',
  session = '2026-12-18', // Friday
  symbol = 'NVDA',
  setupId = 'orb',
  buyPrice = 100,
  sellPrice = 102,
  entryPrice = 100,
  stopPrice = 99,
  qty = 10,
  fills = null,
  checkIn = 'followed',
} = {}) {
  const evt = await db.calendarEvent.create({
    data: {
      userId,
      kind: 'trade',
      session,
      symbol,
      setupId,
      state: 'done',
      checkIn,
      versions: {
        create: [{
          version: 1,
          entryPrice,
          stopPrice,
          goalPrice: entryPrice + 2,
          sizingInputs: { riskStop: stopPrice, riskCents: (entryPrice - stopPrice) * qty * 100 },
          windowStartAt: new Date(`${session}T14:35:00.000Z`),
          windowEndAt: new Date(`${session}T15:30:00.000Z`),
          createdAt: new Date(`${session}T14:30:00.000Z`),
        }],
      },
    },
  })
  const rows = fills ?? [
    { side: 'buy', price: buyPrice, qty, filledAt: new Date(`${session}T14:40:00.000Z`), source: 'manual' },
    { side: 'sell', price: sellPrice, qty, filledAt: new Date(`${session}T15:10:00.000Z`), source: 'manual' },
  ]
  for (const f of rows) {
    await db.tradeFill.create({
      data: { userId, eventId: evt.id, session, ...f },
    })
  }
  return evt
}

describe('V2 Member Profiles service', () => {
  let db

  beforeEach(() => {
    db = memoryPrisma()
    mockAuthUser = null
  })

  it('enforces member-only creation, reserved handles, uniqueness, and rejects legacy fields', async () => {
    await expect(createMyProfile(db, { userId: 'u_1', body: { handle: 'julian', displayName: 'Julian' } }))
      .rejects.toMatchObject({ code: 'RESERVED_HANDLE', statusCode: 422 })

    await expect(createMyProfile(db, { userId: 'u_1', body: { handle: 'alex_day', displayName: 'Alex', broadcasting: true } }))
      .rejects.toMatchObject({ code: 'LEGACY_FIELD_FORBIDDEN', statusCode: 400 })

    const created = await createMyProfile(db, {
      userId: 'u_1',
      body: { handle: 'alex_day', displayName: 'Alex', headline: 'Fixed risk' },
    })
    expect(created.profile.visibility).toBe('private')
    expect(created.privacy).toMatchObject({
      showDollarPnl: false,
      showProcessScore: false,
      showRuleStreak: false,
      showRMultiples: false,
      showClosedRecaps: false,
      recapDelayMode: 'next_session',
      showBrokerVerified: true,
    })

    await expect(createMyProfile(db, { userId: 'u_1', body: { handle: 'other_name', displayName: 'Alex 2' } }))
      .rejects.toMatchObject({ code: 'PROFILE_EXISTS', statusCode: 409 })

    await expect(createMyProfile(db, { userId: 'u_2', body: { handle: 'alex_day', displayName: 'Copy' } }))
      .rejects.toMatchObject({ code: 'HANDLE_TAKEN', statusCode: 409 })

    // Non-member legacy profiles are invisible in v2 directory and handle lookup.
    await db.publicProfile.create({
      data: {
        ownerUserId: 'usr_persona_1',
        handle: 'legacy_bot',
        displayName: 'Legacy Bot',
        profileKind: 'platform_personality',
        visibility: 'public',
        status: 'active',
        methodologyTags: [],
      },
    })
    await expect(getProfileByHandle(db, { handle: 'legacy_bot', now: NOW }))
      .rejects.toMatchObject({ code: 'PROFILE_NOT_FOUND', statusCode: 404 })
    expect((await listDirectory(db, { now: NOW })).items).toEqual([])
  })

  it('keeps profiles private by default and fail-closed redacts $ P&L, R, score, streak, and account size', async () => {
    await createMyProfile(db, { userId: 'u_alex', body: { handle: 'alex_day', displayName: 'Alex' } })
    const conn = await db.brokerConnection.create({
      data: {
        userId: 'u_alex',
        provider: 'alpaca',
        environment: 'alpaca_paper',
        externalAccountId: 'acct_1',
        status: 'active',
        lastVerifiedAt: NOW,
        lastSyncedAt: NOW,
        accountSnapshot: { equity: 25000, buyingPower: 50000, cash: 25000 },
      },
    })
    const evt = await seedClosedTrade(db, {
      userId: 'u_alex',
      session: '2026-12-18',
      buyPrice: 100,
      sellPrice: 102,
      qty: 10,
      fills: [
        { side: 'buy', price: 100, qty: 10, filledAt: new Date('2026-12-18T14:40:00Z'), source: 'broker', brokerConnectionId: conn.id, externalFillId: 'f1' },
        { side: 'sell', price: 102, qty: 10, filledAt: new Date('2026-12-18T15:10:00Z'), source: 'broker', brokerConnectionId: conn.id, externalFillId: 'f2' },
      ],
    })

    // Private profile returns 404 to non-owners, 200 to owner.
    await expect(getProfileByHandle(db, { handle: 'alex_day', viewerUserId: 'u_other', now: NOW }))
      .rejects.toMatchObject({ statusCode: 404 })
    const ownerPreview = await getProfileByHandle(db, { handle: 'alex_day', viewerUserId: 'u_alex', now: NOW })
    expect(ownerPreview.isOwner).toBe(true)

    await updateMyProfile(db, { userId: 'u_alex', body: { visibility: 'public' } })
    await publishRecap(db, { userId: 'u_alex', eventId: evt.id, note: 'Clean exit', now: NOW })

    // Default privacy: all sensitive metrics omitted / null.
    const view = await getProfileByHandle(db, { handle: 'alex_day', viewerUserId: 'u_other', now: NOW })
    expect(view.stats.trades).toBe(1)
    expect(view.stats.processScore).toBeNull()
    expect(view.stats.streak).toBeNull()
    expect('avgR' in view.stats).toBe(false)
    expect('realizedPnlCents' in view.stats).toBe(false)
    expect(JSON.stringify(view)).not.toContain('25000')
    expect(JSON.stringify(view)).not.toContain('buyingPower')

    // Opting in to $ P&L reveals realizedPnlCents & pnlCents, never accountSnapshot or qty.
    await updateMyPrivacy(db, {
      userId: 'u_alex',
      body: { showDollarPnl: true, showRMultiples: true, showProcessScore: true, showRuleStreak: true, showClosedRecaps: true },
    })
    const optedIn = await getProfileByHandle(db, { handle: 'alex_day', viewerUserId: 'u_other', now: NOW })
    expect(optedIn.stats.realizedPnlCents).toBe(2000)
    expect(optedIn.stats.avgR).toBe(2)
    expect(optedIn.stats.processScore.pct).toBe(100)
    expect(optedIn.stats.streak.current).toBe(1)
    expect(JSON.stringify(optedIn)).not.toContain('25000')

    const recaps = await listProfileRecaps(db, { handle: 'alex_day', viewerUserId: 'u_other', now: NOW })
    expect(recaps.items).toHaveLength(1)
    expect(recaps.items[0].pnlCents).toBe(2000)
    expect(recaps.items[0].rMultiple).toBe(2)
    expect('qty' in recaps.items[0]).toBe(false)
    expect('eventId' in recaps.items[0]).toBe(false)
  })

  it('derives Broker-Verified badge (none / paper_verified / live_verified) excluding superseded manual fills', () => {
    const paperConn = { id: 'c_paper', provider: 'alpaca', environment: 'alpaca_paper', status: 'active', lastVerifiedAt: NOW, lastSyncedAt: NOW }
    const liveConn = { id: 'c_live', provider: 'alpaca', environment: 'alpaca_live', status: 'active', lastVerifiedAt: NOW, lastSyncedAt: NOW }
    const connMap = new Map([['c_paper', paperConn], ['c_live', liveConn]])

    // Manual fill superseded by broker fill -> counts as broker / paper_verified (NOT mixed!).
    const supersededTradeFills = [
      { id: 'm1', side: 'buy', price: 100, qty: 10, source: 'manual', supersededById: 'b1' },
      { id: 'b1', side: 'buy', price: 100.05, qty: 10, source: 'broker', brokerConnectionId: 'c_paper', supersededById: null },
      { id: 'b2', side: 'sell', price: 102, qty: 10, source: 'broker', brokerConnectionId: 'c_paper', supersededById: null },
    ]
    expect(classifyTradeFillSource(supersededTradeFills, connMap)).toEqual({
      fillSource: 'broker',
      verificationTier: 'paper_verified',
    })

    // Unsuperseded mixed fills -> mixed / none.
    const mixedTradeFills = [
      { id: 'm1', side: 'buy', price: 100, qty: 10, source: 'manual', supersededById: null },
      { id: 'b2', side: 'sell', price: 102, qty: 10, source: 'broker', brokerConnectionId: 'c_paper', supersededById: null },
    ]
    expect(classifyTradeFillSource(mixedTradeFills, connMap)).toEqual({
      fillSource: 'mixed',
      verificationTier: 'none',
    })

    // None when no active connection or disconnected.
    expect(deriveBrokerVerification({
      connections: [{ ...paperConn, status: 'disconnected', disconnectedAt: NOW }],
      closedTrades: [{ fills: supersededTradeFills }],
    }).tier).toBe('none')

    // Paper verified counts only pure broker-synced trades.
    expect(deriveBrokerVerification({
      connections: [paperConn],
      closedTrades: [{ fills: supersededTradeFills }, { fills: mixedTradeFills }],
    })).toMatchObject({
      tier: 'paper_verified',
      label: 'Paper broker-synced · Alpaca Paper',
      verifiedTrades: 1,
      totalClosedTrades: 2,
    })

    // Live verified when active live connection has live-synced closed trade.
    const liveFills = [
      { id: 'lb1', side: 'buy', price: 100, qty: 10, source: 'broker', brokerConnectionId: 'c_live', supersededById: null },
      { id: 'lb2', side: 'sell', price: 101, qty: 10, source: 'broker', brokerConnectionId: 'c_live', supersededById: null },
    ]
    expect(deriveBrokerVerification({
      connections: [liveConn],
      closedTrades: [{ fills: liveFills }],
    })).toMatchObject({
      tier: 'live_verified',
      label: 'Broker-verified · Live',
      verifiedTrades: 1,
      totalClosedTrades: 1,
    })
  })

  it('enforces closed-only recap publishing and recapDelayMode gate (next_session / after_close)', async () => {
    const { profile } = await createMyProfile(db, { userId: 'u_alex', body: { handle: 'alex_day', displayName: 'Alex', visibility: 'public' } })
    await updateMyPrivacy(db, { userId: 'u_alex', body: { showClosedRecaps: true, recapDelayMode: 'next_session' } })

    // Open trade rejected.
    const openEvt = await db.calendarEvent.create({
      data: { userId: 'u_alex', kind: 'trade', session: '2026-12-22', symbol: 'TSLA', state: 'in_trade', versions: { create: [{ version: 1, entryPrice: 200, stopPrice: 195 }] } },
    })
    await db.tradeFill.create({ data: { userId: 'u_alex', eventId: openEvt.id, session: '2026-12-22', side: 'buy', price: 200, qty: 5, filledAt: new Date('2026-12-22T15:00:00Z'), source: 'manual' } })
    await expect(publishRecap(db, { userId: 'u_alex', eventId: openEvt.id, now: NOW }))
      .rejects.toMatchObject({ code: 'TRADE_NOT_CLOSED', statusCode: 422 })

    // Friday closed trade with next_session delay -> visible Monday 09:30 ET (2026-12-21T14:30:00Z).
    const friVisible = computeVisibleAfter('2026-12-18', 'next_session')
    expect(friVisible.toISOString()).toBe('2026-12-21T14:30:00.000Z')
    const friAfterClose = computeVisibleAfter('2026-12-18', 'after_close')
    expect(friAfterClose.toISOString()).toBe('2026-12-18T21:15:00.000Z')

    const closedEvt = await seedClosedTrade(db, { userId: 'u_alex', session: '2026-12-22', symbol: 'SPY' })
    const pub = await publishRecap(db, { userId: 'u_alex', eventId: closedEvt.id, now: NOW })
    // Duplicate publish rejected.
    await expect(publishRecap(db, { userId: 'u_alex', eventId: closedEvt.id, now: NOW }))
      .rejects.toMatchObject({ code: 'ALREADY_PUBLISHED', statusCode: 409 })

    // Hidden from non-owner before Wednesday open; visible after.
    expect((await listProfileRecaps(db, { handle: 'alex_day', viewerUserId: 'u_bob', now: new Date('2026-12-22T22:00:00Z') })).items).toHaveLength(0)
    expect((await listProfileRecaps(db, { handle: 'alex_day', viewerUserId: 'u_alex', now: new Date('2026-12-22T22:00:00Z') })).items).toHaveLength(1)
    expect((await listProfileRecaps(db, { handle: 'alex_day', viewerUserId: 'u_bob', now: new Date('2026-12-23T14:30:00Z') })).items).toHaveLength(1)

    // PublishedPlan excludes unfinished session for non-owners.
    await db.publishedPlan.create({ data: { profileId: profile.id ?? (await db.publicProfile.findUnique({ where: { handle: 'alex_day' } })).id, session: '2026-12-18', cards: [{ symbol: 'NVDA' }] } })
    await db.publishedPlan.create({ data: { profileId: (await db.publicProfile.findUnique({ where: { handle: 'alex_day' } })).id, session: '2026-12-22', cards: [{ symbol: 'SPY' }] } })
    const plans = await listProfilePlans(db, { handle: 'alex_day', viewerUserId: 'u_bob', now: NOW })
    expect(plans.items.map((p) => p.session)).toEqual(['2026-12-18'])

    await deleteRecap(db, { userId: 'u_alex', recapId: pub.recap.id })
    expect((await listProfileRecaps(db, { handle: 'alex_day', viewerUserId: 'u_alex', now: NOW })).items).toHaveLength(0)
  })

  it('supports idempotent follow/unfollow, blocks self-follow, and returns following recaps', async () => {
    await createMyProfile(db, { userId: 'u_alex', body: { handle: 'alex_day', displayName: 'Alex', visibility: 'public' } })
    await updateMyPrivacy(db, { userId: 'u_alex', body: { showClosedRecaps: true, recapDelayMode: 'after_close' } })
    const evt = await seedClosedTrade(db, { userId: 'u_alex', session: '2026-12-18', symbol: 'NVDA' })
    await publishRecap(db, { userId: 'u_alex', eventId: evt.id, now: NOW })

    await expect(followProfile(db, { followerUserId: 'u_alex', handle: 'alex_day' }))
      .rejects.toMatchObject({ code: 'CANNOT_FOLLOW_SELF', statusCode: 422 })

    expect(await followProfile(db, { followerUserId: 'u_bob', handle: 'alex_day' })).toEqual({ following: true, followerCount: 1 })
    expect(await followProfile(db, { followerUserId: 'u_bob', handle: 'alex_day' })).toEqual({ following: true, followerCount: 1 })
    expect((await listFollowing(db, { userId: 'u_bob', now: NOW })).items).toHaveLength(1)
    expect((await listFollowingRecaps(db, { userId: 'u_bob', now: NOW })).items.map((r) => r.handle)).toEqual(['alex_day'])

    expect(await unfollowProfile(db, { followerUserId: 'u_bob', handle: 'alex_day' })).toEqual({ following: false, followerCount: 0 })
    expect(await unfollowProfile(db, { followerUserId: 'u_bob', handle: 'alex_day' })).toEqual({ following: false, followerCount: 0 })
  })

  it('wires Fastify routes with proper 401/404/200/201 semantics', async () => {
    const app = Fastify()
    await app.register(v2ProfileRoutes, { prefix: '/api/v2/profiles', prisma: db })
    await app.ready()

    // Unauthenticated write -> 401.
    expect((await app.inject({ method: 'POST', url: '/api/v2/profiles/me', payload: { handle: 'alex_day', displayName: 'Alex' } })).statusCode).toBe(401)

    // Verified owner creates private profile.
    mockAuthUser = { id: 'u_alex', emailVerifiedAt: NOW }
    const created = await app.inject({ method: 'POST', url: '/api/v2/profiles/me', payload: { handle: 'alex_day', displayName: 'Alex' } })
    expect(created.statusCode).toBe(201)

    // Anonymous read of private profile -> 404.
    mockAuthUser = null
    expect((await app.inject({ method: 'GET', url: '/api/v2/profiles/alex_day' })).statusCode).toBe(404)

    // Owner flips to public.
    mockAuthUser = { id: 'u_alex', emailVerifiedAt: NOW }
    expect((await app.inject({ method: 'PATCH', url: '/api/v2/profiles/me', payload: { visibility: 'public' } })).statusCode).toBe(200)

    // Anonymous read of public profile -> 200 with redacted defaults.
    mockAuthUser = null
    const pub = await app.inject({ method: 'GET', url: '/api/v2/profiles/alex_day' })
    expect(pub.statusCode).toBe(200)
    expect(pub.json().data.handle).toBe('alex_day')
    expect('realizedPnlCents' in pub.json().data.stats).toBe(false)

    // Bob follows and unfollows.
    mockAuthUser = { id: 'u_bob', emailVerifiedAt: NOW }
    expect((await app.inject({ method: 'POST', url: '/api/v2/profiles/alex_day/follow' })).json().data).toEqual({ following: true, followerCount: 1 })
    expect((await app.inject({ method: 'DELETE', url: '/api/v2/profiles/alex_day/follow' })).json().data).toEqual({ following: false, followerCount: 0 })

    await app.close()
  })
})
