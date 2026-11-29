import prisma from '../loaders/prisma.js'
import { STRATEGY_ID } from '../services/ai/strategies/catalystMomentumStrategy.js'
import { getOrCreateCanonicalAiBot } from '../services/ai/aiBotService.js'
import { getOrCreatePlatformAiStockTrader } from '../services/ai/aiStockTraderBotService.js'
import { AI_STOCK_TRADER_PLATFORM_BOT_ID } from '../services/ai/strategies/aiStockTraderStrategy.js'
import { readFlagshipAiBetaReadiness } from '../services/ai/flagshipBetaReadiness.js'
import { runAiStrategyDailyJob } from '../jobs/aiStrategyDailyJob.js'
import { runAiStrategyMarketOpenJob } from '../jobs/aiStrategyMarketOpenJob.js'
import { runStockTraderDailyJob } from '../jobs/aiStockTraderDailyJob.js'
import { runStockTraderMarketOpenJob } from '../jobs/aiStockTraderMarketOpenJob.js'
import { configurePersonalAiTrader, runPersonalAiTraderCycle, settlePersonalAiTraderPaperOrders, personalAiBotIdForUser } from '../services/ai/personalAiTraderService.js'
import {
  SESSION, NEXT_SESSION, POST_CLOSE, NEXT_OPEN,
  acceptanceEnv, acceptanceProvider, emptyEvidenceRegistry, sessionEngine
} from './paperAcceptanceFixtures.js'
import { rejectLiveVenueForAcceptance } from './liveVenueAcceptance.js'

const STALE_END = '2026-11-23'

export function paperAcceptanceGate(env = process.env) {
  const dedicated = env.AI_PAPER_ACCEPTANCE_DATABASE_URL || ''
  if (!dedicated.startsWith('mysql://')) {
    return {
      run: false,
      reason: 'not_opted_in',
      message: 'Set AI_PAPER_ACCEPTANCE_DATABASE_URL to an isolated MySQL URL equal to DATABASE_URL.'
    }
  }
  if (dedicated !== env.DATABASE_URL) {
    return {
      run: false,
      reason: 'mismatch',
      message: 'AI_PAPER_ACCEPTANCE_DATABASE_URL must equal DATABASE_URL. Prisma uses DATABASE_URL.'
    }
  }
  return { run: true, reason: 'opted_in', message: 'Running paper-mode acceptance against the opted-in database.' }
}

async function claimCount(botId, since) {
  return prisma.botEvent.count({
    where: {
      botId,
      createdAt: { gte: since },
      OR: [{ id: { startsWith: 'req_ai_' } }, { id: { startsWith: 'req_stock_' } }]
    }
  })
}

async function queuedOrders(botId, since) {
  return prisma.execution.findMany({
    where: { botId, status: 'queued', simSession: NEXT_SESSION, createdAt: { gte: since } },
    select: { id: true, simSession: true }
  })
}

async function walkBot({ name, botId, since, provider, staleRun, freshRun, fillRun }) {
  const failures = []
  const before = provider.calls.length
  const stale = await staleRun()
  const staleReason = stale.reason || stale.skipReason || null
  if (provider.calls.length !== before) failures.push('stale feed called the provider')
  if (!stale.skipped || !staleReason) failures.push('stale feed did not skip')
  const callsBefore = provider.calls.length
  const claimsBefore = await claimCount(botId, since)
  await freshRun()
  const callsAfter = provider.calls.length
  const claimsAfter = await claimCount(botId, since)
  const queued = await queuedOrders(botId, since)
  if (callsAfter <= callsBefore) failures.push('fresh run made no provider call')
  if (claimsAfter - claimsBefore !== 1) failures.push(`research claims created: ${claimsAfter - claimsBefore}`)
  if (queued.length !== 1) failures.push(`queued next-session orders: ${queued.length}`)
  await freshRun()
  const queuedAgain = await queuedOrders(botId, since)
  const claimsAgain = await claimCount(botId, since)
  if (provider.calls.length !== callsAfter) failures.push('second run called the provider')
  if (queuedAgain.length !== queued.length) failures.push('second run created another order')
  if (claimsAgain !== claimsAfter) failures.push('second run created another research claim')
  await fillRun()
  const filled = await prisma.execution.count({
    where: { botId, simSession: NEXT_SESSION, status: 'filled', createdAt: { gte: since } }
  })
  if (filled !== 1) failures.push(`filled orders: ${filled}`)
  return { name, botId, staleReason, providerCalls: callsAfter - callsBefore, queued: queued.length, filled, failures }
}

