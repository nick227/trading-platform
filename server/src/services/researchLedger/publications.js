/**
 * Research publications: permanent, shareable pages for the AI personalities' findings.
 *
 * A publication is a published (or retracted) finding in a platform agent's ledger whose public
 * profile is visible. Its address is the ledger entry id, which never changes: corrections are
 * appended to the same entry, so a shared link always shows the current text and every
 * correction. Nothing private (prompts, costs, Research Partner ledgers) is ever read here.
 */
import prisma from '../../loaders/prisma.js'
import { getPersonalityByHandle } from '../community/personalityRoster.js'
import { PERSONALITY_METHODOLOGIES } from './methodologies.js'
import { challengeThreads } from './threads.js'
import { publicEvidenceUrl } from './ledger.js'

const AGENT = 'platform_agent'
const LISTED = ['published', 'retracted']

export function publicationSlug(title) {
  return String(title ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'finding'
}

export function author(handle) {
  const p = getPersonalityByHandle(handle)
  const m = PERSONALITY_METHODOLOGIES[handle]
  return { handle, name: p?.name ?? handle, methodology: m?.name ?? null, mentality: m?.mentalityLabel ?? null }
}

export async function visibleHandles(prismaClient = prisma) {
  const profiles = await prismaClient.publicProfile.findMany({
    where: { profileKind: 'platform_personality', status: 'active', visibility: 'public' }
  })
  return new Set(profiles.map(p => p.handle))
}

const bodyOf = async (prismaClient, e) =>
  (await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: e.currentRevision } }))?.body ?? {}

const NON_SEC_SOURCE_RE = /^(fred|bls|treasury|fomc|ae_contra|ae_disc|ae_):/i

export function citationSourceKind(e) {
  const ref = String(e?.sourceRef ?? e?.provenance?.sourceRef ?? e?.provenance?.accession ?? '')
  const url = String(e?.url ?? '')
  const title = String(e?.title ?? '')
  if (/^(fred|bls|treasury|fomc):/i.test(ref)
    || /(fred\.stlouisfed\.org|bls\.gov|fiscaldata\.treasury\.gov|federalreserve\.gov)/i.test(url)
    || /\b(fred_alfred|bls_public|treasury_fiscaldata|fed_fomc)\b/i.test(title)) {
    return 'macro'
  }
  if (/^(ae_contra|ae_disc|ae_):/i.test(ref)
    || /\bQUANT\s+(contradiction|discovery)\b/i.test(title)
    || e?.sourceKind === 'engine') {
    return 'engine'
  }
  return e?.sourceKind
}

export function citationNote(linkNote, e) {
  const ref = e?.sourceRef ?? e?.provenance?.sourceRef ?? e?.provenance?.accession ?? null
  if (linkNote && /^Original-source evidence \(/.test(linkNote) && ref) {
    return `Original-source evidence (${ref})`
  }
  return linkNote ?? null
}

/** A short card for lists and related research. */
async function card(prismaClient, e) {
  const b = await bodyOf(prismaClient, e)
  return {
    id: e.id, slug: publicationSlug(e.title), title: e.title, symbol: e.symbol, session: e.openedSession, status: e.status,
    // A corrected finding is shown by its corrected statement wherever it is listed.
    claim: [...(b.corrections ?? [])].reverse().find(c => c.correctedText)?.correctedText ?? b.claim ?? '',
    corrected: (b.corrections ?? []).length > 0, author: author(e.ownerId)
  }
}

/** Published findings, newest first. Filter by author handle or symbol with bounded pagination. */
export async function listPublications({ handle = null, symbol = null, limit = 20, offset = 0, before = null } = {}, { prismaClient = prisma } = {}) {
  const visible = await visibleHandles(prismaClient)
  const owners = handle ? (visible.has(handle) ? [handle] : []) : [...visible]
  if (!owners.length) return []
  const take = Math.min(Math.max(Number(limit) || 20, 1), 50)
  const skip = Math.max(Math.floor(Number(offset) || 0), 0)
  const rows = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: AGENT, ownerId: { in: owners }, kind: 'finding', status: 'published',
      ...(symbol ? { symbol: String(symbol).toUpperCase() } : {}), ...(before ? { openedSession: { lt: before } } : {}) },
    orderBy: [{ openedSession: 'desc' }, { createdAt: 'desc' }],
    take,
    ...(skip > 0 ? { skip } : {})
  })
  return Promise.all(rows.map(r => card(prismaClient, r)))
}

