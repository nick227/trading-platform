import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { adoptPlatformPersonalities } from '../../src/services/community/platformPersonalities.js'
import { createCommunityRepository, getOwnerPublishingWorkspace } from '../../src/services/community/index.js'
import { createPersonalitySyncService } from '../../src/services/community/personalitySync.js'
import { simulateSyncedPersonalities } from '../../src/services/community/personalitySyncSimulation.js'
import { runAiPaperFleet } from '../../src/jobs/aiPaperFleetJob.js'
import { ensurePlatformFleet } from '../../src/services/platformFleetService.js'

const SESSION = '2026-11-27'

describe('MR5 platform broadcasting defaults, human controls & future-only sync', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T21:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('defaults platform profiles to broadcasting while preserving operator pause overrides', async () => {
    const db = createMemoryPrisma()
    await db.botTemplate.create({
      data: {
        id: 'tmpl_ai_stock_trader',
        name: 'AI Stock Trader',
        botType: 'strategy_based',
        config: { strategyId: 'tmpl_ai_stock_trader', strategyVersion: '2.0.0' },
        rules: [],
        tags: ['ai'],
      },
    })
    await db.botTemplate.create({
      data: {
        id: 'tmpl_ai_catalyst_momentum',
        name: 'AI Momentum & Technical Breakout',
        botType: 'strategy_based',
        config: { signalSource: 'ai_catalyst_momentum' },
        rules: [],
        tags: ['momentum'],
      },
    })
    await ensurePlatformFleet({ prismaClient: db })

    // Simulate one legacy untouched profile (broadcasting: false, no broadcastingSince, revision: 0)
    await db.publicProfile.create({
      data: {
        id: 'prof_marcus_legacy',
        ownerUserId: 'usr_platform_ai_marcus',
        handle: 'marcus',
        displayName: 'Marcus',
        profileKind: 'platform_personality',
        visibility: 'public',
        status: 'active',
        featuredPortfolioId: 'port_platform_ai_marcus',
        broadcasting: false,
        broadcastingSince: null,
        revision: 0,
      },
    })

    // Simulate one operator-paused profile (broadcasting: false with revision: 3 & prior broadcastingSince)
    const priorPausedSince = new Date('2026-11-10T15:00:00Z')
    await db.publicProfile.create({
      data: {
        id: 'prof_victor_paused',
        ownerUserId: 'usr_platform_ai_victor',
        handle: 'victor',
        displayName: 'Victor',
        profileKind: 'platform_personality',
        visibility: 'public',
        status: 'active',
        featuredPortfolioId: 'port_platform_ai_victor',
        broadcasting: false,
        broadcastingSince: priorPausedSince,
        revision: 3,
      },
    })

    const now = new Date('2026-11-27T21:00:00Z')
    const out = await adoptPlatformPersonalities({ prismaClient: db, apply: true, now })

    const evelyn = await db.publicProfile.findUnique({ where: { handle: 'evelyn' } })
    expect(evelyn.broadcasting).toBe(true)
    expect(new Date(evelyn.broadcastingSince).toISOString()).toBe(now.toISOString())

    const marcus = await db.publicProfile.findUnique({ where: { handle: 'marcus' } })
    expect(marcus.broadcasting).toBe(true)
    expect(new Date(marcus.broadcastingSince).toISOString()).toBe(now.toISOString())

    const victor = await db.publicProfile.findUnique({ where: { handle: 'victor' } })
    expect(victor.broadcasting).toBe(false)
    expect(new Date(victor.broadcastingSince).toISOString()).toBe(priorPausedSince.toISOString())

    const victorRes = out.results.find((r) => r.handle === 'victor')
    expect(victorRes.broadcastingEnabled).toBe(false)
  })

  it('keeps human member profiles explicit opt-in, reversible, and surfaced in workspace', async () => {
    const db = createMemoryPrisma()
    const repo = createCommunityRepository(db)

    await db.user.create({ data: { id: 'usr_human', email: 'human@tradeloom.internal', passwordHash: '$locked$' } })
    await db.portfolio.create({
      data: {
        id: 'port_human_sim',
        userId: 'usr_human',
        name: 'My Paper Account',
        accountKind: 'default_simulated_paper',
        environment: 'internal_sim',
        status: 'active',
        cashBalance: 25_000,
        totalValue: 25_000,
      },
    })
    await db.defaultPaperPortfolio.create({
      data: { id: 'dpp_human', userId: 'usr_human', portfolioId: 'port_human_sim' },
    })

    // Default create omits broadcasting -> stays false
    const created = await repo.createProfile('usr_human', {
      handle: 'human_trader',
      displayName: 'Human Trader',
      profileKind: 'member',
      visibility: 'public',
      featuredPortfolioId: 'port_human_sim',
    })
    expect(created.broadcasting).toBe(false)
    expect(created.broadcastingSince).toBeNull()

    // Explicit opt-in fails if no featuredPortfolioId is linked
    const noPort = await repo.createProfile('usr_human', {
      handle: 'human_agent_p',
      displayName: 'Agent Show',
      profileKind: 'member',
      visibility: 'public',
    }).catch(() => null)
    // Wait: user can only have 1 member profile, so test update on created after unlinking portfolio
    await expect(repo.updateProfile('usr_human', created.id, created.revision, {
      featuredPortfolioId: null,
      broadcasting: true,
    })).rejects.toThrow(/paper portfolio/i)
    expect(noPort).toBeNull()

    // Explicit opt-in with linked paper portfolio sets broadcasting: true and broadcastingSince
    const enabled = await repo.updateProfile('usr_human', created.id, created.revision, {
      featuredPortfolioId: 'port_human_sim',
      broadcasting: true,
    })
    expect(enabled.broadcasting).toBe(true)
    expect(enabled.broadcastingSince).toBeInstanceOf(Date)

    const wsEnabled = await getOwnerPublishingWorkspace('usr_human', { prismaClient: db })
    expect(wsEnabled.profiles[0]).toMatchObject({
      handle: 'human_trader',
      broadcasting: true,
      hasFeaturedPortfolio: true,
    })

    // Reversible pause preserves revision & turns broadcasting off
    const paused = await repo.updateProfile('usr_human', enabled.id, enabled.revision, {
      broadcasting: false,
    })
    expect(paused.broadcasting).toBe(false)
    expect(paused.revision).toBe(enabled.revision + 1)
  })

  it('enforces max(broadcastingSince, sync.createdAt) for future-only Sync without copying fills before sync creation', async () => {
    const db = createMemoryPrisma()
    await db.user.create({ data: { id: 'usr_broadcaster', email: 'b@tradeloom.internal', passwordHash: '$locked$' } })
    await db.user.create({ data: { id: 'usr_reader', email: 'r@tradeloom.internal', passwordHash: '$locked$' } })
    await db.portfolio.create({
      data: {
        id: 'port_src',
        userId: 'usr_broadcaster',
        environment: 'internal_sim',
        accountKind: 'platform_strategy',
        status: 'active',
        cashBalance: 100_000,
        totalValue: 100_000,
      },
    })
    await db.portfolio.create({
      data: {
        id: 'port_reader',
        userId: 'usr_reader',
        environment: 'internal_sim',
        accountKind: 'default_simulated_paper',
        status: 'active',
        cashBalance: 10_000,
        totalValue: 10_000,
      },
    })
    await db.defaultPaperPortfolio.create({
      data: { id: 'dpp_reader', userId: 'usr_reader', portfolioId: 'port_reader' },
    })

    await db.publicProfile.create({
      data: {
        id: 'prof_src',
        ownerUserId: 'usr_broadcaster',
        handle: 'evelyn',
        displayName: 'Evelyn',
        profileKind: 'platform_personality',
        visibility: 'public',
        status: 'active',
        featuredPortfolioId: 'port_src',
        broadcasting: true,
        broadcastingSince: new Date('2026-11-27T14:00:00Z'),
      },
    })

    // Reader clicks Sync at 18:00Z (AFTER broadcastingSince 14:00Z)
    await db.personalitySync.create({
      data: {
        id: 'sync_reader',
        userId: 'usr_reader',
        profileId: 'prof_src',
        aggressiveness: 5,
        riskTolerance: 5,
        maxRiskPerTrade: 0.02,
        minConfidence: 0.65,
        createdAt: new Date('2026-11-27T18:00:00Z'),
      },
    })

    // Broadcaster filled AAPL at 15:00Z (before reader's sync.createdAt) and NVDA at 19:30Z (after sync.createdAt)
    await db.execution.create({
      data: {
        id: 'exe_before_sync',
        userId: 'usr_broadcaster',
        portfolioId: 'port_src',
        ticker: 'AAPL',
        direction: 'buy',
        quantity: 10,
        price: 150,
        filledQuantity: 10,
        filledPrice: 150,
        status: 'filled',
        simSession: SESSION,
        filledAt: new Date('2026-11-27T15:00:00Z'),
        sourceId: 'paper-daily',
      },
    })
    await db.execution.create({
      data: {
        id: 'exe_after_sync',
        userId: 'usr_broadcaster',
        portfolioId: 'port_src',
        ticker: 'NVDA',
        direction: 'buy',
        quantity: 20,
        price: 120,
        filledQuantity: 20,
        filledPrice: 120,
        status: 'filled',
        simSession: SESSION,
        filledAt: new Date('2026-11-27T19:30:00Z'),
        sourceId: 'paper-daily',
      },
    })

    const syncSvc = createPersonalitySyncService({ db })
    const listRes = await syncSvc.list('usr_reader')
    expect(listRes[0]).toMatchObject({ handle: 'evelyn', futureOnly: true })
    expect(new Date(listRes[0].syncedSince).toISOString()).toBe('2026-11-27T18:00:00.000Z')

    const simRes = await simulateSyncedPersonalities({
      session: SESSION,
      db,
      now: new Date('2026-11-27T21:00:00Z'),
    })
    expect(simRes[0]).toMatchObject({ handle: 'evelyn', status: 'queued', activity: 1 })

    const readerOrders = await db.execution.findMany({ where: { userId: 'usr_reader' } })
    expect(readerOrders).toHaveLength(1)
    expect(readerOrders[0].ticker).toBe('NVDA')
    expect(readerOrders[0].quantity).not.toBe(20)
    expect(readerOrders[0].status).toBe('queued')
  })

  it('executes Sync strictly after settlement in runAiPaperFleet', async () => {
    const order = []
    const db = createMemoryPrisma()
    const bot = {
      id: 'bot_platform_ai_evelyn',
      userId: 'usr_platform_ai_evelyn',
      portfolioId: 'port_platform_ai_evelyn',
      templateId: 'tmpl_ai_stock_trader',
      enabled: true,
      config: { mode: 'paper', universe: { symbols: ['SPY'] } },
      portfolio: { id: 'port_platform_ai_evelyn', environment: 'internal_sim', status: 'active' },
    }

    const report = await runAiPaperFleet({
      pass: 'open',
      now: new Date('2026-11-27T14:50:00Z'), // trading day open pass
      prismaClient: db,
      listBots: async () => [bot],
      settlePaperOrders: async () => {
        order.push('settlePaperOrders')
        return []
      },
      settle: async (botId) => {
        order.push(`settleBot:${botId}`)
        return { filledExecutions: [] }
      },
      simulateSyncs: async () => {
        order.push('simulateSyncs')
        return []
      },
      recordFailure: async () => {},
    })

    expect(report.ok).toBe(true)
    expect(order).toEqual([
      'settlePaperOrders',
      'settleBot:bot_platform_ai_evelyn',
      'simulateSyncs',
    ])
  })
})
