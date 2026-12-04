import { createHash, randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import prisma from '../../src/loaders/prisma.js'
import { admitSimulationOrder } from '../../src/execution/simulation/admission.js'
import { collectSimulationObservations } from '../../src/execution/simulation/ingestion.js'
import { processSimulationPortfolio } from '../../src/execution/simulation/operational.js'
import { runSimulationProcessingJob } from '../../src/jobs/simulationProcessingJob.js'
import { createPersonalitySyncService } from '../../src/services/community/personalitySync.js'
import { simulateSyncedPersonalities } from '../../src/services/community/personalitySyncSimulation.js'
import { EVALUATION_KINDS, EVALUATION_OUTCOMES, recordBotEvaluation } from '../../src/services/fleet/botEvaluationService.js'
import { buildAuthorizationEnvelope, buildMarketObservation } from '../../src/policy/centralPolicyEngine.js'
import { rejectLiveVenueForAcceptance } from '../../src/acceptance/liveVenueAcceptance.js'

const ACCEPT = '2026-12-01T22:00:00Z'
const RECEIPT = '2026-12-02T22:00:00Z'
const PROCESS = '2026-12-02T22:05:00Z'

const contexts = []

async function createAdminJulianMayaContext() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
  const symbol = `T${suffix.toUpperCase()}`

  const platformOwner = await prisma.user.create({
    data: {
      email: `v13-platform-${suffix}@acceptance.test`,
      passwordHash: '$platform_system_locked_account$',
      fullName: 'TradeLoom Acceptance Fleet Owner',
    },
  })

  // Julian (AI Catalyst & Momentum) — broadcasting ON, $100,000 internal_sim portfolio
  const julianPortfolio = await prisma.portfolio.create({
    data: {
      id: `prt_jul_${suffix}`,
      userId: platformOwner.id,
      name: 'Julian Acceptance Paper',
      environment: 'internal_sim',
      accountKind: 'platform_strategy',
      status: 'active',
      cashBalance: 100_000,
      totalValue: 100_000,
    },
  })
  const julianBot = await prisma.bot.create({
    data: {
      id: `bot_jul_${suffix}`,
      userId: platformOwner.id,
      portfolioId: julianPortfolio.id,
      templateId: 'tmpl_ai_catalyst_momentum',
      botType: 'strategy_based',
      name: 'Julian · AI Catalyst & Momentum (Acceptance)',
      enabled: true,
      config: { tickers: [symbol], allocatedAmount: 100_000, maxOrderNotional: 2_000 },
    },
  })
  const julianProfile = await prisma.publicProfile.create({
    data: {
      id: `prof_jul_${suffix}`,
      ownerUserId: platformOwner.id,
      handle: `julian-${suffix}`,
      displayName: 'Julian',
      profileKind: 'platform_personality',
      visibility: 'public',
      methodologyTags: ['Momentum'],
      featuredPortfolioId: julianPortfolio.id,
      broadcasting: true,
      broadcastingSince: new Date('2026-12-02T21:00:00Z'),
      status: 'active',
      revision: 1,
    },
  })

  // Maya (AI Stock Trader v2) — broadcasting ON, $100,000 internal_sim portfolio
  const mayaPortfolio = await prisma.portfolio.create({
    data: {
      id: `prt_may_${suffix}`,
      userId: platformOwner.id,
      name: 'Maya Acceptance Paper',
      environment: 'internal_sim',
      accountKind: 'platform_strategy',
      status: 'active',
      cashBalance: 100_000,
      totalValue: 100_000,
    },
  })
  const mayaBot = await prisma.bot.create({
    data: {
      id: `bot_may_${suffix}`,
      userId: platformOwner.id,
      portfolioId: mayaPortfolio.id,
      templateId: 'tmpl_ai_stock_trader',
      botType: 'strategy_based',
      name: 'Maya · AI Stock Trader (Acceptance)',
      enabled: true,
      config: { mode: 'paper', tickers: [symbol], allocatedAmount: 100_000, maxOrderNotional: 2_000 },
    },
  })
  const mayaProfile = await prisma.publicProfile.create({
    data: {
      id: `prof_may_${suffix}`,
      ownerUserId: platformOwner.id,
      handle: `maya-${suffix}`,
      displayName: 'Maya',
      profileKind: 'platform_personality',
      visibility: 'public',
      methodologyTags: ['Evidence'],
      featuredPortfolioId: mayaPortfolio.id,
      broadcasting: true,
      broadcastingSince: new Date('2026-12-02T21:00:00Z'),
      status: 'active',
      revision: 1,
    },
  })

  // Admin reader user + default simulated paper portfolio ($10,000 matching live DB)
  const adminUser = await prisma.user.create({
    data: {
      email: `v13-admin-${suffix}@acceptance.test`,
      passwordHash: 'test',
      fullName: 'TradeLoom Admin Acceptance',
      role: 'admin',
    },
  })
  const adminPortfolio = await prisma.portfolio.create({
    data: {
      id: `prt_adm_${suffix}`,
      userId: adminUser.id,
      name: 'Simulated Paper Portfolio',
      environment: 'internal_sim',
      accountKind: 'default_simulated_paper',
      status: 'active',
      cashBalance: 10_000,
      totalValue: 10_000,
    },
  })
  await prisma.defaultPaperPortfolio.create({
    data: {
      userId: adminUser.id,
      portfolioId: adminPortfolio.id,
    },
  })

  const julianSync = await prisma.personalitySync.create({
    data: {
      id: `psync_jul_${suffix}`,
      userId: adminUser.id,
      profileId: julianProfile.id,
      aggressiveness: 5,
      riskTolerance: 3,
      maxRiskPerTrade: 0.008,
      minConfidence: 0.775,
      createdAt: new Date('2026-12-02T21:30:00Z'),
    },
  })
  const mayaSync = await prisma.personalitySync.create({
    data: {
      id: `psync_may_${suffix}`,
      userId: adminUser.id,
      profileId: mayaProfile.id,
      aggressiveness: 5,
      riskTolerance: 5,
      maxRiskPerTrade: 0.012,
      minConfidence: 0.775,
      createdAt: new Date('2026-12-02T21:30:00Z'),
    },
  })

  const ctx = {
    platformOwner,
    julianPortfolio,
    julianBot,
    julianProfile,
    mayaPortfolio,
    mayaBot,
    mayaProfile,
    adminUser,
    adminPortfolio,
    julianSync,
    mayaSync,
    symbol,
  }
  contexts.push(ctx)
  return ctx
}

