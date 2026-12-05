/**
 * Read side of the research ledger: one owner's research state, shaped for the
 * Research Outlook. Owner-agnostic, so a Research Partner page can reuse it.
 */
import prisma from '../../loaders/prisma.js'
import { createEntry, easternSession } from './ledger.js'
import { PERSONALITY_METHODOLOGIES, methodologyView } from './methodologies.js'
import { assertOwner } from './lifecycle.js'

const OPEN = Object.freeze({
  objective: ['active', 'paused'],
  thesis: ['forming', 'investigating', 'active', 'under_review'],
  question: ['open', 'investigating'],
  watch_item: ['scheduled', 'prep', 'occurred'],
  plan: ['armed', 'triggered']
})
const RESOLVED_WINDOW_DAYS = 45
const ACTIVITY_LIMIT = 20

function addDays(session, days) {
  const d = new Date(`${session}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function view(entry, revision, links = []) {
  const body = revision?.body || {}
  const evidence = links.filter(l => l.evidenceId)
  return {
    id: entry.id,
    kind: entry.kind,
    status: entry.status,
    title: entry.title,
    symbol: entry.symbol,
    parentId: entry.parentId,
    horizonDays: entry.horizonDays,
    dueSession: entry.dueSession,
    eventDate: entry.eventDate,
    eventDateBasis: entry.eventDateBasis,
    origin: entry.origin,
    revision: entry.currentRevision,
    openedSession: entry.openedSession,
    closedSession: entry.closedSession,
    updatedSession: revision?.session ?? entry.openedSession,
    createdAt: entry.createdAt,
    body,
    evidence: {
      supports: evidence.filter(l => l.relation === 'supports').length,
      contradicts: evidence.filter(l => l.relation === 'contradicts').length,
      informs: evidence.filter(l => l.relation === 'informs').length
    },
    challenges: links.filter(l => l.relation === 'challenges' && l.toEntryId === entry.id).length
  }
}

const ACTIVITY_VERB = Object.freeze({
  objective: { active: 'set an objective', paused: 'paused an objective', achieved: 'achieved an objective', abandoned: 'dropped an objective' },
  thesis: { forming: 'began forming a thesis', investigating: 'is investigating a thesis', active: 'activated a thesis', under_review: 'put a thesis under review', confirmed: 'confirmed a thesis', invalidated: 'invalidated a thesis', expired: 'closed an expired thesis', abandoned: 'abandoned a thesis' },
  question: { open: 'opened a research question', investigating: 'is investigating a question', answered: 'answered a question', abandoned: 'dropped a question' },
  watch_item: { scheduled: 'added an upcoming event', prep: 'is preparing for an event', occurred: 'recorded an event', reviewed: 'reviewed an event', cancelled: 'cancelled a watch item' },
  plan: { armed: 'armed a paper plan', triggered: 'triggered a paper plan', executed: 'executed a paper plan', expired: 'let a paper plan expire', cancelled: 'cancelled a paper plan' },
  evaluation: { recorded: 'published a self-evaluation' },
  outlook: { published: 'published an outlook' }
})

const NOUN = Object.freeze({ objective: 'an objective', thesis: 'a thesis', question: 'a question', watch_item: 'a watch item', plan: 'a paper plan', evaluation: 'a self-evaluation', outlook: 'an outlook' })

/** A revision that keeps its status is a revision; one that changes it is named by the new status. */
export function activityLabel(kind, status, previousStatus = null) {
  if (previousStatus && previousStatus === status) return `revised ${NOUN[kind] || 'an entry'}`
  return ACTIVITY_VERB[kind]?.[status] || `updated ${NOUN[kind] || 'an entry'}`
}

export async function getResearchOutlook({ ownerKind, ownerId, asOfSession = null }, { prismaClient = prisma, now = new Date() } = {}) {
  assertOwner(ownerKind, ownerId)
  const today = asOfSession || easternSession(now)
  const entries = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind, ownerId },
    orderBy: { updatedAt: 'desc' },
    take: 500
  })
  const ids = entries.map(e => e.id)
  const revisions = ids.length
    ? await prismaClient.researchLedgerRevision.findMany({ where: { entryId: { in: ids } }, orderBy: { createdAt: 'desc' }, take: 2000 })
    : []
  const links = ids.length
    ? await prismaClient.researchLedgerLink.findMany({ where: { OR: [{ fromEntryId: { in: ids } }, { toEntryId: { in: ids } }] }, take: 2000 })
    : []
  const latestRevision = new Map()
  for (const r of revisions) {
    const prev = latestRevision.get(r.entryId)
    if (!prev || r.revision > prev.revision) latestRevision.set(r.entryId, r)
  }
  const linksFor = id => links.filter(l => l.fromEntryId === id || l.toEntryId === id)
  const views = entries.map(e => view(e, latestRevision.get(e.id), linksFor(e.id)))
  const byKind = kind => views.filter(v => v.kind === kind)
  const open = kind => byKind(kind).filter(v => OPEN[kind].includes(v.status))
  const resolvedSince = addDays(today, -RESOLVED_WINDOW_DAYS)
  const latestOf = kind => byKind(kind).sort((a, b) => b.openedSession.localeCompare(a.openedSession))[0] ?? null

  const thesisOrder = ['active', 'under_review', 'investigating', 'forming']
  const entryById = new Map(entries.map(e => [e.id, e]))
  const activity = revisions
    .filter(r => entryById.has(r.entryId))
    .sort((a, b) => b.session.localeCompare(a.session) || new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, ACTIVITY_LIMIT)
    .map(r => {
      const e = entryById.get(r.entryId)
      const previous = revisions.find(p => p.entryId === r.entryId && p.revision === r.revision - 1)
      return {
        entryId: e.id, kind: e.kind, status: r.status, revision: r.revision, session: r.session,
        actor: r.actor, title: e.title, symbol: e.symbol, label: activityLabel(e.kind, r.status, previous?.status ?? null),
        reason: r.reason
      }
    })

  return {
    ownerKind,
    ownerId,
    asOfSession: today,
    outlook: latestOf('outlook'),
    latestEvaluation: latestOf('evaluation'),
    objectives: open('objective').sort((a, b) => a.openedSession.localeCompare(b.openedSession) || new Date(a.createdAt) - new Date(b.createdAt)),
    theses: open('thesis').sort((a, b) => thesisOrder.indexOf(a.status) - thesisOrder.indexOf(b.status) ||
      (b.body.conviction ?? 0) - (a.body.conviction ?? 0)),
    questions: open('question').sort((a, b) => (a.dueSession || '9999').localeCompare(b.dueSession || '9999')),
    upcoming: open('watch_item')
      .filter(v => v.status === 'occurred' || !v.eventDate || v.eventDate >= today)
      .sort((a, b) => (a.eventDate || '9999').localeCompare(b.eventDate || '9999')),
    plans: open('plan').sort((a, b) => (a.body.expiresSession || '').localeCompare(b.body.expiresSession || '')),
    resolved: views
      .filter(v => v.closedSession && v.closedSession >= resolvedSince && !['outlook', 'evaluation'].includes(v.kind))
      .sort((a, b) => b.closedSession.localeCompare(a.closedSession))
      .slice(0, 12),
    activity,
    counts: {
      objectives: open('objective').length,
      theses: open('thesis').length,
      questions: open('question').length,
      watching: open('watch_item').length,
      plans: open('plan').length,
      evaluations: byKind('evaluation').length
    }
  }
}

/** Personality outlook: methodology plus ledger state. */
/**
 * `inputAvailability` (from the evidence gateway) marks planned Alpha Engine inputs that are
 * being served as 'ready': reachable now, first used when research workflows run. It never
 * upgrades an input to 'available', which means the agent's research already uses it.
 */
export async function getPersonalityResearchOutlook(handle, { inputAvailability = null, ...options } = {}) {
  const methodology = methodologyView(handle)
  if (!methodology) return null
  if (inputAvailability) {
    methodology.inputs = methodology.inputs.map(i =>
      i.status === 'planned' && inputAvailability[i.id] === true ? { ...i, status: 'ready' } : i)
  }
  const state = await getResearchOutlook({ ownerKind: 'platform_agent', ownerId: String(handle).toLowerCase() }, options)
  return { handle: String(handle).toLowerCase(), methodology, ...state }
}

/**
 * Seed each personality's standing objectives from its methodology. Idempotent:
 * a natural key per objective means re-running never duplicates or edits them.
 */
export async function ensureStandingObjectives({ prismaClient = prisma, now = new Date(), log = console } = {}) {
  const session = easternSession(now)
  const results = []
  for (const m of Object.values(PERSONALITY_METHODOLOGIES)) {
    for (const o of m.objectives) {
      try {
        const { entry, created } = await createEntry({
          ownerKind: 'platform_agent', ownerId: m.handle, kind: 'objective', status: 'active',
          session, actor: 'mandate', title: o.title,
          naturalKey: `platform_agent:${m.handle}:objective:${o.key}`,
          body: { question: o.question, rationale: o.rationale, successCriteria: [...o.successCriteria], reviewCadence: o.reviewCadence },
          reason: 'Standing objective from the published methodology'
        }, { prismaClient })
        results.push({ handle: m.handle, key: o.key, id: entry.id, created })
      } catch (error) {
        log.error?.(`[research_ledger] standing objective ${m.handle}/${o.key} failed: ${error?.message ?? error}`)
        results.push({ handle: m.handle, key: o.key, error: error?.message ?? String(error) })
      }
    }
  }
  return results
}

/** Compact counts for directory cards and the home feed. */
export async function getResearchCounts(ownerKind, ownerIds, { prismaClient = prisma } = {}) {
  if (!ownerIds.length) return {}
  const rows = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind, ownerId: { in: ownerIds } },
    take: 5000
  })
  const out = Object.fromEntries(ownerIds.map(id => [id, { objectives: 0, theses: 0, questions: 0, watching: 0, plans: 0 }]))
  const key = { objective: 'objectives', thesis: 'theses', question: 'questions', watch_item: 'watching', plan: 'plans' }
  for (const r of rows) {
    const k = key[r.kind]
    if (k && OPEN[r.kind].includes(r.status) && out[r.ownerId]) out[r.ownerId][k] += 1
  }
  return out
}
