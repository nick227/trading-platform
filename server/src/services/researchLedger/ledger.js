/**
 * Write side of the shared research ledger. Every change appends a revision;
 * entries are never edited without one and never deleted. Writers name the
 * revision they read (expectedRevision), so two writers cannot silently overwrite
 * each other.
 */
import { createHash } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import {
  LINK_RELATIONS, LedgerValidationError,
  assertActor, assertFrozenFields, assertInitialStatus, assertOwner, assertSession, assertTransition,
  isTerminal, kindSpec, normalizeBody, normalizeHeader
} from './lifecycle.js'

export const EVIDENCE_CLASSES = Object.freeze(['validated', 'supported', 'rejected', 'experimental', 'measured', 'descriptive', 'absent'])
export const EVIDENCE_SOURCES = Object.freeze(['market', 'filing', 'news', 'engine', 'portfolio', 'tool', 'user_note'])

export class LedgerConflictError extends Error {
  constructor(message) {
    super(message)
    this.name = 'LedgerConflictError'
    this.code = 'LEDGER_CONFLICT'
    this.statusCode = 409
  }
}

export class LedgerNotFoundError extends Error {
  constructor(message) {
    super(message)
    this.name = 'LedgerNotFoundError'
    this.code = 'LEDGER_NOT_FOUND'
    this.statusCode = 404
  }
}

/** The US market calendar date in New York for an instant. */
export function easternSession(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

const PARENT_KINDS = Object.freeze({
  thesis: ['objective'],
  question: ['objective', 'thesis'],
  watch_item: ['objective', 'thesis'],
  plan: ['thesis'],
  evaluation: ['objective'],
  finding: ['objective', 'thesis', 'question'],
  response: ['thesis'],
  experiment: ['question', 'thesis'],
  outlook: []
})

function entryView(row) {
  return row ? { ...row } : null
}

export async function createEntry({
  ownerKind, ownerId, kind, status, session, actor = 'model',
  title, symbol = null, horizonDays = null, dueSession = null, eventDate = null, eventDateBasis = null,
  parentId = null, body, reason = null, naturalKey = null
}, { prismaClient = prisma } = {}) {
  assertOwner(ownerKind, ownerId)
  assertActor(actor)
  const spec = kindSpec(kind)
  const at = assertSession(session)
  const initial = status ?? spec.initial[0]
  assertInitialStatus(kind, initial)
  const header = normalizeHeader({ title, symbol, horizonDays, dueSession, eventDate, eventDateBasis })
  const normalized = normalizeBody(kind, body, initial)

  return prismaClient.$transaction(async tx => {
    if (naturalKey) {
      const existing = await tx.researchLedgerEntry.findUnique({ where: { naturalKey } })
      if (existing) return { entry: entryView(existing), created: false }
    }
    if (parentId) {
      const parent = await tx.researchLedgerEntry.findUnique({ where: { id: parentId } })
      if (!parent || parent.ownerKind !== ownerKind || parent.ownerId !== ownerId) {
        throw new LedgerValidationError('Parent entry must belong to the same owner', 'parentId')
      }
      if (!(PARENT_KINDS[kind] || []).includes(parent.kind)) {
        throw new LedgerValidationError(`A ${kind} cannot sit under a ${parent.kind}`, 'parentId')
      }
    }
    const entry = await tx.researchLedgerEntry.create({
      data: {
        naturalKey, ownerKind, ownerId, kind, status: initial, ...header, parentId,
        origin: actor, currentRevision: 1, openedSession: at,
        closedSession: isTerminal(kind, initial) ? at : null
      }
    })
    await tx.researchLedgerRevision.create({
      data: { entryId: entry.id, revision: 1, session: at, status: initial, body: normalized, reason, actor }
    })
    return { entry: entryView(entry), created: true }
  })
}

/**
 * Append a revision. `body` is a patch over the latest revision's body; header
 * fields that are passed replace the entry's current values.
 */
export async function reviseEntry({
  entryId, expectedRevision, session, actor = 'model', status = null, body = {}, reason = null,
  title, dueSession, eventDate, eventDateBasis, horizonDays
}, { prismaClient = prisma } = {}) {
  assertActor(actor)
  const at = assertSession(session)
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
    throw new LedgerValidationError('expectedRevision is required', 'expectedRevision')
  }
  return prismaClient.$transaction(async tx => {
    const entry = await tx.researchLedgerEntry.findUnique({ where: { id: entryId } })
    if (!entry) throw new LedgerNotFoundError('Research entry not found')
    if (entry.currentRevision !== expectedRevision) {
      throw new LedgerConflictError(`Entry is at revision ${entry.currentRevision}, not ${expectedRevision}`)
    }
    if (isTerminal(entry.kind, entry.status)) {
      throw new LedgerValidationError(`A ${entry.status} ${entry.kind} is closed`, 'status')
    }
    if (at < entry.openedSession) throw new LedgerValidationError('A revision cannot predate its entry', 'session')
    const latest = await tx.researchLedgerRevision.findFirst({
      where: { entryId, revision: entry.currentRevision }
    })
    const nextStatus = status ?? entry.status
    assertTransition(entry.kind, entry.status, nextStatus)
    if (body && ('result' in body || 'verdict' in body) && entry.kind === 'experiment' && actor !== 'system') {
      throw new LedgerValidationError('Only the laboratory sync (system) can record an experiment result', 'result')
    }
    if (body && 'grade' in body && actor !== 'system') {
      throw new LedgerValidationError('Only the independent grader (system) can record a grade', 'grade')
    }
    const nextBody = normalizeBody(entry.kind, { ...(latest?.body || {}), ...(body || {}) }, nextStatus)
    assertFrozenFields(entry.kind, entry.status, latest?.body, nextBody)
    const header = normalizeHeader({
      title: title ?? entry.title,
      symbol: entry.symbol,
      horizonDays: horizonDays === undefined ? entry.horizonDays : horizonDays,
      dueSession: dueSession === undefined ? entry.dueSession : dueSession,
      eventDate: eventDate === undefined ? entry.eventDate : eventDate,
      eventDateBasis: eventDateBasis === undefined ? entry.eventDateBasis : eventDateBasis
    })
    const revision = entry.currentRevision + 1
    const updated = await tx.researchLedgerEntry.updateMany({
      where: { id: entryId, currentRevision: expectedRevision },
      data: {
        ...header, status: nextStatus, currentRevision: revision,
        closedSession: isTerminal(entry.kind, nextStatus) ? at : null
      }
    })
    if (updated.count !== 1) throw new LedgerConflictError('Entry changed while revising')
    await tx.researchLedgerRevision.create({
      data: { entryId, revision, session: at, status: nextStatus, body: nextBody, reason, actor }
    })
    return { entry: entryView(await tx.researchLedgerEntry.findUnique({ where: { id: entryId } })), revision }
  })
}

