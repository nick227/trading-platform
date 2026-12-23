import { budgetProfiles, demoSessionSpecs } from './demoSessions.js'
import { replayPacks } from './packFixtures.js'
import { canonicalFromPack } from './replayPackAdapter.js'
import { evaluateMorningBrief } from './morningBrief.js'
import { reviewThrough } from './runPack.js'
import {
  DeskError, journalInput, levelsOf, ownedSession, packOf, persistReview, sessionInclude, toSnapshot
} from './sessionAccess.js'

export { DeskError }

function packRow(pack) {
  return {
    slug: pack.slug,
    title: pack.title,
    symbol: pack.symbol,
    structureState: pack.structureState,
    volatilityState: pack.volatilityState,
    calculationType: pack.calculationType,
    isProxy: pack.isProxy,
    isReplay: pack.isReplay,
    levelsJson: pack.levels,
    barsJson: pack.bars,
    footprintsJson: pack.footprints
  }
}

function journalRows(script, playbookId) {
  return (script?.journal ?? []).map(trade => ({
    playbookId,
    direction: trade.direction,
    entryPrice: trade.entryPrice,
    stopPrice: trade.stopPrice,
    targetPrice: trade.targetPrice,
    exitPrice: trade.exitPrice,
    realizedR: trade.realizedR,
    outcomeCategory: trade.outcomeCategory,
    violationTag: trade.violationTag,
    enteredAt: new Date(trade.enteredAt),
    exitedAt: trade.exitedAt ? new Date(trade.exitedAt) : null
  }))
}

export async function bootstrap(prisma, userId) {
  await ensureBudgets(prisma, userId)
  await ensurePacks(prisma)
  const budgets = await prisma.sessionBudgetProfile.findMany({ where: { userId }, orderBy: { name: 'asc' } })
  const packs = await prisma.replayPack.findMany({ orderBy: { slug: 'asc' } })
  const sessions = await prisma.sessionDeskSession.findMany({
    where: { budgetProfile: { userId } },
    include: {
      replayPack: true,
      _count: { select: { journalTrades: true } }
    },
    orderBy: { sessionDate: 'desc' }
  })
  return {
    budgets: budgets.map(budget => ({
      id: budget.id,
      name: budget.name,
      maxConsecutiveLosses: budget.maxConsecutiveLosses,
      sessionDurationMinutes: budget.sessionDurationMinutes,
      minFiveMinVolume: budget.minFiveMinVolume,
      isMicroHabitMode: budget.isMicroHabitMode
    })),
    packs: packs.map(pack => ({
      id: pack.id,
      slug: pack.slug,
      title: pack.title,
      symbol: pack.symbol,
      structureState: pack.structureState,
      volatilityState: pack.volatilityState,
      isReplay: pack.isReplay,
      isProxy: pack.isProxy
    })),
    sessions: sessions.map(session => ({
      id: session.id,
      packSlug: session.replayPack.slug,
      title: session.replayPack.title,
      symbol: session.replayPack.symbol,
      activePlaybookId: session.activePlaybookId,
      lifecycleState: session.lifecycleState,
      isReplay: session.replayPack.isReplay,
      tradeCount: session._count?.journalTrades ?? 0,
      sessionDate: session.sessionDate instanceof Date
        ? session.sessionDate.toISOString().slice(0, 10)
        : String(session.sessionDate).slice(0, 10)
    }))
  }
}

export async function ensureBudgets(prisma, userId) {
  const existing = await prisma.sessionBudgetProfile.count({ where: { userId } })
  if (existing) return
  await prisma.sessionBudgetProfile.createMany({
    data: budgetProfiles.map(profile => ({
      userId,
      name: profile.name,
      profileKind: profile.profileKind,
      startingBalance: profile.startingBalance,
      maxDrawdownLimit: profile.maxDrawdownLimit,
      dailyLossLimit: profile.dailyLossLimit,
      maxConsecutiveLosses: profile.maxConsecutiveLosses,
      sessionDurationMinutes: profile.sessionDurationMinutes,
      minFiveMinVolume: profile.minFiveMinVolume,
      isMicroHabitMode: profile.isMicroHabitMode
    }))
  })
}

export async function ensurePacks(prisma) {
  const existing = await prisma.replayPack.count()
  if (existing) return
  for (const pack of replayPacks) {
    await prisma.replayPack.create({ data: { id: pack.id, ...packRow(pack) } })
  }
}

export async function createSession(prisma, userId, { budgetProfileId, replayPackId }) {
  const budget = await prisma.sessionBudgetProfile.findUnique({ where: { id: budgetProfileId } })
  if (!budget || budget.userId !== userId) throw new DeskError(404, 'Session budget not found')
  const row = await prisma.replayPack.findUnique({ where: { id: replayPackId } })
  if (!row) throw new DeskError(404, 'Replay pack not found')
  const pack = packOf(row)
  const brief = evaluateMorningBrief({
    structureState: pack.structureState,
    volatilityState: pack.volatilityState,
    levels: pack.levels,
    gex: canonicalFromPack(pack).gex
  })
  const script = demoSessionSpecs.find(spec => spec.packSlug === row.slug)
  const session = await prisma.sessionDeskSession.create({
    data: {
      budgetProfileId,
      replayPackId: row.id,
      sessionDate: new Date(script?.sessionDate ?? Date.now()),
      lifecycleState: 'PRE_MARKET_LOCK',
      structureState: pack.structureState,
      volatilityState: pack.volatilityState,
      activePlaybookId: brief.activePlaybookId,
      suppressedJson: brief.suppressedPlaybooks,
      ...levelsOf(pack.levels),
      gexCalculationType: 'naive',
      journalTrades: { create: journalRows(script, brief.activePlaybookId) }
    },
    include: sessionInclude
  })
  return toSnapshot(session)
}

export async function lockPlan(prisma, userId, sessionId) {
  const session = await ownedSession(prisma, userId, sessionId)
  if (session.lifecycleState !== 'PRE_MARKET_LOCK') throw new DeskError(409, 'Plan is already locked')
  const script = demoSessionSpecs.find(spec => spec.packSlug === session.replayPack.slug)
  const updated = await prisma.sessionDeskSession.update({
    where: { id: session.id },
    data: {
      lifecycleState: 'WAITING_FOR_ZONE',
      planLockedAt: new Date(script?.planLockedAt ?? Date.now())
    },
    include: sessionInclude
  })
  return toSnapshot(updated)
}

export async function stepBar(prisma, userId, sessionId) {
  const session = await ownedSession(prisma, userId, sessionId)
  if (!session.planLockedAt) throw new DeskError(409, 'Lock the plan first')
  if (session.lifecycleState === 'AUDITED') throw new DeskError(409, 'Session is already audited')
  const pack = packOf(session.replayPack)
  const cursor = session.cursorTimestamp ? session.cursorTimestamp.toISOString() : null
  const next = pack.bars.find(bar => !cursor || bar.timestamp > cursor)
  if (!next) throw new DeskError(409, 'Replay is finished')
  const result = reviewThrough(pack, journalInput(session), session.budgetProfile, session.planLockedAt.toISOString(), next.timestamp)
  await persistReview(prisma, session, result, next.timestamp)
  return toSnapshot(await ownedSession(prisma, userId, sessionId))
}
