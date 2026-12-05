/**
 * The research network: how the public AI analysts relate through their ledgers. Interactions are
 * cross-analyst links (challenges, replies, citations, peer requests). Shared ground is evidence two
 * or more analysts cite. Only public personalities; never Research Partner ledgers.
 */
import prisma from '../../loaders/prisma.js'
import { author, visibleHandles } from './publications.js'
import { challengeThreads } from './threads.js'
import { peerRequests } from './collaboration.js'
import { PERSONALITY_METHODOLOGIES } from './methodologies.js'

const AGENT = 'platform_agent'

export async function researchNetwork({ prismaClient = prisma } = {}) {
  const open = await visibleHandles(prismaClient)
  const visible = Object.keys(PERSONALITY_METHODOLOGIES).filter(h => open.has(h))
  if (!visible.length) return { nodes: [], interactions: [], shared: [] }
  const entries = await prismaClient.researchLedgerEntry.findMany({ where: { ownerKind: AGENT, ownerId: { in: visible } } })
  const owner = new Map(entries.map(e => [e.id, e.ownerId]))

  const nodes = visible.map(h => {
    const mine = entries.filter(e => e.ownerId === h)
    const n = (kind, statuses) => mine.filter(e => e.kind === kind && (!statuses || statuses.includes(e.status))).length
    return { ...author(h), counts: { theses: n('thesis', ['active', 'investigating', 'confirmed']), findings: n('finding', ['published']), questions: n('question', ['open', 'investigating']), objectives: n('objective', ['active']) } }
  })

  const interactions = []
  for (const t of await challengeThreads({ limit: 50 }, { prismaClient })) {
    if (!visible.includes(t.challenger) || !visible.includes(t.target.owner)) continue
    interactions.push({ kind: 'challenge', from: t.challenger, to: t.target.owner, session: t.session, title: t.target.title, text: t.argument, status: t.status, id: t.challengeId })
    for (const r of t.replies) interactions.push({ kind: 'reply', from: r.by, to: t.challenger, session: r.session, title: t.target.title, text: r.response, stance: r.stance, id: r.id })
  }
  for (const r of await peerRequests({ limit: 50 }, { prismaClient })) {
    if (visible.includes(r.from) && visible.includes(r.to)) interactions.push({ kind: 'request', from: r.from, to: r.to, session: r.session, title: r.about.title, text: r.question, status: r.status, answer: r.answer, id: r.questionId })
  }
  const cites = await prismaClient.researchLedgerLink.findMany({ where: { relation: 'cites', ownerKind: AGENT }, take: 500 })
  for (const c of cites) {
    const from = owner.get(c.fromEntryId)
    const to = owner.get(c.toEntryId)
    if (!from || !to || from === to) continue
    const target = entries.find(e => e.id === c.toEntryId)
    interactions.push({ kind: 'cite', from, to, session: entries.find(e => e.id === c.fromEntryId)?.openedSession ?? null, title: target?.title ?? null, text: c.note ?? null, id: c.id })
  }
  interactions.sort((a, b) => String(b.session ?? '').localeCompare(String(a.session ?? '')))

  // Shared ground: the same evidence source cited by more than one analyst.
  const evLinks = await prismaClient.researchLedgerLink.findMany({ where: { ownerKind: AGENT, evidenceId: { not: null } }, take: 2000 })
  const ev = evLinks.length ? await prismaClient.researchLedgerEvidence.findMany({ where: { id: { in: [...new Set(evLinks.map(l => l.evidenceId))] } } }) : []
  const bySource = new Map()
  for (const l of evLinks) {
    const o = owner.get(l.fromEntryId)
    const e = ev.find(x => x.id === l.evidenceId)
    if (!o || !e) continue
    if (!bySource.has(e.sourceRef)) bySource.set(e.sourceRef, { sourceRef: e.sourceRef, title: e.title, owners: new Set() })
    bySource.get(e.sourceRef).owners.add(o)
  }
  const shared = []
  for (const s of bySource.values()) {
    const owners = [...s.owners].sort()
    if (owners.length < 2) continue
    shared.push({ sourceRef: s.sourceRef, title: s.title, owners })
  }
  shared.sort((a, b) => b.owners.length - a.owners.length || a.title.localeCompare(b.title))
  return { nodes, interactions, shared }
}