export async function runPaperModeAcceptance() {
  const env = acceptanceEnv()
  const since = new Date()
  const evidence = emptyEvidenceRegistry()
  const staleEngine = sessionEngine(STALE_END)
  const freshEngine = sessionEngine(SESSION)
  const momentumProvider = acceptanceProvider()
  const flagshipProvider = acceptanceProvider()
  const personalProvider = acceptanceProvider()
  const userId = `usr_acc_${Date.now()}`
  let flagshipEnabled = false
  const bots = []

  await prisma.botTemplate.upsert({
    where: { id: STRATEGY_ID },
    update: {},
    create: {
      id: STRATEGY_ID,
      name: 'AI Momentum & Technical Breakout',
      description: 'Paper acceptance fixture',
      botType: 'strategy_based',
      config: {},
      rules: []
    }
  })
  const momentum = await getOrCreateCanonicalAiBot({ prismaClient: prisma })
  const flagship = await getOrCreatePlatformAiStockTrader({ prismaClient: prisma })
  flagshipEnabled = flagship.bot.enabled === true
  await prisma.bot.update({ where: { id: flagship.bot.id }, data: { enabled: true } })
  await prisma.user.create({
    data: { id: userId, email: `${userId}@acceptance.test`, fullName: 'Paper Acceptance', passwordHash: 'not-a-login' }
  })
  await configurePersonalAiTrader(userId, {
    riskProfile: 'balanced', sectors: ['Technology'], approvalMode: 'autopilot', enabled: true
  }, { prismaClient: prisma, env })

  const readiness = await readFlagshipAiBetaReadiness({
    prismaClient: prisma, engine: freshEngine, env, now: POST_CLOSE
  })
  const liveVenue = rejectLiveVenueForAcceptance()
  const personalBotId = personalAiBotIdForUser(userId)
  const inFlight = await prisma.execution.count({
    where: {
      botId: { in: [momentum.bot.id, flagship.bot.id] },
      status: { in: ['queued', 'processing', 'submitted', 'partially_filled', 'needs_reconciliation'] }
    }
  })
  try {
    if (inFlight > 0) {
      throw new Error('Platform bots already have open paper orders. Use an isolated database.')
    }
    bots.push(await walkBot({
      name: 'momentum', botId: momentum.bot.id, since, provider: momentumProvider,
      staleRun: () => runAiStrategyDailyJob({
        now: POST_CLOSE, syncEvidence: false, prismaClient: prisma, engine: staleEngine, suppliedProvider: momentumProvider
      }),
      freshRun: () => runAiStrategyDailyJob({
        session: SESSION, now: POST_CLOSE, syncEvidence: false, prismaClient: prisma,
        engine: freshEngine, suppliedProvider: momentumProvider
      }),
      fillRun: () => runAiStrategyMarketOpenJob({ now: NEXT_OPEN, prismaClient: prisma, engine: freshEngine })
    }))
    bots.push(await walkBot({
      name: 'flagship', botId: AI_STOCK_TRADER_PLATFORM_BOT_ID, since, provider: flagshipProvider,
      staleRun: () => runStockTraderDailyJob({
        env, now: POST_CLOSE, prismaClient: prisma, engine: staleEngine, provider: flagshipProvider,
        externalEvidenceRegistry: evidence, discoveryPromoter: async () => ({ promoted: [], deferred: [] })
      }),
      freshRun: () => runStockTraderDailyJob({
        env, now: POST_CLOSE, session: SESSION, prismaClient: prisma, engine: freshEngine, provider: flagshipProvider,
        externalEvidenceRegistry: evidence, discoveryPromoter: async () => ({ promoted: [], deferred: [] })
      }),
      fillRun: () => runStockTraderMarketOpenJob({ env, now: NEXT_OPEN, prismaClient: prisma, engine: freshEngine })
    }))
    bots.push(await walkBot({
      name: 'personal', botId: personalBotId, since, provider: personalProvider,
      staleRun: () => runPersonalAiTraderCycle(userId, {
        env, now: POST_CLOSE, prismaClient: prisma, engine: staleEngine, provider: personalProvider, externalEvidenceRegistry: evidence
      }),
      freshRun: () => runPersonalAiTraderCycle(userId, {
        env, now: POST_CLOSE, session: SESSION, prismaClient: prisma, engine: freshEngine,
        provider: personalProvider, externalEvidenceRegistry: evidence
      }),
      fillRun: () => settlePersonalAiTraderPaperOrders(userId, {
        currentSession: NEXT_SESSION, prismaClient: prisma, engine: freshEngine
      })
    }))
  } finally {
    const botIds = [momentum.bot.id, AI_STOCK_TRADER_PLATFORM_BOT_ID, personalBotId]
    await prisma.executionAudit.deleteMany({ where: { execution: { botId: { in: botIds }, createdAt: { gte: since } } } }).catch(() => {})
    await prisma.execution.deleteMany({ where: { botId: { in: botIds }, createdAt: { gte: since } } }).catch(() => {})
    await prisma.botEvent.deleteMany({ where: { botId: { in: botIds }, createdAt: { gte: since } } }).catch(() => {})
    await prisma.aiUsageCall.deleteMany({ where: { botId: { in: botIds }, createdAt: { gte: since } } }).catch(() => {})
    await prisma.bot.update({ where: { id: flagship.bot.id }, data: { enabled: flagshipEnabled } }).catch(() => {})
    await prisma.bot.deleteMany({ where: { id: personalBotId } }).catch(() => {})
    await prisma.defaultPaperPortfolio.deleteMany({ where: { userId } }).catch(() => {})
    await prisma.portfolio.deleteMany({ where: { userId } }).catch(() => {})
    await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {})
  }

  const failures = [
    ...liveVenue.failures.map(failure => `live venue: ${failure}`),
    ...bots.flatMap(bot => bot.failures.map(failure => `${bot.name}: ${failure}`))
  ]
  return {
    ok: failures.length === 0,
    attestationForced: false,
    session: SESSION,
    nextSession: NEXT_SESSION,
    liveVenue,
    readiness: {
      status: readiness.status,
      readyToEnable: readiness.readyToEnable,
      blockers: readiness.blockers
    },
    bots,
    failures
  }
}
