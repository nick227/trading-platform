/**
 * Records Alpha Engine's independent grades on expectation checks. Before the analysts run, every
 * watch item with a check, no grade yet, and an anchor date that has arrived is sent to AE's
 * stateless grader through the evidence gateway. Graded and void results are written by the system
 * actor (agents can never grade themselves), cited as measured engine evidence, and the watch item
 * is closed as reviewed. Pending checks are simply asked about again next session.
 */
import prisma from '../../loaders/prisma.js'
import { gradeExpectationChecks, MAX_GRADE_BATCH, MAX_GRADED_HORIZON } from '../ai/evidence/alphaEngineEvidenceGateway.js'
import { linkEntries, recordEvidence, reviseEntry } from '../researchLedger/ledger.js'

const VALUE = Object.freeze({
  close_within_range: v => `$${v.toFixed(2)}`,
  relative_return_within_range: v => `${(v * 100).toFixed(1)}%`,
  vix_within_range: v => v.toFixed(1),
  realized_vol_within_range: v => `${(v * 100).toFixed(1)}%`,
  fundamental_metric_within_range: v => (Math.abs(v) >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(+v.toFixed(3)))
})
const NOUN = Object.freeze({
  close_within_range: 'closed at', relative_return_within_range: 'returned', vix_within_range: 'VIX closed at',
  realized_vol_within_range: 'realized volatility was', fundamental_metric_within_range: 'reported'
})

/** One plain sentence for the reviewed watch item's outcome. */
export function gradeOutcome(check, grade) {
  if (grade.result === 'void') return `Alpha Engine could not grade this check${grade.reason ? ` (${String(grade.reason).replace(/_/g, ' ')})` : ''}.`
  if (check.metric === 'vix_term_structure_state') {
    return `The VIX curve was ${grade.observedState ?? 'unknown'} on ${grade.observedSession}; the expectation was ${check.expectedState}. ${grade.result === 'pass' ? 'Passed' : 'Missed'}, graded by Alpha Engine.`
  }
  const f = VALUE[check.metric] ?? (v => String(v))
  const range = `${f(check.lower)}–${f(check.upper)}`
  const where = grade.result === 'pass' ? `inside the expected ${range}`
    : `${grade.evaluation?.missDirection === 'below' ? 'below' : grade.evaluation?.missDirection === 'above' ? 'above' : 'outside'} the expected ${range}`
  const value = grade.observedClose == null ? '' : ` ${f(grade.observedClose)}`
  return `${check.symbol} ${NOUN[check.metric] ?? 'measured'}${value} on ${grade.observedSession}, ${where}. ${grade.result === 'pass' ? 'Passed' : 'Missed'}, graded by Alpha Engine.`
}

function requestFor(entry, check) {
  return {
    ...check,
    id: entry.id,
    anchorBasis: entry.eventDateBasis === 'estimated' ? 'estimated' : entry.eventDateBasis === 'confirmed' ? 'confirmed' : 'unspecified'
  }
}

export async function syncExpectationGrades({ engine, session, prismaClient = prisma, log = null }) {
  const rows = await prismaClient.researchLedgerEntry.findMany({
    where: { kind: 'watch_item', status: { in: ['scheduled', 'prep', 'occurred'] }, eventDate: { lte: session } },
    orderBy: { eventDate: 'asc' }, take: 400
  })
  const open = []
  for (const e of rows) {
    const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: e.currentRevision } })
    const body = rev?.body ?? {}
    if (!body.check || body.grade || body.check.anchorSession > session) continue
    if (body.check.horizonSessions > MAX_GRADED_HORIZON) continue
    open.push({ entry: e, body })
    if (open.length >= MAX_GRADE_BATCH) break
  }
  if (!open.length) return { status: 'none', graded: [] }

  const read = await gradeExpectationChecks(engine, open.map(o => requestFor(o.entry, o.body.check)))
  if (read.status !== 'available') {
    log?.warn?.(`[grade_sync] ${read.status}: ${read.reason ?? ''}`)
    return { status: read.status, reason: read.reason ?? null, graded: [] }
  }
  const byId = new Map(read.grades.map(g => [g.id, g]))
  const graded = []
  for (const { entry, body } of open) {
    const g = byId.get(entry.id)
    if (!g || g.status === 'pending' || !g.result || !g.sourceRef) continue
    const grade = {
      result: g.result, observedClose: g.observedClose, observedSession: g.observedSession, source: 'alpha-engine',
      sourceRef: g.sourceRef, reason: g.reason,
      ...(g.anchorClose != null ? { anchorClose: g.anchorClose } : {}),
      ...(g.observedState ? { observedState: g.observedState } : {}),
      ...(g.evaluation ? { evaluation: g.evaluation } : {}),
      ...(g.baseline ? { baseline: g.baseline } : {})
    }
    const outcome = gradeOutcome(body.check, grade)
    try {
      let revision = entry.currentRevision
      if (entry.status !== 'occurred') {
        const r = await reviseEntry({ entryId: entry.id, expectedRevision: revision, session, status: 'occurred', actor: 'system',
          reason: 'alpha-engine-grade: the event date passed' }, { prismaClient })
        revision = r.revision
      }
      await reviseEntry({ entryId: entry.id, expectedRevision: revision, session, status: 'reviewed', actor: 'system',
        body: { grade, outcome }, reason: `alpha-engine-grade:${grade.result}` }, { prismaClient })
      const { evidence } = await recordEvidence({ ownerKind: entry.ownerKind, ownerId: entry.ownerId, sourceKind: 'engine',
        sourceRef: grade.sourceRef, session, title: `Alpha Engine grade: ${entry.title}`.slice(0, 300), summary: outcome,
        evidenceClass: 'measured',
        provenance: { contract: 'alpha-engine-check-grades/v1', check: body.check, result: grade.result, observedSession: grade.observedSession, holdoutUsed: false } },
      { prismaClient })
      for (const fromEntryId of [entry.id, entry.parentId].filter(Boolean)) {
        await linkEntries({ fromEntryId, evidenceId: evidence.id, relation: 'informs', session, note: `Alpha Engine grade: ${grade.result}` }, { prismaClient }).catch(() => null)
      }
      graded.push({ entryId: entry.id, owner: entry.ownerId, title: entry.title, result: grade.result })
    } catch (error) {
      // A concurrent revision is retried next session; the grade itself is deterministic.
      log?.warn?.(`[grade_sync] ${entry.id}: ${error.message}`)
    }
  }
  return { status: 'ran', graded, pending: open.length - graded.length }
}
