/**
 * Autonomous investigation: a planning step before the research session. The runner lists leads
 * from the agent's own record (unanswered questions, theses with conflicting evidence, challenges,
 * missed expectations, peers who disagree on the same symbol, last session's next step). The agent
 * picks one line of investigation, states a hypothesis and what would settle it, and asks for
 * specific evidence. The runner retrieves it through the evidence gateway and the main session must
 * conclude the investigation. The plan is one small model call under the same research budget.
 */
const SYMBOL = /^[A-Z][A-Z0-9.-]{0,9}$/
const KNOWLEDGE_CATEGORIES = Object.freeze(['directional_hypothesis', 'price_range', 'forward_strategy'])
const PER_TYPE = 3

export async function investigationLeads({ handle, state, prismaClient }) {
  const leads = []
  const add = (kind, text, target = null) => leads.push({ ref: `L${leads.length + 1}`, kind, text, target })

  // A challenge still owed a reply comes first, then the step the last investigation left open.
  for (const t of state.incoming ?? []) {
    if (!t.replies?.some(r => r.by === t.target.owner)) add('challenge', `Owed a reply: @${t.challenger} challenges your thesis "${t.target.title}": ${t.argument ?? t.title}`, { thesisId: t.target.id })
  }
  if (state.lastInvestigation?.nextStep && state.lastInvestigation.conclusion !== 'answered') {
    add('continue', `Continue last investigation ("${state.lastInvestigation.question}"): ${state.lastInvestigation.nextStep}`,
      state.lastInvestigation.questionId ? { followsQuestionId: state.lastInvestigation.questionId } : null)
  }
  const lastEval = state.evaluations?.at(-1)
  for (const next of (lastEval?.body?.investigateNext ?? []).slice(0, 2)) add('self_evaluation', `From your last self-evaluation: ${next}`)
  for (const x of state.experiments ?? []) {
    if (['published', 'failed'].includes(x.status) && !x.body?.interpretation) add('experiment_result', `Your commissioned experiment "${x.body?.hypothesis ?? x.title}" returned: ${x.body?.verdict ?? x.status}. What does it change?`)
  }
  for (const t of state.incoming ?? []) {
    if (t.replies?.some(r => r.by === t.target.owner)) add('challenge', `@${t.challenger} challenges your thesis "${t.target.title}" (you replied; is it settled?): ${t.argument ?? t.title}`, { thesisId: t.target.id })
  }
  for (const w of state.resolved ?? []) {
    const missed = w.body?.grade?.result === 'fail' || (!w.body?.grade && w.body?.expectationMet === 'no')
    if (missed) add('missed_expectation', `Your expectation "${w.body.expectation}" for ${w.title} was missed: why?`)
  }
  const thesisIds = state.theses.map(t => t.id)
  const links = thesisIds.length
    ? await prismaClient.researchLedgerLink.findMany({ where: { fromEntryId: { in: thesisIds }, evidenceId: { not: null } }, take: 400 })
    : []
  for (const t of state.theses) {
    const mine = links.filter(l => l.fromEntryId === t.id)
    if (mine.some(l => l.relation === 'supports') && mine.some(l => l.relation === 'contradicts')) {
      add('contradiction', `Your thesis "${t.title}" has evidence both for and against it: which is right?`, { thesisId: t.id })
    }
  }
  const symbols = [...new Set(state.theses.map(t => t.symbol).filter(Boolean))]
  if (symbols.length) {
    const peers = await prismaClient.researchLedgerEntry.findMany({
      where: { ownerKind: 'platform_agent', kind: 'thesis', symbol: { in: symbols }, status: { in: ['investigating', 'active', 'under_review'] }, NOT: { ownerId: handle } },
      take: 6
    })
    for (const p of peers) add('peer_view', `@${p.ownerId} also has a thesis on ${p.symbol}: "${p.title}". Does it agree with yours?`, { symbol: p.symbol })
  }
  for (const q of state.questions) {
    const requested = /^Requested by @/.test(q.body?.whyItMatters ?? '')
    add(requested ? 'request' : 'question', `${requested ? q.body.whyItMatters.split(':')[0] : 'Open question'} "${q.title}": ${q.body?.question ?? ''}`, { questionId: q.id })
  }
  return leads.slice(0, 10)
}

export function allowedSymbols({ persona, state }) {
  return [...new Set([...(persona.symbols ?? []), ...state.theses, ...state.questions, ...state.watch].map(x => typeof x === 'string' ? x : x.symbol).filter(s => s && SYMBOL.test(s)))].slice(0, 24)
}

/** Earlier investigations, one line each: what was asked and how it ended. */
export function investigationHistoryLines(history = []) {
  return history.map(h => `${h.session} ${h.question} -> ${h.conclusion}${h.summary ? `: ${String(h.summary).slice(0, 240)}` : ''}`)
}

