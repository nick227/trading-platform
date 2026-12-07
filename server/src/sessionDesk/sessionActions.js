import { reviewThrough } from './runPack.js'
import {
  DeskError, journalInput, ownedSession, packOf, persistReview, sessionInclude, toSnapshot
} from './sessionAccess.js'

export async function openTrade(prisma, userId, sessionId, body) {
  const session = await ownedSession(prisma, userId, sessionId)
  if (!session.planLockedAt || session.lifecycleState === 'STAND_DOWN' || session.lifecycleState === 'AUDITED') {
    throw new DeskError(409, 'New risk is closed')
  }
  if (session.journalTrades.some(trade => !trade.exitedAt)) throw new DeskError(409, 'A journal trade is already open')
  const contractSize = Math.max(1, Math.floor(Number(body.contractSize) || 1))
  await prisma.journalTrade.create({
    data: {
      sessionId: session.id,
      playbookId: session.activePlaybookId,
      direction: body.direction,
      entryPrice: String(body.entryPrice),
      stopPrice: String(body.stopPrice),
      targetPrice: String(body.targetPrice),
      contractSize,
      enteredAt: session.cursorTimestamp ?? new Date()
    }
  })
  await prisma.sessionDeskSession.update({ where: { id: session.id }, data: { lifecycleState: 'ACTIVE_TRADE' } })
  return toSnapshot(await ownedSession(prisma, userId, sessionId))
}

export async function closeTrade(prisma, userId, sessionId, tradeId, body) {
  const session = await ownedSession(prisma, userId, sessionId)
  const trade = session.journalTrades.find(item => item.id === tradeId)
  if (!trade || trade.exitedAt) throw new DeskError(404, 'Open journal trade not found')
  const latest = [...session.gateEvaluations].sort((a, b) => a.barTimestamp - b.barTimestamp).at(-1)
  if (body.outcomeCategory === 'PROCESS_WIN' && latest?.overallStatus !== 'PASS') {
    throw new DeskError(409, 'A process win needs all four gates')
  }
  if (body.outcomeCategory === 'RULE_VIOLATION' && !body.violationTag) throw new DeskError(400, 'A rule violation needs a tag')
  await prisma.journalTrade.update({
    where: { id: trade.id },
    data: {
      exitPrice: String(body.exitPrice),
      realizedR: String(body.realizedR),
      outcomeCategory: body.outcomeCategory,
      violationTag: body.violationTag ?? null,
      exitedAt: session.cursorTimestamp ?? new Date()
    }
  })
  const current = await ownedSession(prisma, userId, sessionId)
  if (current.cursorTimestamp && current.planLockedAt) {
    const result = reviewThrough(
      packOf(current.replayPack),
      journalInput(current),
      current.budgetProfile,
      current.planLockedAt.toISOString(),
      current.cursorTimestamp.toISOString()
    )
    await persistReview(prisma, current, result, current.cursorTimestamp.toISOString())
  }
  return toSnapshot(await ownedSession(prisma, userId, sessionId))
}

export async function setStandDown(prisma, userId, sessionId, action) {
  const session = await ownedSession(prisma, userId, sessionId)
  if (action === 'audit') {
    if (session.lifecycleState === 'PRE_MARKET_LOCK') throw new DeskError(409, 'Lock the plan first')
    const updated = await prisma.sessionDeskSession.update({
      where: { id: session.id },
      data: { lifecycleState: 'AUDITED' },
      include: sessionInclude
    })
    return toSnapshot(updated)
  }
  if (session.standDownReason) throw new DeskError(409, 'Session is already stood down')
  const updated = await prisma.sessionDeskSession.update({
    where: { id: session.id },
    data: { lifecycleState: 'STAND_DOWN', standDownReason: 'MANUAL' },
    include: sessionInclude
  })
  return toSnapshot(updated)
}

export async function readAudit(prisma, userId, sessionId) {
  const session = await ownedSession(prisma, userId, sessionId)
  const view = toSnapshot(session)
  return {
    sessionId: session.id,
    lifecycleState: session.lifecycleState,
    standDownReason: session.standDownReason,
    adherenceStatus: session.adherenceStatus ?? null,
    guardrails: view.guardrails,
    gates: [...session.gateEvaluations].sort((a, b) => a.barTimestamp - b.barTimestamp).map(gate => ({
      barTimestamp: gate.barTimestamp.toISOString(),
      cadence: gate.cadence,
      regime: gate.regimeAligned,
      location: gate.inTargetLocation,
      participation: gate.participationPassed,
      flow: gate.flowConfirmed,
      overallStatus: gate.overallStatus,
      blockReason: gate.blockReason
    })),
    journal: session.journalTrades.map(trade => ({
      id: trade.id,
      direction: trade.direction,
      entryPrice: Number(trade.entryPrice),
      exitPrice: trade.exitPrice == null ? null : Number(trade.exitPrice),
      contractSize: trade.contractSize ?? 1,
      outcomeCategory: trade.outcomeCategory,
      violationTag: trade.violationTag,
      realizedR: trade.realizedR == null ? null : Number(trade.realizedR)
    })),
    skipped: session.skippedSetups.map(skip => ({
      candidatePlaybook: skip.candidatePlaybook,
      blockedByGate: skip.blockedByGate,
      hypotheticalR: skip.hypotheticalR == null ? null : Number(skip.hypotheticalR),
      hypothetical: true
    })),
    adherenceScorecard: await adherenceScorecard(prisma, userId)
  }
}

async function adherenceScorecard(prisma, userId) {
  const rows = await prisma.sessionDeskSession.findMany({
    where: {
      budgetProfile: { userId },
      adherenceStatus: { not: null },
      lifecycleState: { in: ['STAND_DOWN', 'AUDITED'] }
    },
    select: { adherenceStatus: true }
  })
  const sampleSize = rows.length
  if (!sampleSize) {
    return { sampleSize: 0, followedPct: null, skippedCount: 0, overrideCount: 0 }
  }
  let followed = 0
  let skippedCount = 0
  let overrideCount = 0
  for (const row of rows) {
    if (row.adherenceStatus === 'FOLLOWED_PLAN') followed += 1
    else if (row.adherenceStatus === 'SKIPPED_GATE') skippedCount += 1
    else if (row.adherenceStatus === 'RULE_OVERRIDE') overrideCount += 1
  }
  return {
    sampleSize,
    followedPct: Math.round((followed / sampleSize) * 100),
    skippedCount,
    overrideCount
  }
}

export async function readSnapshot(prisma, userId, sessionId) {
  return toSnapshot(await ownedSession(prisma, userId, sessionId))
}

const ADHERENCE = new Set(['FOLLOWED_PLAN', 'SKIPPED_GATE', 'RULE_OVERRIDE'])

export async function setAdherence(prisma, userId, sessionId, status) {
  const session = await ownedSession(prisma, userId, sessionId)
  if (session.lifecycleState === 'AUDITED') throw new DeskError(409, 'Session is already audited')
  if (status != null && !ADHERENCE.has(status)) throw new DeskError(400, 'Unknown adherence status')
  const updated = await prisma.sessionDeskSession.update({
    where: { id: session.id },
    data: { adherenceStatus: status ?? null },
    include: sessionInclude
  })
  return toSnapshot(updated)
}
