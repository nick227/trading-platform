import { auditDeskFixtures } from '../../src/sessionDesk/auditFixtures.js'
import { replayPacks } from '../../src/sessionDesk/packFixtures.js'
import { budgetProfiles, demoSessionSpecs } from '../../src/sessionDesk/demoSessions.js'
import { checkpointFromSpec, runPack } from '../../src/sessionDesk/runPack.js'
import { clearDemoSessions, seedDemo } from './seedDemo.js'

function packFromRow(row) {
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

export async function resetDemo(prisma) {
  await clearDemoSessions(prisma)
  await seedDemo(prisma)
}

export async function verifyDesk(prisma) {
  const errors = auditDeskFixtures()
  const packs = await prisma.replayPack.findMany({ orderBy: { slug: 'asc' } })
  const sessions = await prisma.sessionDeskSession.findMany()
  const bySlug = new Map(packs.map(pack => [pack.slug, pack]))

  for (const fixture of replayPacks) {
    const row = bySlug.get(fixture.slug)
    if (!row) {
      errors.push(`missing pack ${fixture.slug}`)
      continue
    }
    if (row.isReplay !== true || row.calculationType !== 'naive' || row.isProxy !== false) {
      errors.push(`${fixture.slug} provenance`)
    }
    if (row.structureState !== fixture.structureState || row.volatilityState !== fixture.volatilityState) {
      errors.push(`${fixture.slug} state`)
    }
  }

  const byId = new Map(sessions.map(session => [session.id, session]))
  for (const spec of demoSessionSpecs) {
    const row = byId.get(spec.id)
    if (!row) {
      errors.push(`missing session ${spec.id}`)
      continue
    }
    if (row.lifecycleState !== spec.lifecycleState) errors.push(`${spec.id} lifecycle`)
    if ((row.standDownReason ?? null) !== spec.standDownReason) errors.push(`${spec.id} stand-down`)
    const fixture = replayPacks.find(item => item.slug === spec.packSlug)
    if (row.activePlaybookId !== fixture.activePlaybookId) errors.push(`${spec.id} playbook`)

    const stored = packFromRow(bySlug.get(spec.packSlug))
    const trades = await prisma.journalTrade.findMany({
      where: { sessionId: spec.id },
      orderBy: { exitedAt: 'asc' }
    })
    const journal = trades.map(trade => ({
      outcomeCategory: trade.outcomeCategory,
      exitedAt: trade.exitedAt.toISOString(),
      violationTag: trade.violationTag
    }))
    const budget = budgetProfiles.find(profile => profile.id === spec.budgetProfileId)
    const input = { pack: stored, journal, budget, planLockedAt: spec.planLockedAt }
    const first = runPack(input)
    const second = runPack(input)
    if (JSON.stringify(first) !== JSON.stringify(second)) errors.push(`${spec.packSlug} double-run`)
    const expected = checkpointFromSpec(fixture, spec)
    if (JSON.stringify(first) !== JSON.stringify(expected)) errors.push(`${spec.packSlug} checkpoint`)
  }

  if (errors.length > 0) {
    for (const error of errors) console.error(`[session-desk] ${error}`)
    throw new Error(`session desk verify failed (${errors.length})`)
  }
}
