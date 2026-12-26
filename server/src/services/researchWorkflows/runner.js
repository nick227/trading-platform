import { USER_FACING_RANGE_HORIZONS } from '../alphaEngine/rangeHorizons.js'
/**
 * One research session for one platform personality.
 *
 *  1. Deterministic sweep (system actor): watch items whose date has passed become "occurred".
 *  2. Attention: run on the workflow's days, on the first session, or when work is due.
 *  3. Evidence pack from the consolidated Alpha Engine gateway (+ filings / peer theses).
 *  4. One budget-gated model call (research audience: per-agent cap inside the aggregate ceiling).
 *  5. Validated ledger operations: theses, questions, events, findings, challenges, outlook.
 *     The model may cite only evidence in the pack; uncited conclusions are refused.
 *  6. Published findings are projected into the public research feed; the run is logged.
 *
 * Nothing here can place, size or schedule a trade. Plans are not an available operation.
 */
import prisma from '../../loaders/prisma.js'
import { createEntry, reviseEntry, recordEvidence, linkEntries } from '../researchLedger/ledger.js'
import { citeEngineEvidence } from '../researchLedger/engineEvidence.js'
import { correctFinding } from '../researchLedger/corrections.js'
import { challengeThreads } from '../researchLedger/threads.js'
import { peerFindings, peerRequests } from '../researchLedger/collaboration.js'
import { PERSONALITY_METHODOLOGIES } from '../researchLedger/methodologies.js'
import { buildExperimentRequest, labCatalogText } from './experiments.js'
import { resultSummary, syncCommissionedExperiments } from './labSync.js'
import { commissionExperiment } from '../ai/evidence/alphaEngineEvidenceGateway.js'
import { researchScorecard, scorecardText } from '../researchLedger/scorecard.js'
import { allowedSymbols, buildPlanPrompt, investigationHistoryLines, investigationLeads, mergeRequest, normalizePlan } from './investigation.js'
import { HORIZONS, coversThrough, dueHorizons, horizonsFor, latestOutlook } from './horizons.js'
import { getMethodology } from '../researchLedger/methodologies.js'
import { buildPublicResearchPublication } from '../community/profileDomain.js'
import { guardedModelCall, isSpendBlock } from '../ai/aiProviderCall.js'
import { buildEvidencePack } from './evidencePack.js'
import { offeredRecord } from '../evidence/evidenceProvenance.js'
import { weekday } from './workflows.js'
import { agentProfile } from './owners.js'

export const DEFAULT_RESEARCH_MODEL = 'gpt-4o-mini'
// A different model needs its prices set too (RESEARCH_INPUT/OUTPUT_USD_PER_MILLION), or usage is under-counted.
export function researchModel(env = process.env) {
  const m = env.RESEARCH_MODEL || DEFAULT_RESEARCH_MODEL
  if (m !== DEFAULT_RESEARCH_MODEL && !(env.RESEARCH_INPUT_USD_PER_MILLION && env.RESEARCH_OUTPUT_USD_PER_MILLION)) {
    throw new Error(`RESEARCH_MODEL ${m} needs RESEARCH_INPUT_USD_PER_MILLION and RESEARCH_OUTPUT_USD_PER_MILLION`)
  }
  return m
}
const LIMITS = { openTheses: 2, openQuestions: 3, openWatch: 4, findings: 2, challenges: 2, revisions: 6, responses: 4, corrections: 2 }
const RELATIONS = ['supports', 'contradicts', 'informs']
const EVENT_TYPES = ['earnings', 'macro', 'filing', 'price_condition', 'regime', 'scheduled_review', 'other']
const OPEN = {
  objective: ['active', 'paused'], thesis: ['forming', 'investigating', 'active', 'under_review'],
  question: ['open', 'investigating'], watch_item: ['scheduled', 'prep', 'occurred']
}
const SESSION = /^\d{4}-\d{2}-\d{2}$/

const addDays = (s, n) => { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
// Rejects empty text and echoed schema placeholders ("...", "<...>", "measurable").
const concrete = v => typeof v === 'string' && v.trim().length >= 12 && !/^<.*>$/.test(v.trim()) && !/^(\.\.\.|measurable|tbd|n\/a)$/i.test(v.trim())
// Public prose must not carry internal evidence refs ("E3", "(E1, E2)", "E1-E5"): strip them.
const REF = String.raw`E\d{1,2}`
const REF_GROUP = new RegExp(String.raw`\s*\((?:see\s+)?${REF}(?:\s*(?:[-–,/]|and)\s*${REF})*\)`, 'g')
const REF_LIST = new RegExp(String.raw`\b${REF}(?:\s*(?:[-–,/]|and)\s*${REF})*\b`, 'g')
export function stripRefs(text) {
  if (typeof text !== 'string') return text
  return text.replace(REF_GROUP, '').replace(REF_LIST, 'the cited evidence')
    .replace(/\bP\d{1,2}\b/g, 'the challenged thesis').replace(/\s{2,}/g, ' ').trim()
}
function scrub(value) {
  if (typeof value === 'string') return stripRefs(value)
  if (Array.isArray(value)) return value.map(scrub)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, ['evidence', 'objective', 'thesis', 'answers', 'question', 'watch', 'target', 'ref'].includes(k) ? v : scrub(v)]))
  }
  return value
}
const strList = (v, n, max) => (Array.isArray(v) ? v.map(x => str(x, max)).filter(Boolean).slice(0, n) : [])

async function loadState(profile, prismaClient) {
  const handle = profile.ownerId
  const rows = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: profile.ownerKind, ownerId: handle }, orderBy: { createdAt: 'asc' }, take: 400
  })
  const withBody = async r => {
    const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: r.id, revision: r.currentRevision } })
    return { ...r, body: rev?.body ?? {} }
  }
  const open = async kind => Promise.all(rows.filter(r => r.kind === kind && OPEN[kind].includes(r.status)).map(withBody))
  // Continuity: what the agent concluded before, how its expectations turned out, and the debate
  // around its theses (challenges it received and replies to challenges it made).
  const findings = await Promise.all(rows.filter(r => r.kind === 'finding' && r.status === 'published').slice(-5).map(withBody))
  const resolved = await Promise.all(rows.filter(r => r.kind === 'watch_item' && r.status === 'reviewed').slice(-6).map(withBody))
  const answered = await Promise.all(rows.filter(r => r.kind === 'question' && r.status === 'answered').slice(-4).map(withBody))
  const experiments = await Promise.all(rows.filter(r => r.kind === 'experiment').slice(-6).map(withBody))
  const evaluations = await Promise.all(rows.filter(r => r.kind === 'evaluation').slice(-2).map(withBody))
  const firstActivity = rows.filter(r => r.kind !== 'objective').map(r => r.openedSession).sort()[0] ?? null
  // Debate and requests exist only between platform agents; partners read published findings as context.
  const c = profile.collaborate
  const incoming = c ? await challengeThreads({ targetOwnerId: handle }, { prismaClient }) : []
  const outgoing = c ? await challengeThreads({ challengerOwnerId: handle }, { prismaClient }) : []
  const peerWork = await peerFindings(handle, { prismaClient })
  const requestsMade = c ? await peerRequests({ requesterOwnerId: handle }, { prismaClient }) : []
  const requestsReceived = c ? (await peerRequests({ targetOwnerId: handle }, { prismaClient })).filter(r => ['open', 'investigating'].includes(r.status)) : []
  return {
    objectives: await open('objective'), theses: await open('thesis'), questions: await open('question'),
    watch: await open('watch_item'), findings, resolved, answered, handle, profile,
    outlooks: await Promise.all(rows.filter(r => r.kind === 'outlook').slice(-16).map(withBody)),
    incoming: incoming.filter(t => t.status === 'open' && OPEN.thesis.includes(t.target.status)),
    outgoing, peerWork, requestsMade, requestsReceived, experiments, evaluations, firstActivity,
    total: rows.filter(r => r.kind !== 'objective').length
  }
}


/** Deterministic, model-free state changes. */
async function sweep(handle, state, session, prismaClient) {
  const changed = []
  for (const w of state.watch) {
    if (!['scheduled', 'prep'].includes(w.status) || !w.eventDate || w.eventDate >= session) continue
    const status = w.body?.expectation ? 'occurred' : 'cancelled'
    await reviseEntry({ entryId: w.id, expectedRevision: w.currentRevision, session, actor: 'system', status,
      reason: status === 'occurred' ? 'event date passed' : 'event date passed without a written expectation' }, { prismaClient })
    changed.push({ type: `watch_${status}`, entryId: w.id, title: w.title })
    w.status = status; w.currentRevision += 1
  }
  state.watch = state.watch.filter(w => w.status !== 'cancelled')
  return changed
}

/**
 * A self-evaluation is due on the methodology's cadence (monthly, or quarterly where it says so),
 * the first one two weeks after research starts, and early once three expectations have been graded.
 */
export function evaluationDue(handle, state, session) {
  const cadence = /^Quarterly/i.test((state.profile?.methodology ?? getMethodology(handle))?.selfEvaluation ?? '') ? 91 : 30
  const last = state.evaluations?.at(-1) ?? null
  const since = last?.body?.periodTo ?? null
  const gradedSince = (state.resolved ?? []).filter(w => w.body?.grade && (!since || (w.body.grade.observedSession ?? '') > since)).length
  if (!last) return Boolean(state.firstActivity && state.firstActivity <= addDays(session, -14)) || gradedSince >= 3
  return since <= addDays(session, -cadence) || gradedSince >= 3
}

