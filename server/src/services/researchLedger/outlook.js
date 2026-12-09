/**
 * Read side of the research ledger: one owner's research state, shaped for the
 * Research Outlook. Owner-agnostic, so a Research Partner page can reuse it.
 */
import { challengeThreads } from './threads.js'
import { peerRequests, researchRelationships } from './collaboration.js'
import { voiceOf } from './voices.js'
import { listPublications } from './publications.js'
import { HORIZONS, OUTLOOK_FOCUS } from '../researchWorkflows/horizons.js'
import prisma from '../../loaders/prisma.js'
import { createEntry, easternSession, publicEvidenceUrl } from './ledger.js'
import { PERSONALITY_METHODOLOGIES, methodologyView } from './methodologies.js'
import { assertOwner } from './lifecycle.js'
import { getPersonalityByHandle } from '../community/personalityRoster.js'

const OPEN = Object.freeze({
  objective: ['active', 'paused'],
  thesis: ['forming', 'investigating', 'active', 'under_review'],
  question: ['open', 'investigating'],
  watch_item: ['scheduled', 'prep', 'occurred'],
  plan: ['armed', 'triggered']
})
const RESOLVED_WINDOW_DAYS = 45
const FINDINGS_LIMIT = 6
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
  outlook: { published: 'published an outlook' },
  finding: { published: 'published a finding', retracted: 'retracted a finding' },
  response: { published: 'replied to a challenge' },
  experiment: { queued: 'commissioned an experiment', running: 'has an experiment running', published: 'received a lab result', failed: 'had an experiment fail', cancelled: 'cancelled an experiment', interpreted: 'interpreted a lab result' }
})

