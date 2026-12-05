/**
 * Research history: a readable, longitudinal record of how one agent's understanding changed.
 * Built from every ledger revision (never rewritten): theses opened, restated and closed (with the
 * statement before and after), findings and their corrections, outlook revisions per horizon,
 * investigations and their conclusions, challenges, graded expectations, lab verdicts and
 * self-evaluations. Also lists what did not hold up, so failures stay as visible as successes.
 */
import prisma from '../../loaders/prisma.js'
import { challengeThreads } from './threads.js'

const CLOSED_THESIS = Object.freeze({ confirmed: 'confirmed', invalidated: 'invalidated', expired: 'expired', abandoned: 'abandoned' })

function weekOf(session) {
  const d = new Date(`${session}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

export async function researchHistory({ ownerKind = 'platform_agent', ownerId, limit = 120 }, { prismaClient = prisma } = {}) {
  const entries = await prismaClient.researchLedgerEntry.findMany({ where: { ownerKind, ownerId }, take: 1000 })
  const byId = new Map(entries.map(e => [e.id, e]))
  const ids = entries.map(e => e.id)
  const revisions = ids.length
    ? (await prismaClient.researchLedgerRevision.findMany({ where: { entryId: { in: ids } }, take: 6000 }))
      .sort((a, b) => a.entryId.localeCompare(b.entryId) || a.revision - b.revision)
    : []
  const events = []
  const push = (session, type, entry, text, extra = {}) => events.push({ session, type, entryId: entry?.id ?? null, title: entry?.title ?? null, symbol: entry?.symbol ?? null, text, ...extra })

  const prevOf = new Map()
  for (const r of revisions) {
    const e = byId.get(r.entryId)
    if (!e) continue
    const prev = prevOf.get(r.entryId) ?? null
    prevOf.set(r.entryId, r)
    const b = r.body ?? {}
    const pb = prev?.body ?? {}
    switch (e.kind) {
      case 'thesis':
        if (!prev) push(r.session, 'thesis_opened', e, b.statement ?? null, { conviction: b.conviction ?? null })
        else if (CLOSED_THESIS[r.status] && prev.status !== r.status) push(r.session, `thesis_${r.status}`, e, b.resolution ?? null, { statementBefore: pb.statement ?? null })
        else if (b.statement && b.statement !== pb.statement) push(r.session, 'thesis_restated', e, b.statement, { statementBefore: pb.statement ?? null, conviction: b.conviction ?? null, convictionBefore: pb.conviction ?? null, reason: r.reason ?? null })
        else if (r.status !== prev.status) push(r.session, 'thesis_status', e, `${prev.status} → ${r.status}`)
        else if (b.conviction != null && b.conviction !== pb.conviction) push(r.session, 'thesis_conviction', e, null, { conviction: b.conviction, convictionBefore: pb.conviction ?? null })
        break
      case 'finding':
        if (!prev) push(r.session, 'finding', e, b.claim ?? null)
        else if ((b.corrections ?? []).length > (pb.corrections ?? []).length) {
          const c = b.corrections.at(-1)
          push(c.session ?? r.session, 'correction', e, c.note, { correctedText: c.correctedText ?? null, by: c.byHandle ? `@${c.byHandle}` : c.by })
        } else if (r.status === 'retracted' && prev.status !== 'retracted') push(r.session, 'retraction', e, b.retraction ?? null)
        break
      case 'outlook':
        if (b.horizon) push(r.session, 'outlook', e, b.stance ?? null, { horizon: b.horizon, changeFromPrevious: b.changeFromPrevious ?? null })
        break
      case 'question':
        if (!prev) push(r.session, 'question_opened', e, b.question ?? null, { requestedBy: /^Requested by @(\w+)/.exec(b.whyItMatters ?? '')?.[1] ?? null })
        else if (r.status === 'answered' && prev.status !== 'answered') push(r.session, 'question_answered', e, b.answer ?? null, { question: b.question ?? null })
        break
      case 'watch_item':
        if (r.status === 'reviewed' && prev?.status !== 'reviewed') push(r.session, 'expectation_resolved', e, b.expectation ?? null, { grade: b.grade?.result ?? null, selfReview: b.grade ? null : (b.expectationMet ?? null) })
        else if (b.grade && !pb.grade) push(b.grade.observedSession ?? r.session, 'expectation_resolved', e, b.expectation ?? null, { grade: b.grade.result })
        break
      case 'experiment':
        if (!prev) push(r.session, 'experiment_commissioned', e, b.hypothesis ?? null)
        else if (b.verdict && !pb.verdict) push(r.session, 'experiment_result', e, b.hypothesis ?? null, { verdict: b.verdict })
        else if (b.interpretation && !pb.interpretation) push(r.session, 'experiment_interpreted', e, b.interpretation, { verdict: b.verdict ?? null })
        break
      case 'evaluation':
        if (!prev) push(r.session, 'self_evaluation', e, b.summary ?? null, { mistakes: b.recurringMistakes ?? [], changes: b.changes ?? [] })
        break
      case 'response':
        if (!prev) push(r.session, 'challenge_reply', e, b.response ?? null, { stance: b.stance ?? null, thesisAction: b.thesisAction ?? null, challenger: b.challenger ?? null })
        break
      default:
    }
  }
  for (const t of await challengeThreads({ targetOwnerId: ownerId, limit: 50 }, { prismaClient })) {
    events.push({ session: t.session, type: 'challenged', entryId: t.target.id, title: t.target.title, symbol: t.target.symbol, text: t.argument, by: t.challenger })
  }
  const runs = await prismaClient.researchRun.findMany({ where: { ownerKind, ownerId, status: 'completed' }, take: 400 })
  for (const r of runs) {
    const inv = (Array.isArray(r.applied) ? r.applied : []).find(a => a.type === 'investigation')
    if (inv) events.push({ session: r.session, type: 'investigation', entryId: inv.questionId ?? null, title: inv.question, symbol: null, text: inv.summary ?? null, hypothesis: inv.hypothesis ?? null, conclusion: inv.conclusion })
  }

  events.sort((a, b) => b.session.localeCompare(a.session))
  const kept = events.slice(0, limit)
  const weeks = []
  for (const ev of kept) {
    const w = weekOf(ev.session)
    if (weeks.at(-1)?.week !== w) weeks.push({ week: w, events: [] })
    weeks.at(-1).events.push(ev)
  }

  // What did not hold up: kept in full, never trimmed by the timeline limit.
  const didNotHold = events.filter(e => ['thesis_invalidated', 'thesis_abandoned', 'thesis_expired', 'correction', 'retraction'].includes(e.type) ||
    (e.type === 'investigation' && e.conclusion === 'refuted') || (e.type === 'experiment_result' && e.verdict === 'not_supported') ||
    (e.type === 'expectation_resolved' && (e.grade === 'fail' || e.selfReview === 'no')))

  return {
    ownerKind, ownerId,
    since: events.at(-1)?.session ?? null,
    counts: {
      events: events.length,
      thesesOpened: events.filter(e => e.type === 'thesis_opened').length,
      restated: events.filter(e => e.type === 'thesis_restated').length,
      didNotHold: didNotHold.length
    },
    weeks,
    didNotHold
  }
}