export function attention(workflow, state, session) {
  const due = []
  if (state.total === 0) due.push('first research session: no theses, questions or findings yet')
  for (const q of state.questions) if (q.dueSession && q.dueSession <= session) due.push(`question due: ${q.title}`)
  for (const t of state.theses) if (t.dueSession && t.dueSession <= session) due.push(`thesis review due: ${t.title}`)
  for (const w of state.watch) {
    if (w.status === 'occurred') due.push(`event to review: ${w.title}`)
    else if (w.eventDate && w.eventDate <= addDays(session, 3)) due.push(`event within 3 days: ${w.title}`)
  }
  for (const t of state.incoming ?? []) {
    if (!t.replies.some(r => r.by === t.target.owner)) due.push(`challenge awaiting your reply: @${t.challenger} on "${t.target.title}"`)
  }
  for (const t of state.outgoing ?? []) {
    const last = t.replies.at(-1)
    if (t.status === 'open' && last && last.session >= addDays(session, -7)) due.push(`@${last.by} replied to your challenge "${t.title}"`)
  }
  for (const w of state.resolved ?? []) {
    if (w.body?.grade && (w.body.grade.observedSession ?? '') >= addDays(session, -7)) due.push(`expectation graded: ${w.title}`)
  }
  for (const x of state.experiments ?? []) {
    if (['published', 'failed'].includes(x.status) && !x.body?.interpretation) due.push(`lab result to interpret: ${x.title}`)
  }
  const evaluation = evaluationDue(state.handle, state, session)
  if (evaluation) due.push('self-evaluation due')
  const outlooks = dueHorizons(state.handle, state.outlooks, session, state.profile?.focus)
  for (const h of outlooks) due.push(`${HORIZONS[h].label.toLowerCase()} outlook due`)
  const scheduled = workflow.days.includes(weekday(session))
  return { run: scheduled || due.length > 0, scheduled, due, outlooks, evaluation }
}

function refs(state, peers) {
  const map = {}
  const tag = (prefix, rows) => rows.map((r, i) => { map[`${prefix}${i + 1}`] = r; return { ref: `${prefix}${i + 1}`, r } })
  return {
    map,
    objectives: tag('O', state.objectives), theses: tag('T', state.theses), questions: tag('Q', state.questions),
    watch: tag('W', state.watch), peers: peers.map(p => { map[p.ref] = p; return { ref: p.ref, r: p } }),
    findings: tag('F', state.findings ?? []), resolved: tag('G', state.resolved ?? []),
    incoming: (state.incoming ?? []).map((t, i) => { map[`C${i + 1}`] = { ...t, kind: 'challenge_thread' }; return { ref: `C${i + 1}`, r: t } }),
    outgoing: state.outgoing ?? [], answered: tag('A', state.answered ?? []),
    peerWork: (state.peerWork ?? []).map((f, i) => { map[`PF${i + 1}`] = { ...f, kind: 'peer_finding' }; return { ref: `PF${i + 1}`, r: f } }),
    requestsMade: state.requestsMade ?? [], requestsReceived: state.requestsReceived ?? [],
    experiments: tag('X', state.experiments ?? [])
  }
}

/**
 * When an expectation says "inside the cited range" without numbers, the bounds come from the
 * Alpha Engine 80% range in this session's evidence for that symbol and horizon. Never guessed:
 * with no matching range the check is dropped.
 */
function engineRangeBounds(pack, symbol, sessions) {
  if (!USER_FACING_RANGE_HORIZONS.includes(String(sessions))) return null // withdrawn bands never anchor a graded check
  const item = pack.items.find(i => i.kind === 'range_and_base_rates' && i.title.startsWith(`${symbol} ranges`))
  const h = item?.cite?.record?.priceRange?.horizons?.[String(sessions)]
  return h && Number(h.lower80) > 0 && Number(h.upper80) > Number(h.lower80) ? { lower: Number(h.lower80), upper: Number(h.upper80) } : null
}
const numeric = v => Number.isFinite(Number(v)) && Number(v) > 0

const FUNDAMENTAL_METRICS = new Set(['revenue_yoy_pct', 'operating_margin', 'net_margin', 'eps_diluted'])
/**
 * An expectation about the next reported number, graded by Alpha Engine from the first SEC filing
 * after today (deadline: 45 days after the event). Only for a company whose fundamentals were cited
 * this session. Ratios are decimals; a bound written as a percentage (31 for 31%) is converted.
 */
export function fundamentalCheck(raw, symbol, eventDate, session, pack) {
  const sym = String(raw.symbol ?? symbol ?? '').toUpperCase()
  if (!pack.items.some(i => ['fundamentals', 'company_dossier'].includes(i.kind) && i.cite?.record?.symbol === sym)) return null
  const metric = raw.fundamentalMetric
  if (!FUNDAMENTAL_METRICS.has(metric)) return null
  let lower = Number(raw.lower)
  let upper = Number(raw.upper)
  if (!Number.isFinite(lower) || !Number.isFinite(upper)) return null
  if (metric !== 'eps_diluted' && (Math.abs(lower) > 1.5 || Math.abs(upper) > 1.5)) { lower /= 100; upper /= 100 }
  if (!(upper > lower)) return null
  return { symbol: sym, metric: 'fundamental_metric_within_range', anchorSession: session, horizonSessions: 63, lower, upper,
    fundamentalMetric: metric, deadlineSession: addDays(eventDate, 45) }
}

const CONCLUSIONS = Object.freeze(['answered', 'refuted', 'inconclusive', 'contradicted'])

/** The investigated question lives in the ledger: an existing open question moves to investigating, a new one is opened. */
async function investigationQuestion({ handle, plan, state, session, prismaClient }) {
  const existing = plan.lead?.target?.questionId ? state.questions.find(q => q.id === plan.lead.target.questionId) : null
  if (existing) {
    if (existing.status === 'open') {
      const { entry } = await reviseEntry({ entryId: existing.id, expectedRevision: existing.currentRevision, session, status: 'investigating',
        body: { method: [plan.hypothesis && `Hypothesis: ${plan.hypothesis}`, plan.wouldSettle && `Settled by: ${plan.wouldSettle}`].filter(Boolean).join(' ').slice(0, 600) || existing.body?.method },
        reason: `investigation:${session}` }, { prismaClient }).catch(() => ({ entry: null }))
      if (entry) { existing.status = entry.status; existing.currentRevision = entry.currentRevision }
    }
    return existing
  }
  const parentId = plan.lead?.target?.thesisId ?? state.objectives[0]?.id
  if (!parentId) return null
  try {
    const { entry } = await createEntry({ ownerKind: state.profile?.ownerKind ?? 'platform_agent', ownerId: handle, kind: 'question', status: 'open', session, parentId,
      title: plan.question.slice(0, 300), symbol: plan.retrieve.context[0] ?? plan.retrieve.regime[0] ?? null,
      body: { question: plan.question, whyItMatters: plan.lead ? `Lead: ${plan.lead.text}`.slice(0, 600) : null,
        method: [plan.hypothesis && `Hypothesis: ${plan.hypothesis}`, plan.wouldSettle && `Settled by: ${plan.wouldSettle}`].filter(Boolean).join(' ').slice(0, 600) || null },
      reason: `investigation:${session}` }, { prismaClient })
    const { entry: moved } = await reviseEntry({ entryId: entry.id, expectedRevision: entry.currentRevision, session, status: 'investigating', body: {}, reason: `investigation:${session}` }, { prismaClient })
    const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: entry.id, revision: moved.currentRevision } })
    const follows = plan.lead?.target?.followsQuestionId
    if (follows && follows !== entry.id) {
      await linkEntries({ fromEntryId: entry.id, toEntryId: follows, relation: 'refines', session, note: 'follow-up investigation' }, { prismaClient }).catch(() => null)
    }
    const row = { ...moved, body: rev?.body ?? {} }
    state.questions.push(row)
    return row
  } catch { return null }
}

function investigationRecord(plan, raw, applied) {
  const c = raw && typeof raw === 'object' ? raw : {}
  const answered = plan.questionEntry && applied.some(a => ['question_answered', 'finding_published'].includes(a.type) && a.entryId && (a.entryId === plan.questionEntry.id || a.answers === plan.questionEntry.id))
  return {
    type: 'investigation', title: plan.question, question: plan.question, lead: plan.lead?.kind ?? 'new_question',
    hypothesis: plan.hypothesis, wouldSettle: plan.wouldSettle, questionId: plan.questionEntry?.id ?? null,
    retrieved: [...plan.retrieve.context.map(x => `${x} ranges`), ...plan.retrieve.regime.map(x => `${x} regime`), ...plan.retrieve.filings.map(x => `${x} filings`),
      ...(plan.retrieve.fundamentals ?? []).map(x => `${x} fundamentals`), ...(plan.retrieve.analogs ?? []).map(a => `${a.symbol} analogs`),
      ...plan.retrieve.knowledge.map(k => `registry: ${k.category.replace(/_/g, ' ')}`)].slice(0, 12),
    followsQuestionId: plan.lead?.target?.followsQuestionId ?? null,
    conclusion: CONCLUSIONS.includes(c.conclusion) ? c.conclusion : (answered ? 'answered' : 'inconclusive'),
    summary: typeof c.summary === 'string' ? c.summary.trim().slice(0, 1200) : null,
    nextStep: typeof c.nextStep === 'string' ? c.nextStep.trim().slice(0, 600) : null
  }
}