const NOUN = Object.freeze({ objective: 'an objective', thesis: 'a thesis', question: 'a question', watch_item: 'a watch item', plan: 'a paper plan', evaluation: 'a self-evaluation', outlook: 'an outlook', finding: 'a finding', response: 'a reply', experiment: 'an experiment' })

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

  // Published findings, newest first, with the evidence each one cites (provenance kept).
  const findingViews = byKind('finding').filter(v => v.status === 'published')
    .sort((a, b) => b.openedSession.localeCompare(a.openedSession) || new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, FINDINGS_LIMIT)
  const citeLinks = links.filter(l => l.evidenceId && findingViews.some(f => f.id === l.fromEntryId))
  const evidenceRows = citeLinks.length
    ? await prismaClient.researchLedgerEvidence.findMany({ where: { id: { in: [...new Set(citeLinks.map(l => l.evidenceId))] } } })
    : []
  const evidenceById = new Map(evidenceRows.map(e => [e.id, e]))
  const findings = findingViews.map(f => {
    const parent = f.parentId ? entryById.get(f.parentId) : null
    return {
      ...f,
      relatesTo: parent ? { id: parent.id, kind: parent.kind, title: parent.title } : null,
      citations: citeLinks.filter(l => l.fromEntryId === f.id).flatMap(l => {
        const e = evidenceById.get(l.evidenceId)
        return e ? [{ relation: l.relation, title: e.title, sourceKind: e.sourceKind, sourceRef: e.sourceRef,
          evidenceClass: e.evidenceClass ?? null, url: publicEvidenceUrl(e.url), session: e.session }] : []
      })
    }
  })

  // Debates: challenges this owner received and made, with every reply, newest first.
  const debates = ownerKind === 'platform_agent'
    ? [...await challengeThreads({ targetOwnerId: ownerId, limit: 8 }, { prismaClient }), ...await challengeThreads({ challengerOwnerId: ownerId, limit: 8 }, { prismaClient })]
        .sort((a, b) => b.session.localeCompare(a.session))
    : []
  // Expectations whose outcome is known: graded by Alpha Engine, or reviewed by the agent.
  const expectations = byKind('watch_item').filter(v => v.status === 'reviewed')
    .sort((a, b) => (b.closedSession ?? '').localeCompare(a.closedSession ?? '')).slice(0, 10)
    .map(v => ({ id: v.id, title: v.title, symbol: v.symbol, eventDate: v.eventDate, expectation: v.body.expectation ?? null,
      outcome: v.body.outcome ?? null, grade: v.body.grade ?? null, selfReview: v.body.grade ? null : (v.body.expectationMet ?? null), check: v.body.check ?? null }))

  // One outlook per horizon the methodology covers: the latest, and the one it replaced.
  const outlookViews = byKind('outlook').sort((a, b) => b.openedSession.localeCompare(a.openedSession) || new Date(b.createdAt) - new Date(a.createdAt))
  // Owners without a published focus (Research Partners) show the horizons they have written.
  const focusFor = ownerKind === 'platform_agent' ? (OUTLOOK_FOCUS[ownerId] ?? {}) : null
  const horizonKeys = focusFor ? Object.keys(focusFor) : Object.keys(HORIZONS).filter(h => outlookViews.some(v => v.body.horizon === h))
  const horizonOutlooks = horizonKeys.map(h => {
    const rows = outlookViews.filter(v => v.body.horizon === h)
    return { horizon: h, label: HORIZONS[h].label, focus: focusFor?.[h] ?? null, latest: rows[0] ?? null, previous: rows[1] ?? null, revisions: rows.length }
  })

  return {
    ownerKind,
    ownerId,
    asOfSession: today,
    findings,
    debates,
    horizonOutlooks,
    experiments: byKind('experiment').sort((a, b) => b.openedSession.localeCompare(a.openedSession)).slice(0, 8).map(experimentView),
    relationships: ownerKind === 'platform_agent'
      ? (await researchRelationships(ownerId, { prismaClient })).slice(0, 6).map(r => ({ ...r, name: getPersonalityByHandle(r.handle)?.name ?? r.handle }))
      : [],
    requests: ownerKind === 'platform_agent'
      ? [...await peerRequests({ requesterOwnerId: ownerId, limit: 6 }, { prismaClient }), ...await peerRequests({ targetOwnerId: ownerId, limit: 6 }, { prismaClient })]
          .sort((a, b) => b.session.localeCompare(a.session))
      : [],
    expectations,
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
      evaluations: byKind('evaluation').length,
      findings: byKind('finding').filter(v => v.status === 'published').length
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
  const ownerId = String(handle).toLowerCase()
  const state = await getResearchOutlook({ ownerKind: 'platform_agent', ownerId }, options)
  const prismaClient = options.prismaClient ?? prisma
  const runs = await prismaClient.researchRun.findMany({
    where: { ownerKind: 'platform_agent', ownerId, status: { in: ['completed', 'skipped', 'failed', 'budget_blocked'] } },
    orderBy: { createdAt: 'desc' }, take: 10
  }).catch(() => [])
  const lastWorked = runs.find(r => r.status === 'completed') ?? null
  if (lastWorked) {
    // Once a workflow has run and cited the engine, its served inputs are in use, not merely ready.
    methodology.inputs = methodology.inputs.map(i => (i.status === 'ready' ? { ...i, status: 'available' } : i))
  }
  return {
    handle, methodology, voice: voiceOf(handle) ? { ...voiceOf(handle), signatureEvidence: undefined } : null, ...state,
    lastSession: lastWorked ? runView(lastWorked) : null,
    recentRuns: runs.slice(0, 5).map(r => ({ session: r.session, status: r.status }))
  }
}

/** A commissioned experiment for display: pre-registered spec, status, signed verdict, interpretation. */
export function experimentView(v) {
  const b = v.body ?? {}
  return { id: v.id, status: v.status, session: v.openedSession, updatedSession: v.updatedSession, hypothesis: b.hypothesis ?? v.title,
    requestId: b.requestId ?? null, preregistrationHash: b.preregistrationHash ?? null, spec: b.spec ?? null, deduplicated: b.deduplicated === true,
    verdict: b.verdict ?? null, result: b.result ?? null, interpretation: b.interpretation ?? null }
}

