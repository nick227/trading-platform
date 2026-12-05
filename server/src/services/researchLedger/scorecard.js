/**
 * A research scorecard for one agent over a period, computed from the ledger and research runs
 * only (never from the agent's own claims). Self-evaluations must cite it: it is where recurring
 * mistakes (refusals by type), unsupported assumptions (theses that failed or lacked support) and
 * outcome quality (graded expectations, challenge outcomes, lab verdicts) come from.
 */
import prisma from '../../loaders/prisma.js'
import { challengeThreads } from './threads.js'

const REFUSAL_LABELS = Object.freeze({
  outlook_expectation: 'expectations written without a number or threshold',
  outlook_check: 'price checks without usable bounds',
  watch_check: 'watch-item checks without usable bounds',
  thesis_downgraded: 'theses marked active without supporting evidence',
  finding: 'findings without evidence or a parent',
  finding_off_method: "findings that did not rest on the methodology's own evidence",
  question: 'answers without evidence',
  thesis: 'thesis changes citing unknown evidence',
  challenge: 'challenges without evidence',
  response: 'challenge replies without reasons',
  response_action: 'replies claiming a thesis revision that did not happen',
  experiment: 'experiments outside the lab vocabulary or without a question',
  outlook: 'outlooks that skipped what changed, or wrong horizons',
  watch_item: 'watch items missing a symbol, date or measurable expectation',
  builds: 'citations of unknown peer findings',
  request: 'requests to unknown agents or without a question'
})

export async function researchScorecard(handle, { from, to }, { prismaClient = prisma } = {}) {
  const inPeriod = s => s && s >= from && s <= to
  const entries = await prismaClient.researchLedgerEntry.findMany({ where: { ownerKind: 'platform_agent', ownerId: handle }, take: 1000 })
  const ids = entries.map(e => e.id)
  const revisions = ids.length ? await prismaClient.researchLedgerRevision.findMany({ where: { entryId: { in: ids } }, take: 4000 }) : []
  const latest = new Map()
  for (const r of revisions) if (!latest.has(r.entryId) || r.revision > latest.get(r.entryId).revision) latest.set(r.entryId, r)
  const bodyOf = e => latest.get(e.id)?.body ?? {}
  const of = kind => entries.filter(e => e.kind === kind)

  const findings = of('finding')
  const corrected = findings.filter(f => (bodyOf(f).corrections ?? []).some(c => inPeriod(c.session)))
  const theses = of('thesis')
  const closedIn = status => theses.filter(t => t.status === status && inPeriod(t.closedSession)).length
  const invalidated = theses.filter(t => t.status === 'invalidated' && inPeriod(t.closedSession))
  const revisedTheses = new Set(revisions.filter(r => r.revision > 1 && inPeriod(r.session) && theses.some(t => t.id === r.entryId)).map(r => r.entryId))

  const expectations = of('watch_item').filter(w => w.status === 'reviewed' && inPeriod(w.closedSession ?? latest.get(w.id)?.session))
  const graded = expectations.map(bodyOf).filter(b => b.grade)
  const selfReviewed = expectations.map(bodyOf).filter(b => !b.grade && b.expectationMet)

  const received = (await challengeThreads({ targetOwnerId: handle, limit: 100 }, { prismaClient })).filter(t => inPeriod(t.session))
  const made = (await challengeThreads({ challengerOwnerId: handle, limit: 100 }, { prismaClient })).filter(t => inPeriod(t.session))
  const replyBy = (t, h) => t.replies.find(r => r.by === h)

  const runs = (await prismaClient.researchRun.findMany({ where: { ownerKind: 'platform_agent', ownerId: handle }, take: 400 })).filter(r => inPeriod(r.session))
  const refusals = {}
  const investigations = {}
  for (const r of runs) {
    for (const x of Array.isArray(r.rejected) ? r.rejected : []) if (REFUSAL_LABELS[x.type]) refusals[x.type] = (refusals[x.type] ?? 0) + 1
    const inv = (Array.isArray(r.applied) ? r.applied : []).find(a => a.type === 'investigation')
    if (inv) investigations[inv.conclusion] = (investigations[inv.conclusion] ?? 0) + 1
  }
  const experiments = of('experiment').filter(x => inPeriod(x.openedSession) || inPeriod(latest.get(x.id)?.session))
  const verdicts = {}
  for (const x of experiments) { const v = bodyOf(x).verdict; if (v) verdicts[v] = (verdicts[v] ?? 0) + 1 }

  return {
    period: { from, to },
    sessions: { completed: runs.filter(r => r.status === 'completed').length, budgetBlocked: runs.filter(r => r.status === 'budget_blocked').length, failed: runs.filter(r => r.status === 'failed').length },
    findings: { published: findings.filter(f => inPeriod(f.openedSession)).length, corrected: corrected.length, retracted: findings.filter(f => f.status === 'retracted' && inPeriod(f.closedSession)).length },
    theses: { opened: theses.filter(t => inPeriod(t.openedSession)).length, revised: revisedTheses.size, confirmed: closedIn('confirmed'), invalidated: invalidated.length, abandoned: closedIn('abandoned'), expired: closedIn('expired') },
    expectations: {
      gradedByAlphaEngine: graded.length, passed: graded.filter(b => b.grade.result === 'pass').length, missed: graded.filter(b => b.grade.result === 'fail').length,
      selfReviewed: selfReviewed.length, selfReportedMet: selfReviewed.filter(b => b.expectationMet === 'yes').length
    },
    challengesReceived: { total: received.length, accepted: received.filter(t => ['accept', 'partially_accept'].includes(replyBy(t, handle)?.stance)).length,
      rebutted: received.filter(t => replyBy(t, handle)?.stance === 'rebut').length, unanswered: received.filter(t => !replyBy(t, handle)).length },
    challengesMade: { total: made.length, accepted: made.filter(t => ['accept', 'partially_accept'].includes(replyBy(t, t.target.owner)?.stance)).length,
      rebutted: made.filter(t => replyBy(t, t.target.owner)?.stance === 'rebut').length, withdrawn: made.filter(t => t.status === 'withdrawn').length },
    investigations,
    experiments: { commissioned: experiments.filter(x => inPeriod(x.openedSession)).length, verdicts },
    refusals: Object.entries(refusals).sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, count, label: REFUSAL_LABELS[type] })),
    failedAssumptions: invalidated.flatMap(t => (bodyOf(t).assumptions ?? []).map(a => ({ thesis: t.title, assumption: a }))).slice(0, 8)
  }
}

/** One line per scorecard section, for the agent's prompt. */
export function scorecardText(s) {
  const kv = o => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'
  return [
    `Period ${s.period.from} to ${s.period.to}. Sessions: ${kv(s.sessions)}.`,
    `Findings: ${kv(s.findings)}. Theses: ${kv(s.theses)}.`,
    `Expectations: ${kv(s.expectations)}.`,
    `Challenges received: ${kv(s.challengesReceived)}. Challenges made: ${kv(s.challengesMade)}.`,
    `Investigation conclusions: ${kv(s.investigations)}. Experiments: commissioned ${s.experiments.commissioned}, verdicts ${kv(s.experiments.verdicts)}.`,
    `Proposals refused by validation: ${s.refusals.length ? s.refusals.map(r => `${r.count}x ${r.label}`).join('; ') : 'none'}.`,
    `Assumptions behind invalidated theses: ${s.failedAssumptions.length ? s.failedAssumptions.map(a => `"${a.assumption}" (${a.thesis})`).join('; ') : 'none'}.`
  ].join('\n')
}