async function admitJulianOrder(ctx, overrides = {}) {
  const id = `exe_acc_${randomUUID()}`
  const quantity = overrides.quantity ?? 10
  const price = overrides.price ?? 100
  return admitSimulationOrder({
    data: {
      id,
      userId: ctx.platformOwner.id,
      portfolioId: ctx.julianPortfolio.id,
      botId: ctx.julianBot.id,
      ticker: ctx.symbol,
      direction: 'buy',
      quantity,
      price,
      origin: 'bot',
      sourceType: 'AI_FORWARD',
      sourceId: ctx.julianBot.id,
      ...overrides,
    },
    authorization: buildAuthorizationEnvelope({
      authorizationMode: 'paper_veto_sim_only',
      actorUserId: ctx.platformOwner.id,
      botId: ctx.julianBot.id,
      mandatePayload: { id },
      authorizedAt: new Date(ACCEPT),
    }),
    marketObservation: buildMarketObservation({
      symbol: ctx.symbol,
      price,
      observedAt: new Date(ACCEPT),
      asOfSession: '2026-12-01',
      source: 'acceptance_reservation_estimate',
    }),
    now: async () => new Date(ACCEPT),
  }, { db: prisma })
}

afterEach(async () => {
  for (const ctx of contexts.splice(0)) {
    const userIds = [ctx.platformOwner.id, ctx.adminUser.id]
    const portfolioIds = [ctx.julianPortfolio.id, ctx.mayaPortfolio.id, ctx.adminPortfolio.id]
    await prisma.botEvaluation.deleteMany({ where: { portfolioId: { in: portfolioIds } } })
    await prisma.executionAudit.deleteMany({ where: { userId: { in: userIds } } })
    await prisma.portfolioCashEntry.deleteMany({ where: { userId: { in: userIds } } })
    await prisma.portfolioCapitalReservation.deleteMany({ where: { userId: { in: userIds } } })
    await prisma.tradeIntentRecord.deleteMany({ where: { userId: { in: userIds } } })
    await prisma.execution.deleteMany({ where: { userId: { in: userIds } } })
    await prisma.personalitySync.deleteMany({ where: { id: { in: [ctx.julianSync.id, ctx.mayaSync.id] } } })
    await prisma.publicProfile.deleteMany({ where: { id: { in: [ctx.julianProfile.id, ctx.mayaProfile.id] } } })
    await prisma.defaultPaperPortfolio.deleteMany({ where: { userId: ctx.adminUser.id } })
    await prisma.bot.deleteMany({ where: { userId: { in: userIds } } })
    await prisma.portfolio.deleteMany({ where: { userId: { in: userIds } } })
    await prisma.user.deleteMany({ where: { id: { in: userIds } } })
    await prisma.simulationObservation.deleteMany({ where: { symbol: ctx.symbol } })
    await prisma.simulationSymbol.deleteMany({ where: { symbol: ctx.symbol } })
  }
})

