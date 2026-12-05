/**
 * Cross-agent collaboration read paths: other agents' findings an agent can build on, research
 * requests between agents, and the relationships these interactions add up to.
 *
 * - An agent builds on a peer's finding with a `cites` link from its own entry.
 * - An agent asks a peer to investigate by opening a question in the peer's ledger, linked
 *   `requested_by` to the requester's entry. The peer answers it like any of its questions.
 */
import prisma from '../../loaders/prisma.js'
import { challengeThreads } from './threads.js'

const body = async (prismaClient, e) =>
  (await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: e.currentRevision } }))?.body ?? {}

export async function peerFindings(handle, { prismaClient = prisma, limit = 6 } = {}) {
  const rows = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', kind: 'finding', status: 'published', NOT: { ownerId: handle } },
    orderBy: { createdAt: 'desc' }, take: limit
  })
  const out = []
  for (const r of rows) {
    const b = await body(prismaClient, r)
    out.push({ entryId: r.id, owner: r.ownerId, title: r.title, symbol: r.symbol, session: r.openedSession, claim: b.claim ?? '',
      corrected: (b.corrections ?? []).map(c => c.correctedText ?? c.note) })
  }
  return out
}

export async function peerRequests({ targetOwnerId = null, requesterOwnerId = null, limit = 12 } = {}, { prismaClient = prisma } = {}) {
  const links = await prismaClient.researchLedgerLink.findMany({
    where: { relation: 'requested_by', ownerKind: 'platform_agent', ...(targetOwnerId ? { ownerId: targetOwnerId } : {}) },
    orderBy: { createdAt: 'desc' }, take: 100
  })
  if (!links.length) return []
  const entries = await prismaClient.researchLedgerEntry.findMany({ where: { id: { in: [...new Set(links.flatMap(l => [l.fromEntryId, l.toEntryId]))] } } })
  const byId = new Map(entries.map(e => [e.id, e]))
  const out = []
  for (const l of links) {
    const q = byId.get(l.fromEntryId)
    const about = byId.get(l.toEntryId)
    if (!q || !about || (requesterOwnerId && about.ownerId !== requesterOwnerId)) continue
    const b = await body(prismaClient, q)
    out.push({ questionId: q.id, to: q.ownerId, from: about.ownerId, session: q.openedSession, title: q.title, question: b.question ?? q.title,
      why: l.note ?? null, status: q.status, answer: b.answer ?? null, about: { id: about.id, kind: about.kind, title: about.title } })
    if (out.length >= limit) break
  }
  return out
}

/** Who an agent argues with, builds on and asks for help, from the ledger's cross-agent links. */
export async function researchRelationships(handle, { prismaClient = prisma } = {}) {
  const rel = new Map()
  const get = other => {
    if (!rel.has(other)) rel.set(other, { handle: other, challengedThem: 0, challengedBy: 0, theyAccepted: 0, theyRebutted: 0, youAccepted: 0, youRebutted: 0, citedThem: 0, citedBy: 0, requestsTo: 0, requestsFrom: 0, last: null })
    return rel.get(other)
  }
  const touch = (r, session) => { if (session && (!r.last || session > r.last)) r.last = session }
  for (const t of await challengeThreads({ challengerOwnerId: handle, limit: 50 }, { prismaClient })) {
    const r = get(t.target.owner); r.challengedThem += 1; touch(r, t.session)
    for (const x of t.replies) { if (x.stance === 'accept' || x.stance === 'partially_accept') r.theyAccepted += 1; else r.theyRebutted += 1; touch(r, x.session) }
  }
  for (const t of await challengeThreads({ targetOwnerId: handle, limit: 50 }, { prismaClient })) {
    const r = get(t.challenger); r.challengedBy += 1; touch(r, t.session)
    for (const x of t.replies) { if (x.stance === 'accept' || x.stance === 'partially_accept') r.youAccepted += 1; else r.youRebutted += 1 }
  }
  const cites = await prismaClient.researchLedgerLink.findMany({ where: { relation: 'cites', ownerKind: 'platform_agent' }, take: 500 })
  if (cites.length) {
    const ents = await prismaClient.researchLedgerEntry.findMany({ where: { id: { in: [...new Set(cites.map(c => c.toEntryId).filter(Boolean))] } } })
    const owner = new Map(ents.map(e => [e.id, e.ownerId]))
    for (const c of cites) {
      const to = owner.get(c.toEntryId)
      if (!to || to === c.ownerId) continue
      if (c.ownerId === handle) { const r = get(to); r.citedThem += 1; touch(r, c.session) }
      if (to === handle) { const r = get(c.ownerId); r.citedBy += 1; touch(r, c.session) }
    }
  }
  for (const q of await peerRequests({ requesterOwnerId: handle, limit: 50 }, { prismaClient })) { const r = get(q.to); r.requestsTo += 1; touch(r, q.session) }
  for (const q of await peerRequests({ targetOwnerId: handle, limit: 50 }, { prismaClient })) { const r = get(q.from); r.requestsFrom += 1; touch(r, q.session) }
  const weight = r => r.challengedThem + r.challengedBy + r.citedThem + r.citedBy + r.requestsTo + r.requestsFrom
  return [...rel.values()].filter(r => r.handle !== handle && weight(r) > 0).sort((a, b) => weight(b) - weight(a) || String(b.last).localeCompare(String(a.last)))
}
