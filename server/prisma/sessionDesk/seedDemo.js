import { replayPacks, packBySlug } from '../../src/sessionDesk/packFixtures.js'
import { demoSessionSpecs, DEMO_SESSION_IDS } from '../../src/sessionDesk/demoSessions.js'
import { seedBase } from './seedBase.js'

function money(levels) {
  return {
    zoneLow: String(levels.zoneLow),
    zoneHigh: String(levels.zoneHigh),
    hardInvalidation: String(levels.hardInvalidation),
    vah: String(levels.vah),
    poc: String(levels.poc),
    val: String(levels.val),
    gammaFlip: levels.gammaFlip == null ? null : String(levels.gammaFlip),
    callWall: levels.callWall == null ? null : String(levels.callWall),
    putWall: levels.putWall == null ? null : String(levels.putWall)
  }
}

export async function clearDemoSessions(prisma) {
  await prisma.skippedSetup.deleteMany({ where: { sessionId: { in: [...DEMO_SESSION_IDS] } } })
  await prisma.journalTrade.deleteMany({ where: { sessionId: { in: [...DEMO_SESSION_IDS] } } })
  await prisma.gateEvaluation.deleteMany({ where: { sessionId: { in: [...DEMO_SESSION_IDS] } } })
  await prisma.sessionDeskSession.deleteMany({ where: { id: { in: [...DEMO_SESSION_IDS] } } })
}

export async function seedDemo(prisma) {
  await seedBase(prisma)

  for (const pack of replayPacks) {
    const data = {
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
    await prisma.replayPack.upsert({
      where: { id: pack.id },
      update: data,
      create: { id: pack.id, ...data }
    })
  }

  await clearDemoSessions(prisma)

  for (const spec of demoSessionSpecs) {
    const pack = packBySlug(spec.packSlug)
    await prisma.sessionDeskSession.create({
      data: {
        id: spec.id,
        budgetProfileId: spec.budgetProfileId,
        replayPackId: pack.id,
        sessionDate: new Date(spec.sessionDate),
        lifecycleState: spec.lifecycleState,
        standDownReason: spec.standDownReason,
        structureState: pack.structureState,
        volatilityState: pack.volatilityState,
        activePlaybookId: pack.activePlaybookId,
        suppressedJson: pack.suppressedPlaybooks,
        ...money(pack.levels),
        gexCalculationType: pack.calculationType,
        consecutiveLosses: spec.consecutiveLosses,
        planLockedAt: new Date(spec.planLockedAt),
        gateEvaluations: {
          create: spec.gates.map(gate => ({ ...gate, barTimestamp: new Date(gate.barTimestamp) }))
        },
        journalTrades: {
          create: spec.journal.map(trade => ({
            ...trade,
            playbookId: pack.activePlaybookId,
            enteredAt: new Date(trade.enteredAt),
            exitedAt: trade.exitedAt ? new Date(trade.exitedAt) : null
          }))
        },
        skippedSetups: {
          create: spec.skipped.map(skip => ({ ...skip, timestamp: new Date(skip.timestamp) }))
        }
      }
    })
  }
}