describe.skipIf(!process.env.DATABASE_URL)('v1.3 unattended Admin -> Julian & Maya internal paper acceptance (real MySQL)', () => {
  it('fails closed on unverified legacy observations, handles policy refusals, and preserves replay/live restrictions', async () => {
    const ctx = await createAdminJulianMayaContext()
    const order = await admitJulianOrder(ctx)

    // 1. Legacy session-close payload (missing complete/sourceVersion/adjustmentBasis/observedAt) must fail closed,
    //    and collectSimulationObservations must never invoke getSessionClose.
    let sessionCloseCalled = false
    const unverifiedEngine = {
      getSessionClose: async () => {
        sessionCloseCalled = true
        throw new Error('getSessionClose must not be called for simulation observations')
      },
      getSimulationObservation: async (ticker, session) => ({
        ticker,
        session,
        open: 112.5,
        close: 113.0,
        timeframe: '1d',
        source: 'alpha-engine/price_bars',
      }),
    }
    const r1 = await collectSimulationObservations({
      db: prisma,
      engine: unverifiedEngine,
      now: async () => new Date(RECEIPT),
    })
    expect(r1.errors.some((e) => e.symbol === ctx.symbol)).toBe(true)
    expect(sessionCloseCalled).toBe(false)

    // 1b. Missing observation (HTTP 404) fails closed cleanly and leaves order queued.
    const missingObsEngine = {
      getSessionClose: async () => {
        sessionCloseCalled = true
        return { ticker: ctx.symbol, session: '2026-12-02', open: 112.5, close: 113.0 }
      },
      getSimulationObservation: async () => {
        const err = new Error('Alpha Engine request failed (404): verified simulation observation unavailable')
        err.statusCode = 404
        throw err
      },
    }
    const r404 = await collectSimulationObservations({
      db: prisma,
      engine: missingObsEngine,
      now: async () => new Date(RECEIPT),
    })
    expect(r404.errors.some((e) => e.symbol === ctx.symbol && /404/.test(e.error))).toBe(true)
    expect(sessionCloseCalled).toBe(false)
    expect((await prisma.execution.findUnique({ where: { id: order.id } })).status).toBe('queued')

    // 2. Upper-bound query returning an earlier session must fail closed.
    const earlierSessionEngine = {
      getSimulationObservation: async (ticker) => ({
        modelVersion: 'daily_session_v1',
        calendarVersion: 'xnys_2020_2028_v1',
        ticker,
        symbol: ticker,
        session: '2026-12-01',
        timeframe: '1d',
        open: '110.000000',
        complete: true,
        source: 'alpha-engine/live_bars/yfinance',
        sourceVersion: 'live_bars_v1:test',
        adjustmentBasis: 'split_dividend_adjusted',
        observedAt: '2026-12-01T21:15:00Z',
      }),
    }
    const r2 = await collectSimulationObservations({
      db: prisma,
      engine: earlierSessionEngine,
      now: async () => new Date(RECEIPT),
    })
    expect(r2.errors.some((e) => e.symbol === ctx.symbol && /mismatch/i.test(e.error))).toBe(true)
    expect(await prisma.simulationObservation.count({ where: { symbol: ctx.symbol } })).toBe(0)
    expect((await prisma.execution.findUnique({ where: { id: order.id } })).status).toBe('queued')

    // 3. Verified opening gap exceeding available buying power refuses cleanly & releases reservation.
    await prisma.portfolio.update({
      where: { id: ctx.julianPortfolio.id },
      data: { cashBalance: 1_050, totalValue: 1_050 },
    })
    const gapEngine = {
      getSimulationObservation: async (ticker, session) => ({
        modelVersion: 'daily_session_v1',
        calendarVersion: 'xnys_2020_2028_v1',
        ticker,
        symbol: ticker,
        session,
        timeframe: '1d',
        open: '120.000000',
        complete: true,
        source: 'alpha-engine/live_bars/yfinance',
        sourceVersion: 'live_bars_v1:gap',
        adjustmentBasis: 'split_dividend_adjusted',
        observedAt: '2026-12-02T21:15:00Z',
      }),
    }
    await collectSimulationObservations({ db: prisma, engine: gapEngine, now: async () => new Date(RECEIPT) })
    await processSimulationPortfolio(ctx.julianPortfolio.id, { db: prisma, now: async () => new Date(PROCESS) })
    expect(await prisma.execution.findUnique({ where: { id: order.id } })).toMatchObject({
      status: 'refused',
      refusalReason: 'insufficient_funds_at_execution',
      filledQuantity: null,
    })
    expect(await prisma.portfolioCashEntry.count({ where: { executionId: order.id } })).toBe(0)
    expect(await prisma.portfolioCapitalReservation.findUnique({ where: { executionId: order.id } })).toMatchObject({
      status: 'released',
    })

    // 4. Replay & external/live execution restrictions remain enforced.
    await expect(admitJulianOrder(ctx, { sourceType: 'AI_REPLAY' })).rejects.toMatchObject({
      code: 'RESEARCH_ISOLATION_REQUIRED',
    })
    await prisma.portfolio.update({
      where: { id: ctx.julianPortfolio.id },
      data: { environment: 'alpaca_live' },
    })
    await expect(admitJulianOrder(ctx)).rejects.toMatchObject({ code: 'PAPER_ONLY' })
    expect(rejectLiveVenueForAcceptance()).toMatchObject({
      rejected: true,
      brokerCalls: 0,
      orderPlaced: false,
      failures: [],
    })
  })

  it('completes Admin <-> Julian (settled + future-only Sync) and Maya (legitimate no-trade evaluation) with accurate Portfolio status', async () => {
    const ctx = await createAdminJulianMayaContext()
    const order = await admitJulianOrder(ctx)

    // Pre-sync historical fill on Julian must NOT be backfilled by future-only Sync.
    await prisma.execution.create({
      data: {
        id: `exe_pre_${randomUUID()}`,
        userId: ctx.platformOwner.id,
        portfolioId: ctx.julianPortfolio.id,
        botId: ctx.julianBot.id,
        ticker: ctx.symbol,
        direction: 'buy',
        quantity: 1,
        price: 95,
        filledQuantity: 1,
        filledPrice: 95,
        commission: 0,
        fees: 0,
        pnl: 0,
        status: 'filled',
        simSession: '2026-12-01',
        filledAt: new Date('2026-12-01T14:30:00Z'),
        createdAt: new Date('2026-12-01T14:30:00Z'),
      },
    })

    // 1. Ingest verified simulation-observation-v1 opening receipt & settle Julian's order atomically.
    const revision = createHash('sha256').update(`${ctx.symbol}|2026-12-02|112.500000`).digest('hex')
    const verifiedEngine = {
      getSimulationObservation: async (ticker, session) => ({
        modelVersion: 'daily_session_v1',
        calendarVersion: 'xnys_2020_2028_v1',
        ticker,
        symbol: ticker,
        session,
        timeframe: '1d',
        open: '112.500000',
        complete: true,
        source: 'alpha-engine/live_bars/yfinance',
        sourceVersion: `live_bars_v1:${revision}`,
        adjustmentBasis: 'split_dividend_adjusted',
        observedAt: '2026-12-02T21:15:00Z',
      }),
    }
    const ingested = await collectSimulationObservations({
      db: prisma,
      engine: verifiedEngine,
      now: async () => new Date(RECEIPT),
    })
    expect(ingested.errors.filter((e) => e.symbol === ctx.symbol)).toEqual([])

    const obs = await prisma.simulationObservation.findUnique({
      where: {
        symbol_session_modelVersion: {
          symbol: ctx.symbol,
          session: '2026-12-02',
          modelVersion: 'daily_session_v1',
        },
      },
    })
    expect(obs).toBeTruthy()

    const jobSummary = await runSimulationProcessingJob({
      db: prisma,
      processPortfolio: (portfolioId, opts) => (
        portfolioId === ctx.julianPortfolio.id
          ? processSimulationPortfolio(portfolioId, { ...opts, now: async () => new Date(PROCESS) })
          : Promise.resolve([])
      ),
    })
    expect(jobSummary.errors).toEqual([])

    const settled = await prisma.execution.findUnique({ where: { id: order.id } })
    expect(settled).toMatchObject({
      status: 'filled',
      filledQuantity: 10,
      filledPrice: 112.5,
      simulationObservationId: obs.id,
      simulationEligibleSession: '2026-12-02',
    })
    const cashEntries = await prisma.portfolioCashEntry.findMany({ where: { executionId: order.id } })
    expect(cashEntries).toHaveLength(1)
    expect(cashEntries[0].amountMicros).toBe(-1_125_000_000n)
    expect(await prisma.executionAudit.count({ where: { executionId: order.id, eventType: 'filled' } })).toBe(1)

    // Pinning check: tampered re-ingestion never overwrites first receipt or settles twice.
    await collectSimulationObservations({
      db: prisma,
      engine: {
        getSimulationObservation: async (ticker, session) => ({
          modelVersion: 'daily_session_v1',
          calendarVersion: 'xnys_2020_2028_v1',
          ticker,
          symbol: ticker,
          session,
          timeframe: '1d',
          open: '199.000000',
          complete: true,
          source: 'alpha-engine/live_bars/yfinance',
          sourceVersion: 'live_bars_v1:tampered',
          adjustmentBasis: 'split_dividend_adjusted',
          observedAt: '2026-12-02T21:55:00Z',
        }),
      },
      now: async () => new Date(PROCESS),
    })
    expect((await prisma.simulationObservation.findUnique({ where: { id: obs.id } })).evidence.price).toBe('112.500000')
    expect(await prisma.portfolioCashEntry.count({ where: { executionId: order.id } })).toBe(1)

    // 2. Maya completes scheduled close check with a legitimate no-trade evaluation (0 fabricated orders).
    await recordBotEvaluation({
      prismaClient: prisma,
      botId: ctx.mayaBot.id,
      portfolioId: ctx.mayaPortfolio.id,
      session: '2026-12-02',
      evaluationKind: EVALUATION_KINDS.SCHEDULED_AI_CLOSE,
      symbolScope: 'UNIVERSE',
      symbolsEvaluated: [ctx.symbol],
      outcome: EVALUATION_OUTCOMES.NO_SIGNAL,
      reasonCode: 'hold_no_signal',
      humanSummary: 'Reviewed curated symbols for 2026-12-02; no qualifying entry met mandate.',
      evaluatedAt: new Date(PROCESS),
    })

    // 3. Future-only Sync queues Julian's settled signal onto Admin's $10,000 paper portfolio (and skips Maya no-trade).
    const syncResults = await simulateSyncedPersonalities({
      session: '2026-12-02',
      db: prisma,
      now: new Date('2026-12-02T22:06:00Z'),
    })
    expect(syncResults.find((r) => r.handle === ctx.julianProfile.handle)).toMatchObject({
      status: 'queued',
      session: '2026-12-02',
      activity: 1,
    })
    expect(syncResults.find((r) => r.handle === ctx.mayaProfile.handle)).toMatchObject({
      status: 'waiting_for_source',
      session: '2026-12-02',
    })

    const adminOrders = await prisma.execution.findMany({
      where: { userId: ctx.adminUser.id, portfolioId: ctx.adminPortfolio.id },
    })
    expect(adminOrders).toHaveLength(1)
    expect(adminOrders[0]).toMatchObject({
      status: 'queued',
      ticker: ctx.symbol,
      direction: 'buy',
      simulationContractVersion: 1,
      filledPrice: null,
      sourceId: `paper-sync:${ctx.julianProfile.id}`,
    })
    expect(adminOrders[0].simulationEligibleAt > adminOrders[0].simulationAcceptedAt).toBe(true)

    // 4. Portfolio Sync API exposes rich status & durable no-trade evaluation to Admin's Portfolio screen.
    const syncService = createPersonalitySyncService({ db: prisma })
    const adminSyncList = await syncService.list(ctx.adminUser.id)
    expect(adminSyncList.find((s) => s.handle === ctx.julianProfile.handle)).toMatchObject({
      broadcasting: true,
      simulationStatus: 'order_queued',
      pendingOrders: 1,
      sourceBotEnabled: true,
    })
    expect(adminSyncList.find((s) => s.handle === ctx.mayaProfile.handle)).toMatchObject({
      broadcasting: true,
      simulationStatus: 'waiting_for_source',
      pendingOrders: 0,
      sourceBotEnabled: true,
      latestEvaluation: {
        session: '2026-12-02',
        outcome: 'no_signal',
        reasonCode: 'hold_no_signal',
        humanSummary: 'Reviewed curated symbols for 2026-12-02; no qualifying entry met mandate.',
      },
    })

    // 5. Verify paused source bot & paused broadcasting states are reported honestly and block future Sync.
    await prisma.bot.update({ where: { id: ctx.mayaBot.id }, data: { enabled: false } })
    const pausedBotList = await syncService.list(ctx.adminUser.id)
    expect(pausedBotList.find((s) => s.handle === ctx.mayaProfile.handle)).toMatchObject({
      simulationStatus: 'source_paused',
      sourceBotEnabled: false,
    })

    await prisma.publicProfile.update({
      where: { id: ctx.julianProfile.id },
      data: { broadcasting: false },
    })
    const pausedBroadcastList = await syncService.list(ctx.adminUser.id)
    expect(pausedBroadcastList.find((s) => s.handle === ctx.julianProfile.handle)).toMatchObject({
      broadcasting: false,
      simulationStatus: 'not_broadcasting',
    })
    const afterPause = await simulateSyncedPersonalities({
      session: '2026-12-02',
      db: prisma,
      now: new Date('2026-12-02T22:07:00Z'),
    })
    expect(afterPause.find((r) => r.handle === ctx.julianProfile.handle)).toMatchObject({
      status: 'not_broadcasting',
    })
  })
})