function buildPrompt({ handle, profile = agentProfile(handle), methodology, workflow, session, view, pack, focus, plan = null, investigationRef = null, history = [] }) {
  const system = [
    profile.intro,
    `Methodology: ${methodology.name}. ${methodology.approach}`,
    `Mentality: ${methodology.mentalityLabel}; horizon ${methodology.horizonLabel}.`,
    profile.voiceText,
    'You do research, not trading. You cannot place, size or schedule trades. Paper plans are not available in this session.',
    'Rules:',
    '- In "evidence" lists, cite by E-ref. In prose (claims, basis, statements, summaries) never write E-refs: readers do not see them; name the evidence instead (for example "the H04 momentum test", "the SPY 21-session range").',
    '- Cite evidence only by the E-refs given. Never state a number that is not in the evidence. If evidence is missing, open a question instead of guessing.',
    '- Alpha Engine has validated no directional signal unless an E-item says otherwise. Never present a range, regime or base rate as a prediction of direction.',
    '- Conviction is a 0-1 self-assessment and is uncalibrated.',
    '- A thesis that is "active" must list invalidation conditions. A finding must cite at least one E-ref, state its limitations, and attach to a question, thesis or objective.',
    '- Event dates you supply are your estimates; say so in the expectation if uncertain.',
    '- Findings are the main public output: when an evidence item settles something relevant to an objective or question (for example the registry shows an idea failed, or a range or base rate answers a question), publish it as a finding with its limits. Do not restate the evidence; say what it means for your objective.',
    '- An "active" thesis needs at least one evidence item that supports it. Ideas only contradicted or untested stay "investigating".',
    '- Watch items are specific dated events: a named company earnings report (with its symbol), or a named macro release (CPI, jobs report, FOMC decision). No generic monitoring items. For earnings, use the estimated date from an earnings_date_estimate E-item when one exists. Expectations must be checkable afterwards and include a number or threshold (for example: "the 5-session move stays inside the cited 80% range $X-$Y", "revenue growth of at least 10% year over year").',
    '- When an expectation is about where a price will close (for example inside a cited range), add "check" with the symbol, the horizon in sessions after the event, and the lower/upper bounds taken from the cited evidence. Alpha Engine grades checks independently from actual closes; you cannot grade them yourself.',
    '- Continuity: build on your previous findings and resolved expectations. If a later fact shows one of your findings was wrong, publish a correction (the original stays visible). Missed expectations should change your theses or your method.',
    ...(profile.collaborate ? [] : ["- Other TradeLoom research (the AI personalities' published findings and theses) is context: weigh it, say where you agree or disagree, but cite only E-refs. You cannot challenge them, ask them questions or commission laboratory experiments."]),
    '- When the evidence includes an Alpha Engine contradiction or synthesis, use it whole: say which side of a contradiction applies to your case and why, and never cite only the side that agrees with you.',
    '- Every challenge to your theses gets a reply: accept, partially accept or rebut, with reasons and evidence. If you accept, revise or close the thesis in the same session (thesisAction "revised" or "closed" with a matching thesis revision).',
    '- If you challenged another agent and their reply convinces you, withdraw the challenge by answering your challenge question; otherwise keep it open and say why.',
    '- Outlooks: write one for each horizon marked DUE, about that horizon only, following its focus. Horizon is the period the outlook covers; it is revisited more often than it expires. Revisit your previous outlook for the horizon honestly: say what changed and why, or that nothing did. An expectation with a price range gets a "check" (symbol and bounds from cited evidence) so Alpha Engine can grade it at the end of the period.',
    ...(!profile.collaborate ? [] : [`- Collaboration: you work alongside ${Object.keys(PERSONALITY_METHODOLOGIES).filter(h => h !== handle).map(h => `@${h} (${PERSONALITY_METHODOLOGIES[h].name})`).join(', ')}. Add "builds": ["PF1"] to a thesis or finding that relies on another agent's finding. Challenge a peer thesis (P-ref) only when your evidence disagrees with it. Ask a peer one question (requests) when their methodology is better placed to answer it than yours.`]),
    ...(!profile.lab ? [] : ['- Commissioned research: when your investigation or a question can only be settled by a new test that no cited evidence covers (for example "does X predict Y beyond the baseline?"), commission one bounded experiment from the Alpha Engine laboratory against that question\'s Q-ref (the investigation question counts). It is pre-registered, screened without the holdout, and its verdict arrives in a later session. Interpret every returned result (interpretations), including failures: a not_supported or inconclusive verdict is a result, not something to explain away.',
    'LAB VOCABULARY', labCatalogText()]),
    '- Self-evaluation (when due): be specific and unflattering where the scorecard warrants it. Cite its numbers. Name the refusal types and missed expectations as mistakes if they recur; do not claim success the scorecard does not show. Your next sessions will be held to the changes you commit to.',
    '- Prefer fewer, better items. Doing nothing is acceptable when nothing changed.',
    `Workflow "${workflow.id}":`, ...workflow.steps.map((s, i) => `${i + 1}. ${s}`),
    `Requirement: ${workflow.must}`,
    `Finding this session: ${workflow.finding}`,
    'Each session, either publish one finding (two at most) or fill "noFindingReason" with why the evidence settles nothing new. A finding states what the cited evidence establishes for your objective; it is not a prediction.',
    `A thesis must include: ${methodology.thesisRequires.join('; ')}.`
  ].join('\n')

  const line = (x, extra = '') => `${x.ref} [${x.r.status}] ${x.r.title}${x.r.symbol ? ` (${x.r.symbol})` : ''}${extra}`
  const user = [
    `Session: ${session}. Attention: ${focus.due.length ? focus.due.join('; ') : 'scheduled review'}.`,
    '', 'OBJECTIVES', ...view.objectives.map(x => line(x, `: ${x.r.body.question ?? ''}`)),
    '', 'OPEN THESES', ...(view.theses.length ? view.theses.map(x => line(x, `: ${x.r.body.statement ?? ''} | invalidation: ${(x.r.body.invalidationConditions ?? []).join('; ') || 'none'}${x.r.dueSession ? ` | review by ${x.r.dueSession}` : ''}`)) : ['(none)']),
    '', 'OPEN QUESTIONS', ...(view.questions.length ? view.questions.map(x => line(x, `: ${x.r.body.question ?? ''}${x.r.dueSession ? ` | due ${x.r.dueSession}` : ''}`)) : ['(none)']),
    '', 'WATCH ITEMS', ...(view.watch.length ? view.watch.map(x => line(x, ` on ${x.r.eventDate} (${x.r.eventDateBasis}) | expectation: ${x.r.body.expectation ?? 'none yet'}${x.r.body.check ? ' | graded by Alpha Engine (do not review it yourself)' : ''}`)) : ['(none)']),
    '', 'YOUR PREVIOUS FINDINGS', ...(view.findings.length ? view.findings.map(x => `${x.ref} ${x.r.openedSession} ${x.r.title}: ${x.r.body.claim}${(x.r.body.corrections ?? []).length ? ` | CORRECTED: ${x.r.body.corrections.map(c => c.note).join(' / ')}` : ''}`) : ['(none yet)']),
    '', 'YOUR RESOLVED EXPECTATIONS', ...(view.resolved.length ? view.resolved.map(x => `${x.ref} ${x.r.title}: expected "${x.r.body.expectation ?? ''}" -> ${x.r.body.grade ? `Alpha Engine grade ${x.r.body.grade.result.toUpperCase()}${x.r.body.grade.observedClose != null ? ` (close ${x.r.body.grade.observedClose})` : ''}` : `self-review ${x.r.body.expectationMet ?? 'unclear'}: ${x.r.body.outcome ?? ''}`}`) : ['(none yet)']),
    ...(history.length ? ['', 'WHAT YOUR EARLIER INVESTIGATIONS FOUND (build on them; do not repeat a refuted or settled line without new evidence)', ...investigationHistoryLines(history)] : []),
    ...(view.answered.length ? ['', 'QUESTIONS YOU ANSWERED EARLIER (build on these; reopen with a new question if new evidence disagrees)', ...view.answered.map(x => `${x.r.closedSession ?? x.r.openedSession} ${x.r.title}: ${x.r.body.answer ?? ''}`)] : []),
    '', 'YOUR OUTLOOKS BY HORIZON', ...horizonsFor(handle, profile.focus).map(h => {
      const last = latestOutlook(view.outlooks, h)
      const due = focus.outlooks.includes(h) ? ' [DUE: write it this session]' : ''
      return `${HORIZONS[h].label}${due} (focus: ${profile.focus[h]})${last ? ` | last ${last.openedSession}, covers through ${last.body.coversThrough ?? '?'}: ${last.body.stance}${(last.body.expectations ?? []).length ? ` | expected: ${last.body.expectations.join(' / ')}` : ''}` : ' | none yet'}`
    }),
    ...(view.peerWork.length ? ['', profile.collaborate ? "OTHER AGENTS' RECENT FINDINGS (build on them with \"builds\", or challenge the thesis behind them)" : "TRADELOOM AI PERSONALITIES' PUBLISHED FINDINGS (context only)", ...view.peerWork.map(x => `${x.ref} @${x.r.owner} ${x.r.session} ${x.r.title}: ${x.r.claim}${x.r.corrected.length ? ` | CORRECTED: ${x.r.corrected.join(' / ')}` : ''}`)] : []),
    ...(view.requestsReceived.length ? ['', 'RESEARCH REQUESTS FROM OTHER AGENTS (answer them through the matching Q-ref when your evidence allows)', ...view.requestsReceived.map(r => `${view.questions.find(q => q.r.id === r.questionId)?.ref ?? '?'} from @${r.from} (about "${r.about.title}"): ${r.question}${r.why ? ` | why: ${r.why}` : ''}`)] : []),
    ...(view.requestsMade.length ? ['', 'REQUESTS YOU MADE', ...view.requestsMade.map(r => `to @${r.to}: ${r.question} [${r.status}]${r.answer ? ` | answer: ${r.answer}` : ''}`)] : []),
    ...(!profile.lab ? [] : ['', 'YOUR COMMISSIONED EXPERIMENTS (Alpha Engine laboratory)']), ...(!profile.lab ? [] : view.experiments.length ? view.experiments.map(x => `${x.ref} [${x.r.status}] ${x.r.body.hypothesis} | ${x.r.body.spec?.target} via ${x.r.body.spec?.method} on ${(x.r.body.spec?.inputs ?? []).join(', ')}${x.r.body.result ? ` | ${resultSummary(x.r.body.spec, x.r.body.result)}` : ''}${x.r.body.interpretation ? ` | your interpretation: ${x.r.body.interpretation}` : ['published', 'failed'].includes(x.r.status) ? ' | NOT YET INTERPRETED' : ''}`) : ['(none)']),
    ...(view.lastEvaluation ? ['', `YOUR LAST SELF-EVALUATION (${view.lastEvaluation.body.periodFrom} to ${view.lastEvaluation.body.periodTo})`, view.lastEvaluation.body.summary,
      ...(view.lastEvaluation.body.recurringMistakes ?? []).map(m => `Mistake to avoid: ${m}`), ...(view.lastEvaluation.body.changes ?? []).map(c => `Method change you committed to: ${c}`)] : []),
    ...(view.evaluation ? ['', 'SELF-EVALUATION DUE THIS SESSION', `Your methodology asks: ${methodology.selfEvaluation}`, 'Scorecard (computed from your ledger, not from your own claims):', scorecardText(view.evaluation.scorecard)] : []),
    ...(!profile.collaborate ? [] : ['', 'CHALLENGES TO YOUR THESES (reply to each)']), ...(!profile.collaborate ? [] : view.incoming.length ? view.incoming.map(x => `${x.ref} @${x.r.challenger} challenges your thesis "${x.r.target.title}" (${view.theses.find(t => t.r.id === x.r.target.id)?.ref ?? 'closed'}): ${x.r.argument ?? x.r.title}${x.r.withdrawIf ? ` | would withdraw if: ${x.r.withdrawIf}` : ''}${x.r.replies.length ? ` | your earlier replies: ${x.r.replies.filter(r => r.by === handle).map(r => `[${r.stance}] ${r.response}`).join(' / ')}` : ''}`) : ['(none)']),
    ...(view.outgoing.length ? ['', 'CHALLENGES YOU MADE', ...view.outgoing.map(t => `${view.questions.find(q => q.r.id === t.challengeId)?.ref ?? '(closed)'} to @${t.target.owner} on "${t.target.title}" [${t.status}]: ${t.argument ?? t.title}${t.replies.length ? ` | replies: ${t.replies.map(r => `@${r.by} [${r.stance}] ${r.response}`).join(' / ')}` : ' | no reply yet'}`)] : []),
    ...(view.peers.length ? ['', "OTHER AGENTS' THESES (challenge targets)", ...view.peers.map(x => `${x.ref} @${x.r.owner} ${x.r.title}${x.r.symbol ? ` (${x.r.symbol})` : ''}: ${x.r.statement} | invalidation: ${x.r.invalidation.join('; ') || 'none'}`)] : []),
    ...(plan ? ['', "THIS SESSION'S INVESTIGATION (you planned it before seeing the evidence)",
      `Question${investigationRef ? ` (${investigationRef})` : ''}: ${plan.question}`,
      ...(plan.lead ? [`Lead: ${plan.lead.text}`] : []),
      ...(plan.hypothesis ? [`Your hypothesis: ${plan.hypothesis}`] : []),
      ...(plan.wouldSettle ? [`What would settle it: ${plan.wouldSettle}`] : []),
      'Conclude it from the evidence below: answer the question (with citations) or publish a finding on it if the evidence settles it; revise any thesis it affects; otherwise say precisely why it is inconclusive and what to examine next. Say so plainly if the evidence refutes your hypothesis.'] : []),
    '', 'EVIDENCE', ...(pack.items.length ? pack.items.map(i => `${i.ref} [${i.kind}] ${i.title}: ${i.text}`) : ['(no evidence available this session: open questions only)']),
    '', 'Return JSON with these optional keys (omit what you do not use):',
    'Values in <angle brackets> describe what to write; never copy them literally. Every "evidence" list uses objects: [{"ref": "E1", "relation": "supports|contradicts|informs", "note": "<why>"}].',
    '{"objectiveProgress": [{"objective": "O1", "progress": "<what this session established for the objective>"}],',
    ' "findings": [{"answers": "Q1", "thesis": "T1", "objective": "O1", "title": "<headline>", "symbol": "<ticker or omit>", "claim": "<the conclusion, one or two sentences>", "basis": "<how the cited evidence supports it>", "implications": ["<what it changes for your research>"], "limitations": ["<what it does not show>"], "evidence": [...]}],',
    ' "theses": [{"op": "open", "objective": "O1", "title": "<short title>", "symbol": "<ticker or omit>", "statement": "<the claim>", "status": "investigating|active", "conviction": 0.5, "invalidationConditions": ["<observable condition that would prove it wrong>"], "assumptions": ["<assumption>"], "horizonDays": 90, "reviewBy": "YYYY-MM-DD", "evidence": [{"ref": "E1", "relation": "supports|contradicts|informs", "note": "<why>"}]},',
    '             {"op": "revise", "thesis": "T1", "status": "active|under_review|confirmed|invalidated|expired|abandoned", "statement": "<revised claim>", "conviction": 0.4, "invalidationConditions": ["<condition>"], "resolution": "<required when closing: what happened>", "reviewBy": "YYYY-MM-DD", "evidence": [...]}],',
    ' "questions": [{"op": "open", "objective": "O1", "thesis": "T1", "title": "<short title>", "question": "<the question>", "whyItMatters": "<why>", "method": "<what evidence would answer it>", "dueBy": "YYYY-MM-DD"},',
    '               {"op": "answer", "question": "Q1", "answer": "<the answer>", "evidence": [...]}],',
    ' "watchItems": [{"op": "open", "thesis": "T1", "title": "<e.g. NVDA Q3 earnings, or November CPI release>", "symbol": "<ticker; required for earnings>", "eventType": "earnings|macro|filing|price_condition|regime|scheduled_review|other", "eventDate": "YYYY-MM-DD", "expectation": "<concrete, checkable expectation written now>", "plannedResponse": "<what you will do with the result>", "check": {"symbol": "<ticker>", "metric": "close_within_range", "horizonSessions": 5, "lower": "<bound from cited evidence>", "upper": "<bound from cited evidence>"}},',
    '                {"op": "open", ...same fields..., "check": {"symbol": "<ticker whose fundamentals are cited>", "metric": "fundamental_metric_within_range", "fundamentalMetric": "revenue_yoy_pct|operating_margin|net_margin|eps_diluted", "lower": "<decimal, e.g. 0.30 for 30%>", "upper": "<decimal>"}} (an expectation about the next reported number, graded from the next SEC filing),',
    '                {"op": "review", "watch": "W1", "outcome": "<what happened, from the evidence>", "expectationMet": "yes|partly|no|unclear"}],',
    ...(view.peers.length ? [' "challenges": [{"target": "P1", "title": "<short title>", "argument": "<what is unsupported>", "withdrawIf": "<what would withdraw the challenge>", "evidence": [...]}],'] : []),
    ...(view.incoming.length ? [' "responses": [{"challenge": "C1", "stance": "accept|partially_accept|rebut", "response": "<your reply, with reasons>", "thesisAction": "revised|kept|closed", "evidence": [...]}],'] : []),
    ...(view.findings.length ? [' "corrections": [{"finding": "F1", "note": "<what was wrong and why>", "correctedText": "<the corrected statement>"}],'] : []),
    ...(focus.outlooks.length ? [` "outlooks": [{"horizon": "${focus.outlooks.join('|')}", "stance": "<your view for that period, in your own analytical voice>", "posture": "<e.g. defensive, neutral, constructive>", "drivers": ["<what will drive the period, from evidence>"], "expectations": [{"statement": "<measurable expectation with a number or threshold, by the end of the period>", "check": {"symbol": "<ticker>", "lower": "<bound from cited evidence>", "upper": "<bound from cited evidence>"}}], "wouldChangeMind": ["<observable signpost>"], "changeFromPrevious": "<how and why this differs from your previous outlook for this horizon; required when one exists>"}],`] : []),
    ' "outlook": {"stance": "<your current view in 1-3 sentences>", "posture": "<e.g. defensive, neutral, constructive>", "priorities": ["<next research priority>"], "watching": ["<what you are watching>"]},',
    ...(plan ? [' "investigation": {"conclusion": "answered|refuted|inconclusive|contradicted", "summary": "<what the evidence showed about the question, in your own analysis>", "nextStep": "<what to examine next, if anything>"},'] : []),
    ...(!profile.lab ? [] : [' "experiments": [{"question": "Q1 or T1", "hypothesis": "<the testable claim, stated so it can fail>", "target": "<lab target>", "method": "ridge", "inputs": ["<expression>"], "family": "<short_slug>"}],']),
    ...(view.experiments.some(x => ['published', 'failed'].includes(x.r.status) && !x.r.body.interpretation) ? [' "interpretations": [{"experiment": "X1", "interpretation": "<what the verdict means for your question and theses>"}],'] : []),
    ...(!profile.collaborate ? [] : [' "requests": [{"to": "<another agent handle>", "about": "T1|Q1|O1", "question": "<a question their methodology is better placed to answer>", "why": "<what it would change in your research>"}],']),
    ...(view.evaluation ? [' "selfEvaluation": {"summary": "<honest assessment citing scorecard numbers>", "wentWell": ["<...>"], "wentWrong": ["<...>"], "recurringMistakes": ["<a pattern, e.g. a refusal type that keeps happening, or expectations that keep missing>"], "unsupportedAssumptions": ["<assumption you relied on without evidence>"], "knowledgeGaps": ["<what you do not know that matters>"], "investigateNext": ["<a concrete question to investigate>"], "changes": ["<how you will change your method>"]},'] : []),
    ' "noFindingReason": "<only if you publish no finding>",',
    ' "workSummary": "<written last: 2-3 sentences on what you investigated and what you actually published above>"}',
    `Limits this session: ${LIMITS.openTheses} new theses, ${LIMITS.openQuestions} new questions, ${LIMITS.openWatch} new watch items, ${LIMITS.findings} findings${view.peers.length && profile.challengeLimit ? `, ${profile.challengeLimit} challenge(s)` : ''}${profile.collaborate ? ', 1 request' : ''}.`
  ].join('\n')
  return { system, user }
}