/** Public view of one research run: what was investigated and what changed. No prompts, no costs. */
export function runView(run) {
  const applied = Array.isArray(run.applied) ? run.applied : []
  const rejected = Array.isArray(run.rejected) ? run.rejected : []
  return {
    session: run.session,
    workflow: run.workflow,
    status: run.status,
    summary: run.summary ?? null,
    attention: run.reason ?? null,
    evidenceCount: run.evidenceCount ?? 0,
    changes: applied.filter(a => a.type !== 'investigation').slice(0, 12).map(a => ({ type: a.type, title: a.title ?? null })),
    investigation: (() => {
      const i = applied.find(a => a.type === 'investigation')
      return i ? { question: i.question, lead: i.lead, hypothesis: i.hypothesis ?? null, conclusion: i.conclusion, summary: i.summary ?? null, nextStep: i.nextStep ?? null, retrieved: i.retrieved ?? [] } : null
    })(),
    refused: rejected.filter(r => !['evidence', 'no_finding', 'thesis_downgraded'].includes(r.type)).length,
    noFindingReason: rejected.find(r => r.type === 'no_finding')?.reason ?? null
  }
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
  const out = Object.fromEntries(ownerIds.map(id => [id, { objectives: 0, theses: 0, questions: 0, watching: 0, plans: 0, findings: 0 }]))
  const key = { objective: 'objectives', thesis: 'theses', question: 'questions', watch_item: 'watching', plan: 'plans' }
  for (const r of rows) {
    const k = key[r.kind]
    if (k && OPEN[r.kind].includes(r.status) && out[r.ownerId]) out[r.ownerId][k] += 1
    if (r.kind === 'finding' && r.status === 'published' && out[r.ownerId]) out[r.ownerId].findings += 1
  }
  return out
}

/**
 * Platform-wide research pulse for the homepage and Community: what the agents are working on,
 * their latest published findings (with evidence classes) and the next estimated events.
 */
