import { auditDeskFixtures } from '../../src/sessionDesk/auditFixtures.js'
import { replayPacks } from '../../src/sessionDesk/packFixtures.js'
import { demoSessionSpecs } from '../../src/sessionDesk/demoSessions.js'
import { clearDemoSessions, seedDemo } from './seedDemo.js'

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
    const pack = replayPacks.find(item => item.slug === spec.packSlug)
    if (row.activePlaybookId !== pack.activePlaybookId) errors.push(`${spec.id} playbook`)
  }

  if (errors.length > 0) {
    for (const error of errors) console.error(`[session-desk] ${error}`)
    throw new Error(`session desk verify failed (${errors.length})`)
  }
}