export function buildPlanPrompt({ persona, methodology, session, leads, symbols, labCatalog = null, voice = null, history = [] }) {
  const system = [
    `You are ${persona.name}, a TradeLoom research agent. ${methodology.approach}`,
    ...(voice ? [`Your expertise: ${voice.expertise.join('; ')}. The question you always ask: ${voice.perspective}`] : []),
    'Plan this session\'s investigation before you see any evidence. Pick ONE line of inquiry: a lead below or a new question your methodology raises.',
    'State a hypothesis that could be wrong and what result would settle it, then request only the evidence that would test it.',
    'Prefer questions that could change one of your theses, or settle a disagreement, over restating what you already know.',
    ...(labCatalog ? ['If no evidence you can request could settle the question (it needs a new test of whether some input predicts ranges, ranks or big moves beyond the baseline), also design an experiment for Alpha Engine\'s laboratory. It is pre-registered and screened without the holdout; the verdict arrives in a later session.', 'LAB VOCABULARY', labCatalog] : [])
  ].join('\n')
  const user = [
    `Session ${session}.`, '', 'LEADS', ...(leads.length ? leads.map(l => `${l.ref} [${l.kind}] ${l.text}`) : ['(none: propose a new question from your methodology)']),
    ...(history.length ? ['', 'YOUR EARLIER INVESTIGATIONS (do not repeat a refuted or settled line unless new evidence could change it)', ...investigationHistoryLines(history)] : []),
    '', 'EVIDENCE YOU CAN REQUEST',
    `- context (price ranges and base rates) for: ${symbols.join(', ')}`,
    `- regime (trend and market state) for: ${symbols.join(', ')}`,
    `- filings (SEC metadata and next-report estimate) for: ${symbols.join(', ')}`,
    `- fundamentals (the company file: reported figures, sector rank, recent behaviour, studies that apply) for: ${symbols.join(', ')}`,
    `- analogs (what followed the most similar past states over the next month) for: ${symbols.join(', ')}`,
    `- knowledge (Alpha Engine registry) categories: ${KNOWLEDGE_CATEGORIES.join(', ')}`,
    '', 'Return JSON: {"lead": "L1 or null", "question": "<the question you will investigate>", "hypothesis": "<what you expect to find>", "wouldSettle": "<the result that would answer it either way>",',
    ` "retrieve": {"context": ["<ticker>"], "regime": ["<ticker>"], "filings": ["<ticker>"], "fundamentals": ["<ticker>"], "analogs": ["<ticker>"], "knowledge": ["<category>"]}${labCatalog ? ', "experiment": {"hypothesis": "<testable claim that can fail>", "target": "<lab target>", "method": "ridge", "inputs": ["<expression>"], "family": "<short_slug>"} (omit unless needed)' : ''}} (at most ${PER_TYPE} per list)`
  ].join('\n')
  return { system, user }
}

/** Validates the plan against the leads and the allowed symbols; anything unknown is dropped. */
export function normalizePlan(raw, { leads, symbols }) {
  if (!raw || typeof raw !== 'object') return null
  const question = typeof raw.question === 'string' ? raw.question.trim().slice(0, 600) : ''
  if (question.length < 12) return null
  const pick = (list, ok) => [...new Set((Array.isArray(list) ? list : []).map(s => String(s).trim()).filter(ok))].slice(0, PER_TYPE)
  const sym = s => symbols.includes(s.toUpperCase())
  const r = raw.retrieve && typeof raw.retrieve === 'object' ? raw.retrieve : {}
  return {
    lead: leads.find(l => l.ref === raw.lead) ?? null,
    question,
    hypothesis: typeof raw.hypothesis === 'string' ? raw.hypothesis.trim().slice(0, 600) : null,
    experiment: raw.experiment && typeof raw.experiment === 'object' && !Array.isArray(raw.experiment) ? raw.experiment : null,
    wouldSettle: typeof raw.wouldSettle === 'string' ? raw.wouldSettle.trim().slice(0, 600) : null,
    retrieve: {
      context: pick(r.context, sym).map(s => s.toUpperCase()),
      regime: pick(r.regime, sym).map(s => s.toUpperCase()),
      filings: pick(r.filings, sym).map(s => s.toUpperCase()),
      fundamentals: pick(r.fundamentals, sym).map(s => s.toUpperCase()),
      analogs: pick(r.analogs, sym).map(s => ({ mode: 'ticker', symbol: s.toUpperCase(), horizon: 21 })),
      knowledge: pick(r.knowledge, c => KNOWLEDGE_CATEGORIES.includes(c)).map(category => ({ category }))
    }
  }
}

/** The plan's requests go first, so the evidence that tests the hypothesis is never crowded out. */
export function mergeRequest(baseline, plan) {
  if (!plan) return baseline
  const uniq = (a = [], b = [], key = x => x) => { const seen = new Set(); return [...a, ...b].filter(x => !seen.has(key(x)) && seen.add(key(x))) }
  return {
    ...baseline,
    knowledge: uniq(plan.retrieve.knowledge, baseline.knowledge, k => JSON.stringify(k)),
    context: uniq(plan.retrieve.context, baseline.context),
    regime: uniq(plan.retrieve.regime, baseline.regime),
    filings: uniq(plan.retrieve.filings, baseline.filings),
    fundamentals: uniq(plan.retrieve.fundamentals, baseline.fundamentals),
    analogs: uniq(plan.retrieve.analogs, baseline.analogs, a => `${a.mode}:${a.symbol}:${a.horizon}`)
  }
}