/** Applies the model's proposal through the ledger. Each operation stands or falls alone. */
export async function applyProposal({ handle, profile = agentProfile(handle), session, workflow, proposal, view, pack, prismaClient, publish, engine = null }) {
  const owner = { ownerKind: profile.ownerKind, ownerId: profile.ownerId }
  const reason = `research:${workflow.id}:${session}`
  const applied = []
  const rejected = []
  const evidenceIds = new Map()
  const itemByRef = new Map(pack.items.map(i => [i.ref, i]))
  const get = (ref, kind) => { const r = view.map[ref]; return r && (!kind || r.kind === kind) ? r : null }
  const fail = (type, why, title) => rejected.push({ type, reason: String(why).slice(0, 300), title: title ?? null })

  const buildsOn = async (entryId, builds) => {
    let n = 0
    for (const ref of (Array.isArray(builds) ? builds : []).slice(0, 3)) {
      const pf = view.map[ref]
      if (!pf || pf.kind !== 'peer_finding' || !profile.collaborate) { fail('builds', `unknown peer finding ${ref}`); continue }
      await linkEntries({ fromEntryId: entryId, toEntryId: pf.entryId, relation: 'cites', session, note: `builds on @${pf.owner}` }, { prismaClient })
      n += 1
    }
    return n
  }

  const cite = async ref => {
    if (evidenceIds.has(ref)) return evidenceIds.get(ref)
    const item = itemByRef.get(ref)
    if (!item) return null
    const ev = item.cite.type === 'engine'
      ? (await citeEngineEvidence({ ...owner, record: item.cite.record, session }, { prismaClient })).evidence
      : (await recordEvidence({ ...owner, sourceKind: 'filing', sourceRef: item.cite.sourceRef, session, title: item.cite.title,
          summary: item.text, url: item.cite.url, observedAt: item.cite.observedAt, evidenceClass: 'descriptive',
          provenance: { source: 'sec_edgar', kind: 'filing_metadata' } }, { prismaClient })).evidence
    const out = { id: ev.id, title: ev.title, sourceKind: ev.sourceKind, sourceRef: ev.sourceRef, url: ev.url, session: ev.session, evidenceClass: ev.evidenceClass }
    evidenceIds.set(ref, out)
    return out
  }
  // Evidence may come as {ref, relation, note} or as a bare "E1" (read as supporting).
  const norm = list => (Array.isArray(list) ? list : []).map(e => (typeof e === 'string' ? { ref: e.trim(), relation: 'supports' } : e))
    .filter(e => e && typeof e.ref === 'string')
  const citations = list => norm(list)
    .map(e => ({ ...e, relation: RELATIONS.includes(e.relation) ? e.relation : 'informs' }))
    .filter(e => itemByRef.has(e.ref)).slice(0, 6)
  const linkAll = async (entryId, list) => {
    const out = []
    for (const e of citations(list)) {
      const ev = await cite(e.ref)
      await linkEntries({ fromEntryId: entryId, evidenceId: ev.id, relation: e.relation, session, note: str(e.note, 300) }, { prismaClient })
      out.push({ ...ev, relation: e.relation })
    }
    return out
  }
  const run = async (type, title, fn) => {
    try { const r = await fn(); if (r) applied.push({ type, title, ...r }) } catch (e) { fail(type, e.message, title) }
  }
  const unknownRefs = list => norm(list).filter(e => !itemByRef.has(e.ref)).map(e => e.ref)

  for (const p of (proposal.objectiveProgress ?? []).slice(0, 4)) {
    const o = get(p.objective, 'objective')
    const progress = str(p.progress, 1200)
    if (!o || !concrete(progress)) { fail('objective_progress', 'unknown objective or empty progress'); continue }
    if (o.openedSession > session) continue // objective set after this session's data
    await run('objective_progress', o.title, async () => {
      const { entry } = await reviseEntry({ entryId: o.id, expectedRevision: o.currentRevision, session, body: { progress }, reason }, { prismaClient })
      o.currentRevision = entry.currentRevision
      return { entryId: o.id }
    })
  }

  let opened = 0
  for (const t of (proposal.theses ?? []).slice(0, LIMITS.openTheses + LIMITS.revisions)) {
    const title = str(t.title, 300)
    if (t.op === 'open') {
      if (opened >= LIMITS.openTheses) { fail('thesis', 'session limit reached', title); continue }
      let status = t.status === 'active' ? 'active' : 'investigating'
      if (status === 'active' && !citations(t.evidence).some(e => e.relation === 'supports')) {
        // Kept, but not as a conviction: without supporting evidence it stays under investigation.
        status = 'investigating'
        fail('thesis_downgraded', 'an active thesis must cite supporting evidence; opened as investigating', title)
      }
      if (unknownRefs(t.evidence).length) { fail('thesis', `unknown evidence refs: ${unknownRefs(t.evidence).join(', ')}`, title); continue }
      const parent = get(t.objective, 'objective')
      await run('thesis_opened', title, async () => {
        // Theses open as investigating; an active one is promoted in the same session.
        const { entry } = await createEntry({ ...owner, kind: 'thesis', status: 'investigating', session, title,
          symbol: str(t.symbol, 16)?.toUpperCase() ?? null, horizonDays: Number.isInteger(t.horizonDays) ? Math.min(730, Math.max(1, t.horizonDays)) : null,
          dueSession: SESSION.test(t.reviewBy ?? '') && t.reviewBy > session ? t.reviewBy : null, parentId: parent?.id ?? null,
          body: { statement: t.statement, conviction: t.conviction, invalidationConditions: strList(t.invalidationConditions, 6, 300), assumptions: strList(t.assumptions, 8, 300) },
          reason }, { prismaClient })
        let current = entry
        if (status === 'active') current = (await reviseEntry({ entryId: entry.id, expectedRevision: 1, session, status: 'active', reason }, { prismaClient })).entry
        const evidence = await linkAll(entry.id, t.evidence)
        const builds = await buildsOn(entry.id, t.builds)
        opened += 1
        return { entryId: current.id, status: current.status, evidence: evidence.length, ...(builds ? { builds } : {}) }
      })
    } else if (t.op === 'revise') {
      const row = get(t.thesis, 'thesis')
      if (!row) { fail('thesis', 'unknown thesis ref', title); continue }
      if (unknownRefs(t.evidence).length) { fail('thesis', `unknown evidence refs: ${unknownRefs(t.evidence).join(', ')}`, row.title); continue }
      const body = {}
      if (str(t.statement, 600)) body.statement = t.statement
      if (typeof t.conviction === 'number') body.conviction = t.conviction
      if (Array.isArray(t.invalidationConditions)) body.invalidationConditions = strList(t.invalidationConditions, 6, 300)
      if (str(t.resolution, 1200)) body.resolution = t.resolution
      const status = typeof t.status === 'string' && t.status !== row.status ? t.status : null
      await run('thesis_revised', row.title, async () => {
        const { entry } = await reviseEntry({ entryId: row.id, expectedRevision: row.currentRevision, session, status, body, reason,
          dueSession: SESSION.test(t.reviewBy ?? '') && t.reviewBy > session ? t.reviewBy : undefined }, { prismaClient })
        row.currentRevision = entry.currentRevision; row.status = entry.status
        const evidence = await linkAll(row.id, t.evidence)
        return { entryId: row.id, status: entry.status, evidence: evidence.length }
      })
    } else fail('thesis', 'unknown op', title)
  }

  let asked = 0
  for (const q of (proposal.questions ?? []).slice(0, LIMITS.openQuestions + LIMITS.revisions)) {
    if (q.op === 'open') {
      const title = str(q.title, 300)
      if (asked >= LIMITS.openQuestions) { fail('question', 'session limit reached', title); continue }
      const parent = get(q.thesis, 'thesis') ?? get(q.objective, 'objective')
      await run('question_opened', title, async () => {
        const { entry } = await createEntry({ ...owner, kind: 'question', status: 'open', session, title, parentId: parent?.id ?? null,
          dueSession: SESSION.test(q.dueBy ?? '') && q.dueBy > session ? q.dueBy : null,
          body: { question: q.question, whyItMatters: q.whyItMatters, method: q.method }, reason }, { prismaClient })
        asked += 1
        return { entryId: entry.id }
      })
    } else if (q.op === 'answer') {
      const row = get(q.question, 'question')
      if (!row) { fail('question', 'unknown question ref'); continue }
      const isChallenge = view.outgoing.some(t => t.challengeId === row.id)
      if (!isChallenge && !citations(q.evidence).length) { fail('question', 'an answer must cite evidence', row.title); continue }
      if (unknownRefs(q.evidence).length) { fail('question', `unknown evidence refs: ${unknownRefs(q.evidence).join(', ')}`, row.title); continue }
      await run('question_answered', row.title, async () => {
        const { entry } = await reviseEntry({ entryId: row.id, expectedRevision: row.currentRevision, session, status: 'answered', body: { answer: q.answer }, reason }, { prismaClient })
        row.currentRevision = entry.currentRevision; row.status = entry.status
        const evidence = await linkAll(row.id, q.evidence)
        return { entryId: row.id, evidence: evidence.length }
      })
    } else fail('question', 'unknown op', str(q.title, 300))
  }

  let watched = 0
  for (const w of (proposal.watchItems ?? []).slice(0, LIMITS.openWatch + LIMITS.revisions)) {
    if (w.op === 'open') {
      const title = str(w.title, 300) ?? (str(w.symbol, 16) && EVENT_TYPES.includes(w.eventType) ? `${w.symbol.toUpperCase()} ${w.eventType.replace('_', ' ')}` : null)
      if (watched >= LIMITS.openWatch) { fail('watch_item', 'session limit reached', title); continue }
      if (!SESSION.test(w.eventDate ?? '') || w.eventDate < session || w.eventDate > addDays(session, 400)) { fail('watch_item', 'event date must be within the next 400 days', title); continue }
      if (!EVENT_TYPES.includes(w.eventType)) { fail('watch_item', 'unknown event type', title); continue }
      if (!concrete(w.expectation)) { fail('watch_item', 'an expectation must be written before the event', title); continue }
      if (w.eventType === 'earnings' && !str(w.symbol, 16)) { fail('watch_item', 'an earnings event needs its company symbol', title); continue }
      if (['earnings', 'price_condition'].includes(w.eventType) && !/\d/.test(w.expectation)) { fail('watch_item', 'the expectation needs a measurable threshold', title); continue }
      const parent = get(w.thesis, 'thesis')
      // A filing-history estimate beats a recalled date: snap earnings dates more than 3 weeks off.
      const sym = str(w.symbol, 16)?.toUpperCase()
      const grounded = w.eventType === 'earnings' && pack.estimates?.[sym]
      if (grounded && Math.abs(new Date(w.eventDate) - new Date(grounded)) > 21 * 86400000) w.eventDate = grounded
      // The check anchors on the (possibly snapped) event date. A malformed check is dropped, never guessed.
      let check = null
      if (w.check && typeof w.check === 'object' && w.check.metric === 'fundamental_metric_within_range') {
        check = fundamentalCheck(w.check, sym, w.eventDate, session, pack)
        if (!check) fail('watch_check', 'fundamental check dropped: needs cited fundamentals for the symbol, a metric (revenue_yoy_pct, operating_margin, net_margin, eps_diluted) and lower < upper', title)
      } else if (w.check && typeof w.check === 'object') {
        const c = { symbol: String(w.check.symbol ?? sym ?? '').toUpperCase(), metric: 'close_within_range', anchorSession: w.eventDate,
          horizonSessions: Number(w.check.horizonSessions), lower: Number(w.check.lower), upper: Number(w.check.upper) }
        if (!(numeric(c.lower) && numeric(c.upper))) Object.assign(c, engineRangeBounds(pack, c.symbol, c.horizonSessions) ?? {})
        if (c.symbol && Number.isInteger(c.horizonSessions) && c.horizonSessions >= 1 && c.horizonSessions <= 63 && c.lower > 0 && c.upper > c.lower) check = c
        else fail('watch_check', 'check dropped: needs a symbol, horizon 1-63 sessions and 0 < lower < upper', title)
      }
      await run('watch_opened', title, async () => {
        const { entry } = await createEntry({ ...owner, kind: 'watch_item', status: 'scheduled', session, title,
          symbol: str(w.symbol, 16)?.toUpperCase() ?? null, eventDate: w.eventDate, eventDateBasis: 'estimated', parentId: parent?.id ?? null,
          body: { eventType: w.eventType, expectation: w.expectation, plannedResponse: w.plannedResponse, ...(check ? { check } : {}) }, reason }, { prismaClient })
        watched += 1
        return { entryId: entry.id, eventDate: w.eventDate, eventDateBasis: 'estimated', check: Boolean(check) }
      })
    } else if (w.op === 'review') {
      const row = get(w.watch, 'watch_item')
      if (!row || row.status !== 'occurred') { fail('watch_item', 'only an occurred event can be reviewed'); continue }
      if (row.body?.check) { fail('watch_item', 'this expectation has a check: Alpha Engine grades it, not the agent', row.title); continue }
      await run('watch_reviewed', row.title, async () => {
        const { entry } = await reviseEntry({ entryId: row.id, expectedRevision: row.currentRevision, session, status: 'reviewed',
          body: { outcome: w.outcome, expectationMet: w.expectationMet }, reason }, { prismaClient })
        row.currentRevision = entry.currentRevision
        return { entryId: row.id, expectationMet: w.expectationMet ?? null }
      })
    } else fail('watch_item', 'unknown op', str(w.title, 300))
  }

  for (const f of (proposal.findings ?? []).slice(0, LIMITS.findings)) {
    const title = str(f.title, 300)
    const parent = get(f.answers, 'question') ?? get(f.thesis, 'thesis') ?? get(f.objective, 'objective')
    if (!parent) { fail('finding', 'a finding must attach to a question, thesis or objective', title); continue }
    if (!citations(f.evidence).length) { fail('finding', 'a finding must cite evidence', title); continue }
    if (unknownRefs(f.evidence).length) { fail('finding', `unknown evidence refs: ${unknownRefs(f.evidence).join(', ')}`, title); continue }
    // A finding must rest on the methodology's own kind of evidence when this session has any.
    // Alpha Engine registry findings count for every methodology.
    const signature = [...(profile.voice?.signatureEvidence ?? []), 'engine_finding']
    const offered = pack.items.filter(i => signature.includes(i.kind))
    if (profile.voice && offered.length && !citations(f.evidence).some(e => signature.includes(itemByRef.get(e.ref)?.kind))) {
      fail('finding_off_method', `cite your methodology's evidence (${signature.join(' or ')}): ${offered.slice(0, 3).map(i => i.ref).join(', ')} are available`, title); continue
    }
    await run('finding_published', title, async () => {
      const refsCited = []
      for (const e of citations(f.evidence)) refsCited.push((await cite(e.ref)).sourceRef)
      const body = { claim: f.claim, basis: f.basis, implications: strList(f.implications, 5, 300),
        limitations: strList(f.limitations, 5, 300), evidenceRefs: refsCited, workflow: workflow.id }
      const { entry } = await createEntry({ ...owner, kind: 'finding', status: 'published', session, title,
        symbol: str(f.symbol, 16)?.toUpperCase() ?? null, parentId: parent.id, body, reason }, { prismaClient })
      const evidence = await linkAll(entry.id, f.evidence)
      const builds = await buildsOn(entry.id, f.builds)
      if (parent.kind === 'question') await linkEntries({ fromEntryId: entry.id, toEntryId: parent.id, relation: 'answers', session }, { prismaClient })
      else if (parent.kind === 'thesis') await linkEntries({ fromEntryId: entry.id, toEntryId: parent.id, relation: 'tests', session }, { prismaClient })
      const publication = await publish({ entry, body, evidence, relatesTo: { kind: parent.kind, title: parent.title } })
      return { entryId: entry.id, evidence: evidence.length, published: Boolean(publication), answers: parent.kind === 'question' ? parent.id : undefined, ...(builds ? { builds } : {}) }
    })
  }

  const challengeLimit = profile.challengeLimit
  for (const c of (proposal.challenges ?? []).slice(0, challengeLimit)) {
    const title = str(c.title, 300)
    const target = view.map[c.target]
    if (!target?.entryId) { fail('challenge', 'unknown peer thesis', title); continue }
    if (!citations(c.evidence).length) { fail('challenge', 'a challenge must cite evidence', title); continue }
    await run('challenge_opened', title, async () => {
      const { entry } = await createEntry({ ...owner, kind: 'question', status: 'open', session, title: title ?? `Challenge to @${target.owner}: ${target.title}`,
        symbol: target.symbol ?? null, body: { question: c.argument, whyItMatters: c.withdrawIf ? `Would withdraw if: ${c.withdrawIf}` : null,
          method: `Challenge to @${target.owner}'s thesis "${target.title}"` }, reason }, { prismaClient })
      await linkEntries({ fromEntryId: entry.id, toEntryId: target.entryId, relation: 'challenges', session, note: str(c.argument, 300) }, { prismaClient })
      const evidence = await linkAll(entry.id, c.evidence)
      return { entryId: entry.id, target: `@${target.owner}`, evidence: evidence.length }
    })
  }

  const revisedTheses = new Set(applied.filter(a => a.type === 'thesis_revised').map(a => a.entryId))
  for (const r of (proposal.responses ?? []).slice(0, LIMITS.responses)) {
    const thread = view.map[r.challenge]
    if (!thread || thread.kind !== 'challenge_thread') { fail('response', 'unknown challenge ref'); continue }
    const response = str(r.response, 1500)
    if (!concrete(response)) { fail('response', 'a reply needs reasons', thread.title); continue }
    const stance = ['accept', 'partially_accept', 'rebut'].includes(r.stance) ? r.stance : null
    if (!stance) { fail('response', 'stance must be accept, partially_accept or rebut', thread.title); continue }
    let thesisAction = ['revised', 'kept', 'closed'].includes(r.thesisAction) ? r.thesisAction : 'kept'
    // A reply cannot claim a revision that did not happen.
    if (thesisAction !== 'kept' && !revisedTheses.has(thread.target.id)) {
      fail('response_action', `reply said "${thesisAction}" without a matching thesis revision; recorded as kept`, thread.title)
      thesisAction = 'kept'
    }
    await run('challenge_answered', thread.title, async () => {
      const { entry } = await createEntry({ ...owner, kind: 'response', status: 'published', session,
        title: `Reply to @${thread.challenger}: ${thread.target.title}`.slice(0, 300), symbol: thread.target.symbol ?? null,
        parentId: thread.target.id, body: { response, stance, thesisAction, challenger: thread.challenger }, reason }, { prismaClient })
      await linkEntries({ fromEntryId: entry.id, toEntryId: thread.challengeId, relation: 'responds', session }, { prismaClient })
      const evidence = await linkAll(entry.id, r.evidence)
      return { entryId: entry.id, challenger: `@${thread.challenger}`, stance, thesisAction, evidence: evidence.length }
    })
  }

  for (const c of (proposal.corrections ?? []).slice(0, LIMITS.corrections)) {
    const f = get(c.finding, 'finding')
    const note = str(c.note, 800)
    if (!f || !concrete(note)) { fail('correction', 'a correction needs a known finding and a note'); continue }
    await run('finding_corrected', f.title, async () => {
      await correctFinding({ entryId: f.id, note, correctedText: str(c.correctedText, 800), by: 'agent', byHandle: profile.ownerKind === 'platform_agent' ? handle : null, session, actor: 'model' }, { prismaClient })
      return { entryId: f.id }
    })
  }

  const replied = new Set(applied.filter(a => a.type === 'challenge_answered').map(a => a.title))
  for (const t of view.incoming ?? []) {
    if (!t.r.replies?.some(x => x.by === t.r.target.owner) && !replied.has(t.r.title)) fail('response', 'challenge left without a reply; carried to the next session', t.r.title)
  }

  const se = proposal.selfEvaluation
  if (se && view.evaluation) {
    const summary = str(se.summary, 1500)
    const lists = ['wentWell', 'wentWrong', 'recurringMistakes', 'unsupportedAssumptions', 'knowledgeGaps', 'investigateNext', 'changes']
    const body = Object.fromEntries(lists.map(k => [k, strList(se[k], k === 'investigateNext' ? 4 : 6, 300)]))
    const sc = view.evaluation.scorecard
    const problems = sc.refusals.length + sc.expectations.missed + sc.theses.invalidated + sc.findings.corrected + sc.challengesReceived.accepted
    if (!summary || !concrete(summary) || !/\d/.test(summary)) fail('self_evaluation', 'the summary must cite scorecard numbers')
    else if (problems > 0 && !body.recurringMistakes.length && !body.wentWrong.length) fail('self_evaluation', 'the scorecard shows problems; name them', summary)
    else {
      await run('self_evaluation', `Self-evaluation ${view.evaluation.from}–${view.evaluation.to}`, async () => {
        const parent = view.objectives[0]?.r
        if (!parent) throw new Error('no active objective')
        const { entry } = await createEntry({ ...owner, kind: 'evaluation', status: 'recorded', session, parentId: parent.id,
          title: `Self-evaluation ${view.evaluation.from} to ${view.evaluation.to}`,
          body: { periodFrom: view.evaluation.from, periodTo: view.evaluation.to, summary, ...body, scorecard: sc }, reason }, { prismaClient })
        return { entryId: entry.id, mistakes: body.recurringMistakes.length, gaps: body.knowledgeGaps.length }
      })
    }
  }

  for (const ex of (Array.isArray(proposal.experiments) ? proposal.experiments : []).slice(0, profile.lab ? 1 : 0)) {
    const parent = get(ex?.question, 'question') ?? get(ex?.question, 'thesis')
    if (!parent) { fail('experiment', 'an experiment must serve one of your questions or theses (Q or T ref)'); continue }
    const pending = view.experiments.filter(x => ['queued', 'running'].includes(x.r.status)).length
    if (pending >= 3) { fail('experiment', `${pending} experiments are still running; wait for results`, str(ex.hypothesis, 300)); continue }
    const built = buildExperimentRequest({ handle, proposal: ex, ledgerRef: parent.id })
    if (built.error) { fail('experiment', built.error, str(ex.hypothesis, 300)); continue }
    const lab = await commissionExperiment(engine, built.request)
    if (!['queued', 'deduplicated'].includes(lab.status)) { fail('experiment', `laboratory ${lab.status}: ${lab.reason ?? ''}`, built.request.hypothesis); continue }
    const req = lab.request ?? {}
    await run('experiment_commissioned', built.request.hypothesis, async () => {
      const { entry } = await createEntry({ ...owner, kind: 'experiment', status: 'queued', session, parentId: parent.id,
        title: built.request.hypothesis.slice(0, 300),
        body: { requestId: req.request_id ?? 'unknown', preregistrationHash: req.preregistration_hash ?? null, hypothesis: built.request.hypothesis,
          spec: { target: built.request.target, method: built.request.method, inputs: built.request.inputs, dataset: built.request.dataset, lane: built.request.lane, baseline: built.request.baseline, horizon: built.request.horizon, family: built.request.family },
          deduplicated: lab.status === 'deduplicated' }, reason }, { prismaClient })
      return { entryId: entry.id, requestId: req.request_id ?? null, deduplicated: lab.status === 'deduplicated' }
    })
  }
  for (const it of (Array.isArray(proposal.interpretations) ? proposal.interpretations : []).slice(0, 3)) {
    const x = get(it?.experiment, 'experiment')
    const text = str(it?.interpretation, 1200)
    if (!x || !['published', 'failed'].includes(x.status) || !text || !concrete(text)) { fail('interpretation', 'needs a returned experiment and an interpretation'); continue }
    await run('experiment_interpreted', x.title, async () => {
      const { entry } = await reviseEntry({ entryId: x.id, expectedRevision: x.currentRevision, session, status: 'interpreted', body: { interpretation: text }, reason }, { prismaClient })
      x.currentRevision = entry.currentRevision
      return { entryId: x.id, verdict: x.body?.verdict ?? null }
    })
  }

  for (const rq of (Array.isArray(proposal.requests) ? proposal.requests : []).slice(0, profile.collaborate ? 1 : 0)) {
    const to = typeof rq?.to === 'string' ? rq.to.replace(/^@/, '').toLowerCase() : ''
    const question = str(rq?.question, 600)
    const about = get(rq?.about)
    if (!PERSONALITY_METHODOLOGIES[to] || to === handle) { fail('request', `unknown agent "${rq?.to}"`); continue }
    if (!question || !concrete(question) || !about || about.ownerId !== handle) { fail('request', 'a request needs a question and the entry it serves', question); continue }
    const open = await prismaClient.researchLedgerEntry.count({ where: { ownerKind: 'platform_agent', ownerId: to, kind: 'question', status: { in: ['open', 'investigating'] } } })
    if (open >= 8) { fail('request', `@${to} already has ${open} open questions`, question); continue }
    await run('request_sent', question, async () => {
      const [objective] = await prismaClient.researchLedgerEntry.findMany({ where: { ownerKind: 'platform_agent', ownerId: to, kind: 'objective', status: 'active' }, orderBy: { createdAt: 'asc' }, take: 1 })
      if (!objective) throw new Error(`@${to} has no active objective`)
      const { entry } = await createEntry({ ownerKind: 'platform_agent', ownerId: to, kind: 'question', status: 'open', session, parentId: objective.id,
        title: question.slice(0, 300), body: { question, whyItMatters: `Requested by @${handle}: ${str(rq.why, 500) ?? about.title}`.slice(0, 600) }, reason: `request:${handle}:${session}` }, { prismaClient })
      await linkEntries({ fromEntryId: entry.id, toEntryId: about.id, relation: 'requested_by', session, note: str(rq.why, 300) }, { prismaClient })
      return { entryId: entry.id, to: `@${to}` }
    })
  }

  for (const ho of (Array.isArray(proposal.outlooks) ? proposal.outlooks : []).slice(0, 2)) {
    const h = ho?.horizon
    if (!view.outlookDue.includes(h)) { fail('outlook', `horizon "${h}" is not due this session`); continue }
    if (!str(ho.stance, 1500)) { fail('outlook', 'an outlook needs a stance', h); continue }
    const previous = latestOutlook(view.outlooks, h)
    if (previous && !str(ho.changeFromPrevious, 800)) { fail('outlook', 'say what changed since the previous outlook for this horizon', h); continue }
    const label = HORIZONS[h].label
    const through = coversThrough(session, h)
    const statements = []
    const checks = []
    for (const x of (Array.isArray(ho.expectations) ? ho.expectations : []).slice(0, 5)) {
      const statement = typeof x === 'string' ? x : str(x?.statement, 400)
      if (!statement || !/\d/.test(statement) || !concrete(statement)) { fail('outlook_expectation', 'an expectation needs a number or threshold', label); continue }
      statements.push(statement)
      const c = x?.check
      if (c && typeof c === 'object') {
        // The symbol comes from the check, or from the statement when it names exactly one ticker with a cited range.
        const ranged = [...new Set(pack.items.filter(i => i.kind === 'range_and_base_rates').map(i => i.title.split(' ')[0]))]
        const named = ranged.filter(t => new RegExp(`\\b${t}\\b`).test(statement))
        const symbol = String(c.symbol ?? (named.length === 1 ? named[0] : '')).toUpperCase()
        const bounds = numeric(c.lower) && numeric(c.upper) ? { lower: Number(c.lower), upper: Number(c.upper) } : engineRangeBounds(pack, symbol, HORIZONS[h].sessions)
        const check = { symbol, metric: 'close_within_range', anchorSession: session, horizonSessions: HORIZONS[h].sessions, lower: bounds?.lower ?? NaN, upper: bounds?.upper ?? NaN }
        if (/^[A-Z][A-Z0-9.-]{0,9}$/.test(check.symbol) && check.lower > 0 && check.upper > check.lower) checks.push({ statement, check })
        else fail('outlook_check', 'check dropped: needs a symbol and 0 < lower < upper', statement)
      }
    }
    await run('outlook_published', `${label} outlook`, async () => {
      // Checked expectations become watch items due at the end of the period, graded by Alpha Engine.
      const parent = view.objectives[0]?.r
      const checkEntryIds = []
      for (const { statement, check } of parent ? checks : []) {
        const { entry: w } = await createEntry({ ...owner, kind: 'watch_item', status: 'scheduled', session, parentId: parent.id,
          title: `${label} outlook: ${check.symbol}`.slice(0, 300), symbol: check.symbol, eventDate: through, eventDateBasis: 'confirmed',
          body: { eventType: 'scheduled_review', expectation: statement, check }, reason }, { prismaClient })
        checkEntryIds.push(w.id)
      }
      const { entry } = await createEntry({ ...owner, kind: 'outlook', status: 'published', session, title: `${label} outlook ${session}`,
        body: { horizon: h, coversThrough: through, stance: ho.stance, posture: str(ho.posture, 300), drivers: strList(ho.drivers, 6, 300),
          expectations: statements, wouldChangeMind: strList(ho.wouldChangeMind, 5, 300), changeFromPrevious: str(ho.changeFromPrevious, 800), checkEntryIds },
        reason }, { prismaClient })
      return { entryId: entry.id, horizon: h, expectations: statements.length, checks: checkEntryIds.length }
    })
  }

  const o = proposal.outlook
  if (o && str(o.stance, 1500)) {
    await run('outlook_published', 'Outlook', async () => {
      const { entry } = await createEntry({ ...owner, kind: 'outlook', status: 'published', session, title: `Outlook ${session}`,
        body: { stance: o.stance, posture: o.posture, priorities: strList(o.priorities, 6, 300), watching: strList(o.watching, 8, 300) }, reason }, { prismaClient })
      return { entryId: entry.id }
    })
  }

  return { applied, rejected, cited: evidenceIds.size, citedRefs: [...evidenceIds.keys()] }
}