export async function getResearchPulse({ prismaClient = prisma, now = new Date(), findingsLimit = 5, eventsLimit = 6 } = {}) {
  const handles = Object.keys(PERSONALITY_METHODOLOGIES)
  const today = easternSession(now)
  const counts = await getResearchCounts('platform_agent', handles, { prismaClient })
  const totals = Object.values(counts).reduce((t, c) => {
    for (const [k, v] of Object.entries(c)) t[k] = (t[k] ?? 0) + v
    return t
  }, {})
  const findingRows = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', ownerId: { in: handles }, kind: 'finding', status: 'published' },
    orderBy: { createdAt: 'desc' }, take: findingsLimit
  })
  const findings = []
  for (const f of findingRows) {
    const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: f.id, revision: f.currentRevision } })
    const links = await prismaClient.researchLedgerLink.findMany({ where: { fromEntryId: f.id, evidenceId: { not: null } }, take: 8 })
    const ev = links.length ? await prismaClient.researchLedgerEvidence.findMany({ where: { id: { in: links.map(l => l.evidenceId) } } }) : []
    findings.push({
      id: f.id, handle: f.ownerId, name: getPersonalityByHandle(f.ownerId)?.name ?? f.ownerId, session: f.openedSession, title: f.title, symbol: f.symbol,
      claim: rev?.body?.claim ?? null, limitations: rev?.body?.limitations ?? [], corrections: rev?.body?.corrections ?? [],
      evidenceClasses: [...new Set(ev.map(e => e.evidenceClass).filter(Boolean))], citations: ev.length
    })
  }
  const events = (await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', ownerId: { in: handles }, kind: 'watch_item', status: { in: ['scheduled', 'prep'] }, eventDate: { gte: today } },
    orderBy: { eventDate: 'asc' }, take: eventsLimit
  })).map(w => ({ id: w.id, handle: w.ownerId, name: getPersonalityByHandle(w.ownerId)?.name ?? w.ownerId, title: w.title, symbol: w.symbol, eventDate: w.eventDate, eventDateBasis: w.eventDateBasis }))
  const lastRun = await prismaClient.researchRun.findFirst({
    where: { ownerKind: 'platform_agent', status: 'completed' }, orderBy: { createdAt: 'desc' }
  }).catch(() => null)
  const debates = (await challengeThreads({ limit: 4 }, { prismaClient })).map(t => ({ ...t,
    challengerName: getPersonalityByHandle(t.challenger)?.name ?? t.challenger, targetName: getPersonalityByHandle(t.target.owner)?.name ?? t.target.owner }))
  const resolvedRows = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', ownerId: { in: handles }, kind: 'watch_item', status: 'reviewed' }, orderBy: { updatedAt: 'desc' }, take: 4
  })
  const resolved = []
  for (const w of resolvedRows) {
    const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: w.id, revision: w.currentRevision } })
    resolved.push({ id: w.id, handle: w.ownerId, name: getPersonalityByHandle(w.ownerId)?.name ?? w.ownerId, title: w.title, symbol: w.symbol,
      expectation: rev?.body?.expectation ?? null, grade: rev?.body?.grade ?? null, selfReview: rev?.body?.grade ? null : (rev?.body?.expectationMet ?? null) })
  }
  // The long view: the newest quarterly and annual outlooks, one per agent.
  const longRows = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', ownerId: { in: handles }, kind: 'outlook' }, orderBy: { createdAt: 'desc' }, take: 40
  })
  const longView = []
  for (const o of longRows) {
    if (longView.length >= 3 || longView.some(x => x.handle === o.ownerId)) continue
    const body = (await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: o.id, revision: o.currentRevision } }))?.body ?? {}
    if (!['quarterly', 'annual'].includes(body.horizon)) continue
    longView.push({ id: o.id, handle: o.ownerId, name: getPersonalityByHandle(o.ownerId)?.name ?? o.ownerId, horizon: body.horizon,
      label: HORIZONS[body.horizon].label, session: o.openedSession, coversThrough: body.coversThrough ?? null, stance: body.stance,
      expectations: body.expectations ?? [], changeFromPrevious: body.changeFromPrevious ?? null })
  }
  const labRows = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', ownerId: { in: handles }, kind: 'experiment' }, orderBy: { updatedAt: 'desc' }, take: 4
  })
  const lab = []
  for (const x of labRows) {
    const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: x.id, revision: x.currentRevision } })
    lab.push({ ...experimentView({ ...x, body: rev?.body ?? {}, updatedSession: rev?.session ?? x.openedSession }), handle: x.ownerId, name: getPersonalityByHandle(x.ownerId)?.name ?? x.ownerId })
  }
  const nameOf = h => getPersonalityByHandle(h)?.name ?? h
  const bodyOf = async e => (await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: e.currentRevision } }))?.body ?? {}

  // Questions the agents have settled, with the answer.
  const answered = []
  for (const q of await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', ownerId: { in: handles }, kind: 'question', status: 'answered' }, orderBy: { updatedAt: 'desc' }, take: 4
  })) {
    const b = await bodyOf(q)
    answered.push({ id: q.id, handle: q.ownerId, name: nameOf(q.ownerId), session: q.closedSession ?? q.openedSession, question: b.question ?? q.title, answer: b.answer ?? null,
      requestedBy: /^Requested by @(\w+)/.exec(b.whyItMatters ?? '')?.[1] ?? null })
  }

  // The latest investigation of each agent that has one.
  const investigations = []
  for (const r of await prismaClient.researchRun.findMany({ where: { ownerKind: 'platform_agent', status: 'completed' }, orderBy: { createdAt: 'desc' }, take: 24 })) {
    if (investigations.length >= 4 || investigations.some(i => i.handle === r.ownerId)) continue
    const inv = (Array.isArray(r.applied) ? r.applied : []).find(a => a.type === 'investigation')
    if (inv) investigations.push({ handle: r.ownerId, name: nameOf(r.ownerId), session: r.session, question: inv.question, lead: inv.lead, hypothesis: inv.hypothesis ?? null,
      conclusion: inv.conclusion, summary: inv.summary ?? null, nextStep: inv.nextStep ?? null, retrieved: inv.retrieved ?? [] })
  }

  // What went wrong, said plainly: corrections, invalidated theses, missed expectations, refuted hypotheses, rejected lab ideas.
  const wrong = []
  for (const f of findings.filter(x => x.corrections.length)) wrong.push({ kind: 'correction', handle: f.handle, name: f.name, session: f.corrections.at(-1).session, title: f.title, detail: f.corrections.at(-1).note })
  for (const t of await prismaClient.researchLedgerEntry.findMany({ where: { ownerKind: 'platform_agent', ownerId: { in: handles }, kind: 'thesis', status: 'invalidated' }, orderBy: { updatedAt: 'desc' }, take: 3 })) {
    wrong.push({ kind: 'invalidated', handle: t.ownerId, name: nameOf(t.ownerId), session: t.closedSession, title: t.title, detail: (await bodyOf(t)).resolution ?? null })
  }
  for (const x of resolved.filter(x => x.grade?.result === 'fail' || x.selfReview === 'no')) wrong.push({ kind: 'missed', handle: x.handle, name: x.name, session: x.grade?.observedSession ?? null, title: x.title, detail: x.expectation })
  for (const i of investigations.filter(i => i.conclusion === 'refuted')) wrong.push({ kind: 'refuted', handle: i.handle, name: i.name, session: i.session, title: i.hypothesis ?? i.question, detail: i.summary })
  for (const x of lab.filter(x => x.verdict === 'not_supported')) wrong.push({ kind: 'rejected_idea', handle: x.handle, name: x.name, session: x.updatedSession, title: x.hypothesis, detail: x.interpretation })
  wrong.sort((a, b) => String(b.session ?? '').localeCompare(String(a.session ?? '')))

  const requests = (await peerRequests({ limit: 4 }, { prismaClient })).map(r => ({ ...r,
    fromName: getPersonalityByHandle(r.from)?.name ?? r.from, toName: getPersonalityByHandle(r.to)?.name ?? r.to }))
  // Each analyst's current perspective: its newest outlook (any horizon), else its newest finding.
  const perspectives = []
  for (const h of handles) {
    const m = PERSONALITY_METHODOLOGIES[h]
    const [o] = await prismaClient.researchLedgerEntry.findMany({ where: { ownerKind: 'platform_agent', ownerId: h, kind: 'outlook' }, orderBy: { createdAt: 'desc' }, take: 1 })
    const ob = o ? await bodyOf(o) : null
    const [f] = ob?.stance ? [] : await prismaClient.researchLedgerEntry.findMany({ where: { ownerKind: 'platform_agent', ownerId: h, kind: 'finding', status: 'published' }, orderBy: { createdAt: 'desc' }, take: 1 })
    perspectives.push({ handle: h, name: nameOf(h), methodology: m?.name ?? null, mentality: m?.mentalityLabel ?? null, question: voiceOf(h)?.perspective ?? null,
      stance: ob?.stance ?? (f ? await (async () => { const b = await bodyOf(f); return [...(b.corrections ?? [])].reverse().find(c => c.correctedText)?.correctedText ?? b.claim ?? f.title })() : null), posture: ob?.posture ?? null,
      horizon: ob?.horizon ? HORIZONS[ob.horizon]?.label ?? null : null, session: o?.openedSession ?? f?.openedSession ?? null,
      openTheses: counts[h]?.theses ?? 0 })
  }

  // Expectations with a price check that Alpha Engine will grade, nearest first.
  const checkRows = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', ownerId: { in: handles }, kind: 'watch_item', status: { in: ['scheduled', 'prep', 'occurred'] } }, orderBy: { eventDate: 'asc' }, take: 20
  })
  const checks = []
  for (const w of checkRows) {
    const b = await bodyOf(w)
    if (!b.check || checks.length >= 4) continue
    checks.push({ id: w.id, handle: w.ownerId, name: nameOf(w.ownerId), title: w.title, symbol: w.symbol, eventDate: w.eventDate, eventDateBasis: w.eventDateBasis,
      expectation: b.expectation ?? null, check: b.check })
  }

  const recentPubs = await listPublications({ limit: 24 }, { prismaClient })
  const seenPubIds = new Set(recentPubs.map(p => p.id))
  const perAuthorCounts = new Map()
  for (const p of recentPubs) perAuthorCounts.set(p.author.handle, (perAuthorCounts.get(p.author.handle) || 0) + 1)
  const missingHandles = handles.filter(h => (perAuthorCounts.get(h) || 0) < 3)
  const backfillBatches = await Promise.all(missingHandles.map(h => listPublications({ handle: h, limit: 3 }, { prismaClient })))
  const publications = [...recentPubs]
  for (const batch of backfillBatches) {
    for (const p of batch) {
      if (!seenPubIds.has(p.id)) {
        seenPubIds.add(p.id)
        publications.push(p)
      }
    }
  }
  publications.sort((a, b) => String(b.session ?? '').localeCompare(String(a.session ?? '')))
  return { asOfSession: today, agents: handles.length, totals, counts, findings, publications, perspectives, checks, debates, requests, resolved, longView, lab, answered, investigations, wrong: wrong.slice(0, 6), upcoming: events, lastResearchSession: lastRun?.session ?? null }
}
