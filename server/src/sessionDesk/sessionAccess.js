import { buildSnapshot, lifecycleAfterStep } from './snapshot.js'

export class DeskError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export const sessionInclude = {
  budgetProfile: true,
  replayPack: true,
  gateEvaluations: true,
  journalTrades: true,
  skippedSetups: true
}

export function packOf(row) {
  return {
    slug: row.slug,
    symbol: row.symbol,
    structureState: row.structureState,
    volatilityState: row.volatilityState,
    calculationType: row.calculationType,
    isProxy: row.isProxy,
    isReplay: row.isReplay,
    levels: row.levelsJson,
    bars: row.barsJson,
    footprints: row.footprintsJson
  }
}

function levelsOf(levels) {
  const text = value => (value == null ? null : String(value))
  return {
    zoneLow: text(levels.zoneLow),
    zoneHigh: text(levels.zoneHigh),
    hardInvalidation: text(levels.hardInvalidation),
    vah: text(levels.vah),
    poc: text(levels.poc),
    val: text(levels.val),
    gammaFlip: text(levels.gammaFlip),
    callWall: text(levels.callWall),
    putWall: text(levels.putWall)
  }
}

export { levelsOf }

export async function ownedSession(prisma, userId, sessionId) {
  const session = await prisma.sessionDeskSession.findUnique({ where: { id: sessionId }, include: sessionInclude })
  if (!session || session.budgetProfile.userId !== userId) throw new DeskError(404, 'Session not found')
  return session
}

export function toSnapshot(session) {
  return buildSnapshot(session, packOf(session.replayPack))
}

export function journalInput(session) {
  return session.journalTrades.map(trade => ({
    outcomeCategory: trade.outcomeCategory,
    exitedAt: trade.exitedAt ? trade.exitedAt.toISOString() : null,
    violationTag: trade.violationTag
  }))
}

export async function persistReview(prisma, session, result, cursorTimestamp) {
  await prisma.gateEvaluation.deleteMany({ where: { sessionId: session.id } })
  await prisma.skippedSetup.deleteMany({ where: { sessionId: session.id } })
  if (result.gates.length) {
    await prisma.gateEvaluation.createMany({
      data: result.gates.map(gate => ({
        sessionId: session.id,
        barTimestamp: new Date(gate.barTimestamp),
        cadence: gate.cadence,
        regimeAligned: gate.regimeAligned,
        inTargetLocation: gate.inTargetLocation,
        participationPassed: gate.participationPassed,
        flowConfirmed: gate.flowConfirmed,
        overallStatus: gate.overallStatus,
        blockReason: gate.blockReason
      }))
    })
  }
  if (result.skipped.length) {
    await prisma.skippedSetup.createMany({
      data: result.skipped.map(skip => ({
        sessionId: session.id,
        timestamp: new Date(skip.timestamp),
        candidatePlaybook: skip.candidatePlaybook,
        blockedByGate: skip.blockedByGate,
        referencePrice: skip.referencePrice,
        hypotheticalR: skip.hypotheticalR
      }))
    })
  }
  const openTrade = session.journalTrades.some(trade => !trade.exitedAt)
  await prisma.sessionDeskSession.update({
    where: { id: session.id },
    data: {
      cursorTimestamp: new Date(cursorTimestamp),
      consecutiveLosses: result.consecutiveLosses,
      standDownReason: result.standDownReason,
      lifecycleState: lifecycleAfterStep({
        standDownReason: result.standDownReason,
        gate: result.gates.at(-1) ?? null,
        openTrade
      })
    }
  })
}