async function publisher(handle, prismaClient) {
  const profile = await prismaClient.publicProfile.findFirst({ where: { handle, profileKind: 'platform_personality', status: 'active' } })
  return async ({ entry, body, evidence, relatesTo }) => {
    if (!profile || profile.visibility !== 'public') return null
    const data = buildPublicResearchPublication({
      profile, publishedByUserId: profile.ownerUserId, sourceKind: 'research_ledger_finding',
      sourceRecord: { ...entry, body, evidence, relatesTo }, sessionDate: entry.openedSession,
      headline: entry.title, summary: body.claim
    })
    return prismaClient.publicResearchPublication.create({ data })
  }
}

/**
 * Publishes any of the agent's published findings that have no public projection yet (for
 * example, findings written before the personality's public profile existed). Idempotent.
 */
export async function publishPendingFindings(handle, { prismaClient = prisma } = {}) {
  const profile = await prismaClient.publicProfile.findFirst({ where: { handle, profileKind: 'platform_personality', status: 'active' } })
  if (!profile || profile.visibility !== 'public') return 0
  const findings = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: 'platform_agent', ownerId: handle, kind: 'finding', status: 'published' }, take: 50
  })
  const publish = await publisher(handle, prismaClient)
  let count = 0
  for (const f of findings) {
    const prior = await prismaClient.publicResearchPublication.findFirst({
      where: { profileId: profile.id, sourceKind: 'research_ledger_finding', sourceRefId: f.id }
    })
    if (prior) continue
    const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: f.id, revision: f.currentRevision } })
    const links = await prismaClient.researchLedgerLink.findMany({ where: { fromEntryId: f.id } })
    const evIds = links.filter(l => l.evidenceId).map(l => l.evidenceId)
    const rows = evIds.length ? await prismaClient.researchLedgerEvidence.findMany({ where: { id: { in: evIds } } }) : []
    const evidence = links.filter(l => l.evidenceId).flatMap(l => {
      const e = rows.find(r => r.id === l.evidenceId)
      return e ? [{ title: e.title, sourceKind: e.sourceKind, sourceRef: e.sourceRef, url: e.url, session: e.session, evidenceClass: e.evidenceClass, relation: l.relation }] : []
    })
    const parent = f.parentId ? await prismaClient.researchLedgerEntry.findFirst({ where: { id: f.parentId } }) : null
    try {
      if (await publish({ entry: f, body: rev?.body ?? {}, evidence, relatesTo: parent ? { kind: parent.kind, title: parent.title } : null })) count += 1
    } catch { /* an unpublishable finding (e.g. no evidence) stays private */ }
  }
  return count
}