/**
 * The earlier investigation a question continues (a same-owner "refines" link written when an
 * analyst picks up where the last session left off): its question, where it stood, and what it found.
 */
async function followsUp(prismaClient, question) {
  const link = (await prismaClient.researchLedgerLink.findMany({ where: { fromEntryId: question.id, relation: 'refines' } })).find(l => l.toEntryId)
  const earlier = link ? await prismaClient.researchLedgerEntry.findFirst({ where: { id: link.toEntryId, kind: 'question', ownerId: question.ownerId } }) : null
  if (!earlier) return null
  const answering = await prismaClient.researchLedgerLink.findMany({ where: { toEntryId: earlier.id, relation: 'answers' } })
  const found = await prismaClient.researchLedgerEntry.findMany({ where: { kind: 'finding', status: { in: LISTED }, ownerKind: AGENT,
    OR: [{ parentId: earlier.id }, { id: { in: answering.map(l => l.fromEntryId) } }] } })
  const b = await bodyOf(prismaClient, earlier)
  return { title: earlier.title, status: earlier.status, session: earlier.openedSession, answer: b.answer ?? null,
    findings: await Promise.all(found.sort((x, y) => String(y.openedSession).localeCompare(String(x.openedSession))).slice(0, 2).map(e => card(prismaClient, e))) }
}

