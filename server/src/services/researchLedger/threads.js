/**
 * Challenge threads: a challenge (the challenger's question entry linked `challenges` to another
 * agent's thesis), the thesis it targets, and the target's replies (`response` entries linked
 * `responds` to the challenge). One read path for the runner, profiles and the homepage.
 */
import prisma from '../../loaders/prisma.js'

async function latestBodies(prismaClient, entries) {
  const out = new Map()
  for (const e of entries) {
    const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: e.currentRevision } })
    out.set(e.id, rev?.body ?? {})
  }
  return out
}

export async function challengeThreads({ ownerKind = 'platform_agent', targetOwnerId = null, challengerOwnerId = null, limit = 20 } = {},
  { prismaClient = prisma } = {}) {
  const links = await prismaClient.researchLedgerLink.findMany({
    where: { relation: 'challenges', ownerKind, ...(challengerOwnerId ? { ownerId: challengerOwnerId } : {}) },
    orderBy: { createdAt: 'desc' }, take: 200
  })
  if (!links.length) return []
  const ids = [...new Set(links.flatMap(l => [l.fromEntryId, l.toEntryId]).filter(Boolean))]
  const entries = await prismaClient.researchLedgerEntry.findMany({ where: { id: { in: ids } } })
  const byId = new Map(entries.map(e => [e.id, e]))
  const relevant = links.filter(l => {
    const target = byId.get(l.toEntryId)
    return target && byId.get(l.fromEntryId) && (!targetOwnerId || target.ownerId === targetOwnerId)
  }).slice(0, limit)
  if (!relevant.length) return []

  const challengeIds = relevant.map(l => l.fromEntryId)
  const replyLinks = await prismaClient.researchLedgerLink.findMany({ where: { relation: 'responds', toEntryId: { in: challengeIds } }, take: 400 })
  const replies = replyLinks.length
    ? await prismaClient.researchLedgerEntry.findMany({ where: { id: { in: replyLinks.map(l => l.fromEntryId) } } })
    : []
  const bodies = await latestBodies(prismaClient, [...relevant.map(l => byId.get(l.fromEntryId)), ...relevant.map(l => byId.get(l.toEntryId)), ...replies])

  return relevant.map(l => {
    const challenge = byId.get(l.fromEntryId)
    const target = byId.get(l.toEntryId)
    const cb = bodies.get(challenge.id) ?? {}
    const tb = bodies.get(target.id) ?? {}
    const threadReplies = replyLinks.filter(r => r.toEntryId === challenge.id)
      .map(r => replies.find(x => x.id === r.fromEntryId)).filter(Boolean)
      .sort((a, b) => a.openedSession.localeCompare(b.openedSession))
      .map(r => {
        const rb = bodies.get(r.id) ?? {}
        return { id: r.id, by: r.ownerId, session: r.openedSession, stance: rb.stance, response: rb.response, thesisAction: rb.thesisAction }
      })
    return {
      challengeId: challenge.id,
      challenger: challenge.ownerId,
      session: challenge.openedSession,
      title: challenge.title,
      argument: cb.question ?? l.note ?? null,
      withdrawIf: typeof cb.whyItMatters === 'string' ? cb.whyItMatters.replace(/^Would withdraw if:\s*/i, '') : null,
      status: challenge.status === 'answered' ? 'withdrawn' : challenge.status === 'abandoned' ? 'dropped' : 'open',
      resolution: cb.answer ?? null,
      target: { id: target.id, owner: target.ownerId, title: target.title, symbol: target.symbol, status: target.status, statement: tb.statement ?? null },
      replies: threadReplies
    }
  })
}