/**
 * Runs (at most once per session) one personality's research workflow.
 * Returns the ResearchRun row. Never throws for model or budget failures; they are logged.
 */
export async function runResearchSession({ handle, ...options }) {
  const profile = agentProfile(handle)
  if (!profile) throw new Error(`No research workflow for ${handle}`)
  return runOwnerResearchSession({ profile, ...options })
}

/** One session of the shared research workflow for any ledger owner (see owners.js). */
export async function runOwnerResearchSession({ profile, session, engine, provider, governor, prismaClient = prisma, filingsClient = null, force = false, env = process.env, model = researchModel(env) }) {
  const { workflow, methodology, persona } = profile
  const handle = profile.ownerId
  if (!SESSION.test(session)) throw new Error('session must be YYYY-MM-DD')
  const key = { ownerKind: profile.ownerKind, ownerId: handle, session }

  const prior = await prismaClient.researchRun.findFirst({ where: key })
  if (prior && ['completed', 'skipped', 'running'].includes(prior.status) && !force) return prior
  const run = prior
    ? await prismaClient.researchRun.update({ where: { id: prior.id }, data: { status: 'running', reason: null } })
    : await prismaClient.researchRun.create({ data: { ...key, workflow: workflow.id, status: 'running' } })
  const finish = data => prismaClient.researchRun.update({ where: { id: run.id }, data })

  try {
    const labChanges = profile.lab ? await syncCommissionedExperiments({ handle, engine, session, prismaClient }).catch(() => []) : []
    const state = await loadState(profile, prismaClient)
    const swept = [...labChanges, ...await sweep(handle, state, session, prismaClient)]
    const focus = attention(workflow, state, session)
    if (!focus.run && !force) {
      return finish({ status: 'skipped', reason: `not a ${workflow.id} day and nothing due`, applied: swept })
    }
    // Step 1: plan an investigation from the agent's own record, then retrieve what it asked for.
    const previousRuns = await prismaClient.researchRun.findMany({ where: { ownerKind: profile.ownerKind, ownerId: handle, status: 'completed' }, orderBy: { createdAt: 'desc' }, take: 12 })
    // What earlier investigations concluded, newest first: the agent's working memory across sessions.
    const history = previousRuns.filter(r => r.session < session)
      .map(r => { const inv = (Array.isArray(r.applied) ? r.applied : []).find(a => a.type === 'investigation'); return inv ? { ...inv, session: r.session } : null })
      .filter(Boolean)
    state.lastInvestigation = history[0] ?? null
    const recalled = history.slice(0, 6)
    const leads = await investigationLeads({ handle, state, prismaClient })
    const symbols = allowedSymbols({ persona, state })
    let plan = null
    try {
      const planPrompt = buildPlanPrompt({ persona, methodology, session, leads, symbols, voice: profile.voice, history: recalled, labCatalog: profile.lab && typeof engine?.submitExperimentRequest === 'function' ? labCatalogText() : null })
      const planned = await guardedModelCall({
        governor, botId: profile.botId, userId: profile.userId, cycleId: `research:${handle}:${session}`, jobKey: `research-plan:${session}`, model,
        run: () => provider.completeStructured({ systemPrompt: planPrompt.system, userPrompt: planPrompt.user, model, temperature: 0.4, maxTokens: 500 })
      })
      plan = normalizePlan(planned?.structured, { leads, symbols })
    } catch (error) {
      if (isSpendBlock(error)) return finish({ status: 'budget_blocked', reason: String(error.message).slice(0, 300), applied: swept })
    }
    if (plan) plan.questionEntry = await investigationQuestion({ handle, plan, state, session, prismaClient })

    // Step 2: the research session, with the investigation's evidence first.
    const pack = await buildEvidencePack({ handle, request: { ...mergeRequest(workflow.evidence(persona.symbols, session), plan), peers: profile.collaborate }, session, engine, prismaClient, filingsClient })
    const view = refs(state, pack.peers)
    view.outlookDue = focus.outlooks
    view.lastEvaluation = state.evaluations?.at(-1) ?? null
    if (focus.evaluation) {
      const from = view.lastEvaluation?.body?.periodTo ? addDays(view.lastEvaluation.body.periodTo, 1) : (state.firstActivity ?? session)
      view.evaluation = { from, to: session, scorecard: await researchScorecard(handle, { from, to: session, ownerKind: profile.ownerKind }, { prismaClient }) }
    }
    view.outlooks = state.outlooks
    const investigationRef = plan?.questionEntry ? view.questions.find(q => q.r.id === plan.questionEntry.id)?.ref ?? null : null
    const prompt = buildPrompt({ handle, profile, methodology: { ...methodology, thesisRequires: methodology.thesisRequires }, workflow, session, view, pack, focus, plan, investigationRef, history: recalled })

    let result
    try {
      result = await guardedModelCall({
        governor, botId: profile.botId, userId: profile.userId, cycleId: `research:${handle}:${session}`,
        jobKey: `research:${session}`, model,
        run: () => provider.completeStructured({ systemPrompt: prompt.system, userPrompt: prompt.user, model, temperature: 0.3, maxTokens: 2500 })
      })
    } catch (error) {
      const blocked = isSpendBlock(error)
      return finish({ status: blocked ? 'budget_blocked' : 'failed', reason: String(error.message).slice(0, 300),
        evidenceCount: pack.items.length, evidence: offeredRecord(pack), applied: swept })
    }

    const proposal = result?.structured && typeof result.structured === 'object' ? scrub(result.structured) : {}
    // An experiment designed in the plan serves the investigation question, unless the session commissioned its own.
    if (plan?.experiment && investigationRef && !(Array.isArray(proposal.experiments) && proposal.experiments.length)) {
      proposal.experiments = [{ ...plan.experiment, question: investigationRef }]
    }
    const publish = profile.publicFindings ? await publisher(handle, prismaClient) : async () => null
    const out = await applyProposal({ handle, profile, session, workflow, proposal, view, pack, prismaClient, publish, engine })
    if (plan) out.applied.unshift(investigationRecord(plan, proposal.investigation, out.applied))
    if (profile.publicFindings) await publishPendingFindings(handle, { prismaClient }).catch(() => 0)
    const call = await prismaClient.aiUsageCall.findFirst({ where: { botId: profile.usageBotId, jobKey: `${profile.jobPrefix}research:${session}` } }).catch(() => null)
    return finish({
      status: 'completed', model: result.model ?? model, costCents: call?.actualCents ?? null,
      evidenceCount: pack.items.length, evidence: offeredRecord(pack, { citedRefs: out.citedRefs }), summary: str(proposal.workSummary, 2000),
      reason: focus.due.length ? focus.due.join('; ').slice(0, 300) : 'scheduled review',
      applied: [...swept, ...out.applied],
      rejected: [
        ...out.rejected,
        // Why no finding was published, in the agent's words (shown to operators, not counted as a refusal).
        ...(!out.applied.some(a => a.type === 'finding_published') && str(proposal.noFindingReason, 300)
          ? [{ type: 'no_finding', reason: str(proposal.noFindingReason, 300) }] : []),
        ...pack.errors.map(e => ({ type: 'evidence', reason: e }))
      ]
    })
  } catch (error) {
    return finish({ status: 'failed', reason: String(error?.message ?? error).slice(0, 300) })
  }
}