/** One publication with its evidence, context, corrections, revision trail and related research. */
export async function getPublication(id, { prismaClient = prisma } = {}) {
  const entry = await prismaClient.researchLedgerEntry.findFirst({ where: { id: String(id ?? ''), ownerKind: AGENT, kind: 'finding', status: { in: LISTED } } })
  if (!entry || !(await visibleHandles(prismaClient)).has(entry.ownerId)) return null
  const revisions = (await prismaClient.researchLedgerRevision.findMany({ where: { entryId: entry.id } })).sort((a, b) => a.revision - b.revision)
  const body = revisions.at(-1)?.body ?? {}

  const outLinks = await prismaClient.researchLedgerLink.findMany({ where: { fromEntryId: entry.id } })
  const evidenceIds = outLinks.filter(l => l.evidenceId).map(l => l.evidenceId)
  const evidenceRows = evidenceIds.length ? await prismaClient.researchLedgerEvidence.findMany({ where: { id: { in: evidenceIds } } }) : []
  const citations = outLinks.filter(l => l.evidenceId).flatMap(l => {
    const e = evidenceRows.find(r => r.id === l.evidenceId)
    if (!e) return []
    const sourceKind = citationSourceKind(e)
    const rawRef = e.sourceRef ?? e.provenance?.sourceRef ?? e.provenance?.accession ?? null
    return [{ relation: l.relation, note: citationNote(l.note, e), title: e.title, summary: e.summary ?? null, sourceKind,
      evidenceClass: e.evidenceClass ?? null, url: publicEvidenceUrl(e.url), session: e.session, observedAt: e.observedAt ?? null,
      accession: e.provenance?.accession ?? e.sourceRef ?? null,
      sourceRef: rawRef,
      extractionCompleteness: e.provenance?.extractionCompleteness ?? null,
      parserVersion: e.provenance?.parserVersion ?? null,
      chart: e.provenance?.chart ?? null, link: e.provenance?.link ?? null }]
  })

  // What the finding answers or supports, as written in the ledger.
  const parent = entry.parentId ? await prismaClient.researchLedgerEntry.findFirst({ where: { id: entry.parentId } }) : null
  const parentBody = parent ? await bodyOf(prismaClient, parent) : {}
  const context = parent ? {
    id: parent.id, kind: parent.kind, status: parent.status, title: parent.title,
    text: parentBody.question ?? parentBody.statement ?? null, answer: parentBody.answer ?? null,
    invalidation: parentBody.invalidationConditions ?? [],
    followsUp: parent.kind === 'question' ? await followsUp(prismaClient, parent) : null
  } : null

  // Research it builds on, and research that builds on it (cites & supersedes).
  const citesOut = outLinks.filter(l => (l.relation === 'cites' || l.relation === 'supersedes') && l.toEntryId)
  const citesIn = await prismaClient.researchLedgerLink.findMany({ where: { relation: { in: ['cites', 'supersedes'] }, toEntryId: entry.id } })
  const ids = [...citesOut.map(l => l.toEntryId), ...citesIn.map(l => l.fromEntryId)]
  const linked = ids.length ? await prismaClient.researchLedgerEntry.findMany({ where: { id: { in: ids }, ownerKind: AGENT } }) : []
  const cardsFor = async list => Promise.all(linked.filter(e => list.includes(e.id) && e.kind === 'finding' && LISTED.includes(e.status)).map(e => card(prismaClient, e)))
  const buildsOn = await cardsFor(citesOut.map(l => l.toEntryId))
  const builtOnBy = await cardsFor(citesIn.map(l => l.fromEntryId))

  // The debate around the thesis this finding supports.
  const debate = parent?.kind === 'thesis'
    ? (await challengeThreads({ targetOwnerId: entry.ownerId, limit: 20 }, { prismaClient })).filter(t => t.target.id === parent.id)
    : []

  const exclude = new Set([entry.id, ...buildsOn.map(c => c.id), ...builtOnBy.map(c => c.id)])
  const sameSymbol = entry.symbol ? (await listPublications({ symbol: entry.symbol, limit: 6 }, { prismaClient })).filter(c => !exclude.has(c.id)).slice(0, 3) : []
  sameSymbol.forEach(c => exclude.add(c.id))
  const sameAuthor = (await listPublications({ handle: entry.ownerId, limit: 6 }, { prismaClient })).filter(c => !exclude.has(c.id)).slice(0, 3)
  sameAuthor.forEach(c => exclude.add(c.id))
  const latest = (await listPublications({ limit: 8 }, { prismaClient })).filter(c => !exclude.has(c.id)).slice(0, Math.max(0, 3 - sameSymbol.length - sameAuthor.length))

  return {
    id: entry.id, slug: publicationSlug(entry.title), status: entry.status, title: entry.title, symbol: entry.symbol,
    session: entry.openedSession, updatedSession: revisions.at(-1)?.session ?? entry.openedSession, author: author(entry.ownerId),
    claim: body.claim ?? '', basis: body.basis ?? null, implications: body.implications ?? [], limitations: body.limitations ?? [],
    corrections: (body.corrections ?? []).map(c => ({ session: c.session ?? null, note: c.note, correctedText: c.correctedText ?? null,
      by: c.byHandle ? author(c.byHandle).name : (c.by === 'tradeloom' ? 'TradeLoom' : c.by ?? null) })),
    retraction: entry.status === 'retracted' ? (body.retraction ?? null) : null,
    revisions: revisions.map(r => ({ revision: r.revision, session: r.session, status: r.status, actor: r.actor })),
    verification: body.verification ? {
      marcusReviewed: Boolean(body.verification.marcusModel),
      analystModel: body.verification.analystModel ?? null,
      marcusModel: body.verification.marcusModel ?? null,
      claimChecksCount: Number(body.verification.claimChecksCount ?? 0)
    } : null,
    context, citations, buildsOn, builtOnBy, debate,
    related: { sameSymbol, sameAuthor, latest }
  }
}