/**
 * Evidence urls: public web sources must be https. Alpha Engine evidence is addressed internally as
 * `alpha-engine://api/<path>` (P3 provenance, #344/#348) so usage reporting can count it; that exact form is accepted
 * too. Nothing else is.
 */
const ALPHA_ENGINE_EVIDENCE_URL = /^alpha-engine:\/\/api\/[A-Za-z0-9_\-/.]+$/
export const isAcceptedEvidenceUrl = (url) => /^https:\/\//.test(String(url)) || ALPHA_ENGINE_EVIDENCE_URL.test(String(url))
/** The url a reader can open: https only. Internal Alpha Engine addresses are kept in the ledger but not served as links. */
export const publicEvidenceUrl = (url) => (url != null && /^https:\/\//.test(String(url)) ? url : null)

/** Evidence is identified by its source, so the same filing or headline is stored once per owner. */
export async function recordEvidence({
  ownerKind, ownerId, sourceKind, sourceRef, session, title, summary = null, url = null, observedAt = null,
  evidenceClass = null, provenance = null
}, { prismaClient = prisma } = {}) {
  assertOwner(ownerKind, ownerId)
  const at = assertSession(session)
  if (!EVIDENCE_SOURCES.includes(sourceKind)) throw new LedgerValidationError('Unknown evidence source', 'sourceKind')
  const ref = String(sourceRef ?? '').trim().slice(0, 300)
  const name = String(title ?? '').trim().slice(0, 300)
  if (!ref || !name) throw new LedgerValidationError('Evidence needs a source reference and a title', 'sourceRef')
  if (url != null && !isAcceptedEvidenceUrl(url)) throw new LedgerValidationError('Evidence url must be https or an Alpha Engine address', 'url')
  if (evidenceClass != null && !EVIDENCE_CLASSES.includes(evidenceClass)) throw new LedgerValidationError('Unknown evidence class', 'evidenceClass')
  if (provenance != null && (typeof provenance !== 'object' || Array.isArray(provenance) || JSON.stringify(provenance).length > 8000)) {
    throw new LedgerValidationError('Provenance must be an object under 8 KB', 'provenance')
  }
  const contentHash = createHash('sha256').update(`${sourceKind}:${ref}`).digest('hex')
  const existing = await prismaClient.researchLedgerEvidence.findFirst({ where: { ownerKind, ownerId, contentHash } })
  if (existing) return { evidence: existing, created: false }
  try {
    const evidence = await prismaClient.researchLedgerEvidence.create({
      data: {
        ownerKind, ownerId, sourceKind, sourceRef: ref, session: at, title: name,
        summary: summary == null ? null : String(summary).slice(0, 4000),
        url: url == null ? null : String(url).slice(0, 500),
        observedAt: observedAt ? new Date(observedAt) : null, contentHash,
        evidenceClass, provenance: provenance ?? undefined
      }
    })
    return { evidence, created: true }
  } catch (error) {
    const raced = await prismaClient.researchLedgerEvidence.findFirst({ where: { ownerKind, ownerId, contentHash } })
    if (raced) return { evidence: raced, created: false }
    throw error
  }
}

/**
 * Link evidence to an entry (supports, contradicts, informs) or an entry to an
 * entry. Only `challenges` and `cites` may point at another owner's entry.
 */
export async function linkEntries({ fromEntryId, toEntryId = null, evidenceId = null, relation, session, note = null },
  { prismaClient = prisma } = {}) {
  const at = assertSession(session)
  const shape = LINK_RELATIONS[relation]
  if (!shape) throw new LedgerValidationError('Unknown link relation', 'relation')
  if (Boolean(toEntryId) === Boolean(evidenceId)) {
    throw new LedgerValidationError('A link points at exactly one entry or one piece of evidence', 'toEntryId')
  }
  if ((shape === 'evidence') !== Boolean(evidenceId)) {
    throw new LedgerValidationError(`${relation} ${shape === 'evidence' ? 'needs evidence' : 'links two entries'}`, 'relation')
  }
  const from = await prismaClient.researchLedgerEntry.findUnique({ where: { id: fromEntryId } })
  if (!from) throw new LedgerNotFoundError('Research entry not found')
  if (evidenceId) {
    const evidence = await prismaClient.researchLedgerEvidence.findUnique({ where: { id: evidenceId } })
    if (!evidence || evidence.ownerKind !== from.ownerKind || evidence.ownerId !== from.ownerId) {
      throw new LedgerValidationError('Evidence must belong to the same owner', 'evidenceId')
    }
  } else {
    if (toEntryId === fromEntryId) throw new LedgerValidationError('An entry cannot link to itself', 'toEntryId')
    const to = await prismaClient.researchLedgerEntry.findUnique({ where: { id: toEntryId } })
    if (!to) throw new LedgerNotFoundError('Linked research entry not found')
    const sameOwner = to.ownerKind === from.ownerKind && to.ownerId === from.ownerId
    if (!sameOwner && shape !== 'cross_owner') {
      throw new LedgerValidationError(`${relation} must stay within one owner`, 'toEntryId')
    }
    if (!sameOwner && to.ownerKind !== from.ownerKind) {
      throw new LedgerValidationError('Cross-owner links stay within one owner kind', 'toEntryId')
    }
  }
  const link = await prismaClient.researchLedgerLink.create({
    data: {
      ownerKind: from.ownerKind, ownerId: from.ownerId, fromEntryId,
      toEntryId, evidenceId, relation, session: at,
      note: note == null ? null : String(note).slice(0, 500)
    }
  })
  return { link }
}
