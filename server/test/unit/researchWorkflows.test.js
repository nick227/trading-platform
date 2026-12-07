import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { MockLLMProvider } from '../../src/services/ai/providers/mockProvider.js'
import { ensureStandingObjectives, createEntry, PERSONALITY_METHODOLOGIES } from '../../src/services/researchLedger/index.js'
import { WORKFLOWS, rotate, weekday } from '../../src/services/researchWorkflows/workflows.js'
import { runResearchSession, attention } from '../../src/services/researchWorkflows/runner.js'
import { researchBudgets, researchUsage, ResearchBudgetConfigError } from '../../src/services/researchWorkflows/budgets.js'
import { buildEvidencePack } from '../../src/services/researchWorkflows/evidencePack.js'
import { resetEngineInputAvailabilityCache } from '../../src/services/researchLedger/engineEvidence.js'

const CONTEXT = JSON.parse(readFileSync(new URL('../fixtures/researchEvidence/aapl-research-context-v1.2.json', import.meta.url)))
const SESSION = '2026-12-04' // a Friday: Victor's workflow day
const KNOWLEDGE = {
  contract: 'alpha-engine-research-knowledge/v1', as_of_session: SESSION,
  summary: { total_findings: 1, directional_hypotheses_tested: 16, directional_hypotheses_supported: 0 },
  findings: [{ id: 'pit:H04', category: 'directional_hypothesis', title: 'H04: 12-1 momentum', status: 'unsupported',
    evidence_kind: 'historical_simulation', horizon_sessions: 21, metrics: { rank_ic: 0.004, p_holm: 1 },
    limitations: ['Failed Holm-Bonferroni gate.'], source_ref: 'alpha-engine:pit-findings:H04' }],
  experiments: { holdout_governance: { agent_holdout_access: 'forbidden' } }, limitations: []
}

function fakeEngine() {
  return {
    getResearchKnowledge: vi.fn(async () => KNOWLEDGE),
    getMarketResearchContext: vi.fn(async (symbol, asOf) => ({ ...CONTEXT, symbol, asOfSession: asOf })),
    getRegimeHistory: vi.fn(async () => ({ history: [{ asOf: '2026-12-03', regime: 'risk_on' }] }))
  }
}
function fakeGovernor() {
  return {
    reserve: vi.fn(async a => ({ id: 'call1', ...a, period: '2026-12', reservedCents: 5 })),
    settle: vi.fn(async () => ({ settled: true, status: 'completed', actualCents: 1 })),
    release: vi.fn(async () => ({ settled: true }))
  }
}

let db
beforeEach(async () => {
  db = createMemoryPrisma()
  resetEngineInputAvailabilityCache()
  await ensureStandingObjectives({ prismaClient: db, now: new Date('2026-12-04T20:00:00Z'), log: { log() {}, warn() {} } })
  await db.publicProfile.create({ data: { id: 'prof_victor', handle: 'victor', displayName: 'Victor', profileKind: 'platform_personality',
    status: 'active', visibility: 'public', ownerUserId: 'usr_platform_ai_victor' } })
})

describe('workflows', () => {
  it('gives each personality a distinct workflow with its own evidence request', () => {
    expect(Object.keys(WORKFLOWS).sort()).toEqual(Object.keys(PERSONALITY_METHODOLOGIES).sort())
    expect(new Set(Object.values(WORKFLOWS).map(w => w.id)).size).toBe(8)
    expect(WORKFLOWS.marcus.evidence([], SESSION).peers).toBe(true)
    expect(WORKFLOWS.eleanor.evidence(['MSFT', 'AAPL', 'AMZN', 'GOOGL'], SESSION).filings).toHaveLength(3)
    expect(WORKFLOWS.victor.evidence(['SPY', 'TLT', 'GLD', 'QQQ'], SESSION).regime.slice(0, 3)).toEqual(['SPY', 'TLT', 'GLD'])
  })
  it('rotates deterministically', () => {
    const u = ['A', 'B', 'C', 'D', 'E']
    expect(rotate(u, SESSION, 2, 'x')).toEqual(rotate(u, SESSION, 2, 'x'))
    expect(rotate(u, SESSION, 2, 'x')).toHaveLength(2)
    expect(weekday(SESSION)).toBe('fri')
  })
  it('attends on workflow days, first sessions and due work only', () => {
    const quiet = { total: 3, questions: [], theses: [], watch: [], outlooks: [{ openedSession: '2026-12-03' }] }
    expect(attention(WORKFLOWS.claire, quiet, '2026-12-03').run).toBe(false) // Thursday
    expect(attention(WORKFLOWS.claire, { ...quiet, total: 0 }, '2026-12-03').run).toBe(true)
    expect(attention(WORKFLOWS.claire, { ...quiet, watch: [{ status: 'scheduled', eventDate: '2026-12-05', title: 'X' }] }, '2026-12-03').due[0]).toMatch(/within 3 days/)
  })
})

describe('budgets', () => {
  const handles = Object.keys(PERSONALITY_METHODOLOGIES)
  it('defaults per-agent caps and applies overrides within the ceiling', () => {
    const b = researchBudgets(handles, { AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '500', RESEARCH_AGENT_BUDGETS: '{"victor": 60}' })
    expect(b.perAgent.victor).toBe(60)
    expect(b.perAgent.marcus).toBe(25)
    expect(b.totalCents).toBe(60 + 7 * 25)
  })
  it('refuses a configuration above the aggregate ceiling', () => {
    expect(() => researchBudgets(handles, { AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '100' })).toThrow(ResearchBudgetConfigError)
    expect(() => researchBudgets(handles, { AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '500', RESEARCH_AGENT_BUDGETS: '[1]' })).toThrow(/object/)
  })
  it('reports usage per agent', async () => {
    await db.aiUsageBucket.create({ data: { id: 'research:victor:2026-12', period: '2026-12', budgetCents: 25, spentCents: 3, reservedCents: 0 } })
    await db.aiUsageCall.create({ data: { id: 'c1', botId: 'victor', period: '2026-12', jobKey: 'research:2026-12-04', model: 'gpt-4o-mini', status: 'completed', reservedCents: 5, actualCents: 3 } })
    const u = await researchUsage(['victor'], { period: '2026-12', prismaClient: db, env: { AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '500' } })
    expect(u.agents.victor).toMatchObject({ budgetCents: 25, spentCents: 3, sessions: 1 })
    expect(u.enabled).toBe(false)
  })
})

describe('evidence pack', () => {
  it('builds cite-able items from the consolidated gateway', async () => {
    const pack = await buildEvidencePack({ handle: 'victor', request: WORKFLOWS.victor.evidence(['SPY', 'TLT', 'GLD', 'QQQ'], SESSION),
      session: SESSION, engine: fakeEngine(), prismaClient: db })
    expect(pack.items[0]).toMatchObject({ ref: 'E1', kind: 'engine_finding' })
    expect(pack.items[0].text).toMatch(/H04/)
    const regime = pack.items.find(i => i.kind === 'regime')
    expect(regime.text).toMatch(/regime risk_on.*VIX 21\.7/)
    const range = pack.items.find(i => i.kind === 'range_and_base_rates')
    expect(range.text).toMatch(/21-session 80% range \$313\.06–\$387\.42/)
    expect(pack.errors).toEqual([])
  })
})

describe('runResearchSession', () => {
  function provider(structured) {
    return new MockLLMProvider({ handler: async () => ({ structured, model: 'mock', usage: { prompt_tokens: 10, completion_tokens: 10 } }) })
  }
  const run = (llm, extra = {}) => runResearchSession({ handle: 'victor', session: SESSION, engine: fakeEngine(), provider: llm,
    governor: fakeGovernor(), prismaClient: db, ...extra })

  it('applies a cited thesis, question, watch item and finding, and publishes the finding', async () => {
    const llm = provider({
      workSummary: 'Regime is risk-on with VIX elevated; opened a regime thesis.',
      theses: [{ op: 'open', objective: 'O1', title: 'Risk-on, but volatility elevated', symbol: 'SPY', statement: 'Equities trend up while VIX stays above 20.',
        status: 'active', conviction: 0.5, invalidationConditions: ['SPY regime turns risk_off'], evidence: [{ ref: 'E2', relation: 'supports' }] }],
      questions: [{ op: 'open', objective: 'O1', title: 'Does VIX term structure invert?', question: 'Will VIX/VIX3M exceed 1?', dueBy: '2026-12-18' }],
      watchItems: [{ op: 'open', title: 'CPI release', eventType: 'macro', eventDate: '2026-12-10', expectation: 'Core CPI at or below 0.3% m/m' }],
      findings: [{ objective: 'O1', title: 'Momentum is not a validated edge', claim: 'Alpha Engine rejected 12-1 momentum (H04).',
        basis: 'Registry H04 failed the Holm gate.', limitations: ['Historical simulation only'], evidence: [{ ref: 'E1', relation: 'supports' }] }],
      outlook: { stance: 'Risk-on with elevated volatility.', priorities: ['Watch VIX term structure'] }
    })
    const out = await run(llm)
    expect(out.status).toBe('completed')
    expect(out.rejected.filter(r => r.type !== 'evidence')).toEqual([])
    expect(out.applied.map(a => a.type)).toEqual(['thesis_opened', 'question_opened', 'watch_opened', 'finding_published', 'outlook_published'])
    const thesis = (await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'thesis' } }))[0]
    expect(thesis.status).toBe('active')
    const watch = (await db.researchLedgerEntry.findMany({ where: { kind: 'watch_item' } }))[0]
    expect(watch.eventDateBasis).toBe('estimated')
    const ev = await db.researchLedgerEvidence.findMany({ where: { ownerId: 'victor' } })
    expect(ev.map(e => e.evidenceClass).sort()).toEqual(['descriptive', 'rejected'])
    expect(ev.every(e => e.provenance?.contentHash)).toBe(true)
    // P3 provenance: the run records what it was offered and cited, by Alpha Engine output; citations carry outputs.
    expect(out.evidence.contract).toBe('tradeloom-evidence-usage/v1')
    expect(out.evidence.offered.find(i => i.ref === 'E1').outputs[0]).toMatchObject({ id: 'directional_hypotheses', class: 'study', status: 'unsupported' })
    expect(out.evidence.cited.sort()).toEqual(['E1', 'E2'])
    expect(out.evidence.offered).toHaveLength(out.evidenceCount)
    expect(ev.every(e => Array.isArray(e.provenance?.outputs) && e.provenance.outputs.length)).toBe(true)
    const pubs = await db.publicResearchPublication.findMany({})
    expect(pubs).toHaveLength(1)
    expect(pubs[0].publicPayload.evidence[0].evidenceClass).toBe('rejected')
    expect(pubs[0].publicPayload.limitations).toEqual(['Historical simulation only'])
    // The prompt carries the evidence and forbids trading.
    expect(llm.calls[1].userPrompt).toMatch(/E1 \[engine_finding\]/)
    expect(llm.calls[1].systemPrompt).toMatch(/cannot place, size or schedule trades/)
    // Idempotent per session.
    expect((await run(llm)).id).toBe(out.id)
    expect(llm.calls).toHaveLength(2)
  })

  it('refuses uncited conclusions and invented evidence', async () => {
    const out = await run(provider({
      theses: [{ op: 'open', title: 'Active without evidence', statement: 'x', status: 'active', invalidationConditions: ['y'] }],
      findings: [{ objective: 'O1', title: 'Uncited', claim: 'x', basis: 'y', limitations: ['z'], evidence: [] },
        { objective: 'O1', title: 'Invented', claim: 'x', basis: 'y', limitations: ['z'], evidence: [{ ref: 'E99', relation: 'supports' }] }],
      watchItems: [{ op: 'open', title: 'No expectation', eventType: 'macro', eventDate: '2026-12-10', expectation: 'measurable' },
        { op: 'open', title: 'Earnings', eventType: 'earnings', eventDate: '2026-12-10', expectation: 'Revenue grows at least 10% year over year' }]
    }))
    expect(out.status).toBe('completed')
    // The unsupported "active" thesis is kept as investigating; everything else is refused.
    expect(out.applied).toEqual([expect.objectContaining({ type: 'thesis_opened', status: 'investigating' })])
    expect(out.rejected.map(r => r.reason)).toEqual(expect.arrayContaining(['an earnings event needs its company symbol',
      'an active thesis must cite supporting evidence; opened as investigating', 'a finding must cite evidence', 'an expectation must be written before the event']))
    expect(await db.publicResearchPublication.findMany({})).toHaveLength(0)
  })

  it('logs a budget block without writing research', async () => {
    const governor = fakeGovernor()
    governor.reserve.mockRejectedValue(new Error('Research budget exhausted'))
    const out = await run(provider({}), { governor })
    expect(out.status).toBe('budget_blocked')
    expect(await db.researchLedgerEntry.findMany({ where: { kind: 'thesis' } })).toHaveLength(0)
  })

  it('skips quiet days without a model call', async () => {
    for (const horizon of ['monthly', 'quarterly', 'annual']) {
      await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'outlook', status: 'published', session: '2026-12-02', title: 'Outlook', body: { stance: 'x', horizon } }, { prismaClient: db })
    }
    const llm = provider({})
    const out = await runResearchSession({ handle: 'victor', session: '2026-12-03', engine: fakeEngine(), provider: llm, governor: fakeGovernor(), prismaClient: db })
    expect(out.status).toBe('skipped')
    expect(llm.calls).toHaveLength(0)
  })

  it('lets the skeptic challenge another agent\'s thesis', async () => {
    const { entry } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'julian', kind: 'thesis', session: '2026-12-01', title: 'NVDA momentum continues',
      symbol: 'NVDA', body: { statement: 'Momentum persists.', conviction: 0.7 } }, { prismaClient: db })
    const out = await runResearchSession({ handle: 'marcus', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: provider({ challenges: [{ target: 'P1', title: 'Momentum was rejected', argument: 'H04 failed the Holm gate.', withdrawIf: 'a forward test passes', evidence: [{ ref: 'E1', relation: 'contradicts' }] }] }) })
    expect(out.applied[0]).toMatchObject({ type: 'challenge_opened', target: '@julian' })
    const links = await db.researchLedgerLink.findMany({ where: { toEntryId: entry.id } })
    expect(links[0].relation).toBe('challenges')
  })
})

describe('outlook and pulse after a session', () => {
  it('shows the finding with its citations, the last session and the pulse', async () => {
    const { getPersonalityResearchOutlook, getResearchPulse } = await import('../../src/services/researchLedger/index.js')
    await runResearchSession({ handle: 'victor', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: new MockLLMProvider({ handler: async () => ({ model: 'mock', usage: {}, structured: {
        workSummary: 'Checked the regime.',
        watchItems: [{ op: 'open', title: 'FOMC decision', eventType: 'macro', eventDate: '2026-12-16', expectation: 'The Fed holds its policy rate unchanged' }],
        findings: [{ objective: 'O1', title: 'Momentum is not validated', claim: 'H04 was rejected.', basis: 'Holm gate failed.',
          limitations: ['Historical only'], evidence: ['E1'] }] } }) }) })
    const o = await getPersonalityResearchOutlook('victor', { prismaClient: db, inputAvailability: { engine_regime: true }, now: new Date('2026-12-05T15:00:00Z') })
    expect(o.findings[0].citations[0]).toMatchObject({ evidenceClass: 'rejected', sourceKind: 'engine' })
    expect(o.findings[0].relatesTo.kind).toBe('objective')
    expect(o.lastSession).toMatchObject({ session: SESSION, summary: 'Checked the regime.', workflow: 'macro_regime' })
    expect(o.methodology.inputs.find(i => i.id === 'engine_regime').status).toBe('available')
    expect(o.activity.some(a => a.label === 'published a finding')).toBe(true)
    const pulse = await getResearchPulse({ prismaClient: db, now: new Date('2026-12-05T15:00:00Z') })
    expect(pulse.totals.findings).toBe(1)
    expect(pulse.findings[0]).toMatchObject({ handle: 'victor', evidenceClasses: ['rejected'] })
    expect(pulse.upcoming[0]).toMatchObject({ title: 'FOMC decision', eventDateBasis: 'estimated' })
    expect(pulse.lastResearchSession).toBe(SESSION)
  })
})

describe('earnings date grounding', () => {
  it('estimates the next report from the last periodic filing and snaps recalled dates to it', async () => {
    const { nextReportEstimate } = await import('../../src/services/researchWorkflows/evidencePack.js')
    expect(nextReportEstimate('2026-11-19', SESSION)).toBe('2027-02-18')
    let sym = null
    const filingsClient = { getFilings: async ({ symbols }) => { sym = symbols[0]; return [
      { symbol: sym, filingType: '10-Q', title: `${sym} Form 10-Q Filing (2026-11-19)`, url: 'https://www.sec.gov/10q', publishedAt: '2026-11-19T21:00:00Z' },
      { symbol: sym, filingType: '8-K', title: `${sym} Form 8-K Filing (2026-11-23)`, url: 'https://www.sec.gov/8k', publishedAt: '2026-11-23T13:00:00Z' }] } }
    const out = await runResearchSession({ handle: 'maya', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db, filingsClient, force: true,
      provider: new MockLLMProvider({ handler: async ({ userPrompt }) => {
        expect(userPrompt).toContain(`earnings_date_estimate] ${sym} next report (estimated 2027-02-18)`)
        return { model: 'mock', usage: {}, structured: { watchItems: [{ op: 'open', title: `${sym} quarterly earnings`, symbol: sym, eventType: 'earnings',
          eventDate: '2027-01-10', expectation: 'The 5-session move stays inside the cited 80% range' }] } }
      } }) })
    expect(out.status).toBe('completed')
    expect(out.applied[0]).toMatchObject({ type: 'watch_opened', eventDate: '2027-02-18', eventDateBasis: 'estimated' })
  })
})

describe('publishPendingFindings', () => {
  it('publishes findings written before the profile existed, once', async () => {
    const { publishPendingFindings } = await import('../../src/services/researchWorkflows/runner.js')
    await db.publicProfile.update({ where: { id: 'prof_victor' }, data: { visibility: 'private' } })
    await runResearchSession({ handle: 'victor', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: new MockLLMProvider({ handler: async () => ({ model: 'mock', usage: {}, structured: {
        findings: [{ objective: 'O1', title: 'Momentum is not validated', claim: 'H04 was rejected.', basis: 'Holm gate failed.',
          limitations: ['Historical only'], evidence: ['E1'] }] } }) }) })
    expect(await db.publicResearchPublication.findMany({})).toHaveLength(0)
    await db.publicProfile.update({ where: { id: 'prof_victor' }, data: { visibility: 'public' } })
    expect(await publishPendingFindings('victor', { prismaClient: db })).toBe(1)
    expect(await publishPendingFindings('victor', { prismaClient: db })).toBe(0)
    const [pub] = await db.publicResearchPublication.findMany({})
    expect(pub.publicPayload.evidence[0]).toMatchObject({ evidenceClass: 'rejected', relation: 'supports' })
  })
})

describe('stripRefs', () => {
  it('removes internal evidence refs from public prose', async () => {
    const { stripRefs } = await import('../../src/services/researchWorkflows/runner.js')
    expect(stripRefs('E6 directly states the regime (E6, E7).')).toBe('the cited evidence directly states the regime.')
    expect(stripRefs('E1-E5, E10-E11 all report unsupported results')).toBe('the cited evidence all report unsupported results')
    expect(stripRefs('No edge is validated by the Alpha Engine (E7).')).toBe('No edge is validated by the Alpha Engine.')
    expect(stripRefs('Challenge to P1 holds')).toBe('Challenge to the challenged thesis holds')
    expect(stripRefs('S&P 500 and Q3 EPS')).toBe('S&P 500 and Q3 EPS')
  })
})

describe('independent grading', () => {
  it('records a frozen check, refuses agent self-grading and lets only the grader record a grade', async () => {
    const { reviseEntry } = await import('../../src/services/researchLedger/index.js')
    const out = await runResearchSession({ handle: 'maya', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db, force: true,
      provider: new MockLLMProvider({ handler: async () => ({ model: 'mock', usage: {}, structured: { watchItems: [
        { op: 'open', title: 'AAPL earnings', symbol: 'AAPL', eventType: 'earnings', eventDate: '2027-01-29',
          expectation: 'The 5-session close stays inside $329.69-$363.92', check: { symbol: 'AAPL', horizonSessions: 5, lower: 329.69, upper: 363.92 } },
        { op: 'open', title: 'MSFT earnings', symbol: 'MSFT', eventType: 'earnings', eventDate: '2027-01-27',
          expectation: 'The 5-session close stays inside the 80% range', check: { horizonSessions: 5, lower: 400, upper: 300 } }] } }) }) })
    expect(out.applied[0]).toMatchObject({ type: 'watch_opened', check: true })
    expect(out.applied[1]).toMatchObject({ type: 'watch_opened', check: false })
    expect(out.rejected.some(r => r.type === 'watch_check')).toBe(true)
    const id = out.applied[0].entryId
    const [w] = await db.researchLedgerEntry.findMany({ where: { id } })
    const rev = await db.researchLedgerRevision.findFirst({ where: { entryId: id, revision: w.currentRevision } })
    expect(rev.body.check).toEqual({ symbol: 'AAPL', metric: 'close_within_range', anchorSession: '2027-01-29', horizonSessions: 5, lower: 329.69, upper: 363.92 })
    const opts = { prismaClient: db }
    await expect(reviseEntry({ entryId: id, expectedRevision: 1, session: SESSION, body: { check: { ...rev.body.check, upper: 400 } } }, opts)).rejects.toThrow(/check cannot change/)
    const grade = { result: 'pass', observedClose: 350, observedSession: '2027-02-05', source: 'alpha-engine', sourceRef: 'alpha-engine:grade:x' }
    await expect(reviseEntry({ entryId: id, expectedRevision: 1, session: SESSION, actor: 'model', body: { grade } }, opts)).rejects.toThrow(/independent grader/)
    const { entry } = await reviseEntry({ entryId: id, expectedRevision: 1, session: SESSION, actor: 'system', body: { grade } }, opts)
    await expect(reviseEntry({ entryId: id, expectedRevision: entry.currentRevision, session: SESSION, actor: 'system', body: { grade: { ...grade, result: 'fail' } } }, opts)).rejects.toThrow(/grade cannot change/)
  })
})

describe('continuity and debate', () => {
  const provider = structured => new MockLLMProvider({ handler: async () => ({ structured, model: 'mock', usage: {} }) })
  async function challengedThesis() {
    const { entry: thesis } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'julian', kind: 'thesis', session: '2026-12-01', title: 'NVDA momentum continues',
      symbol: 'NVDA', body: { statement: 'Momentum persists.', conviction: 0.7 } }, { prismaClient: db })
    await runResearchSession({ handle: 'marcus', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db, force: true,
      provider: provider({ challenges: [{ target: 'P1', title: 'Momentum was rejected', argument: 'H04 failed the Holm gate.', withdrawIf: 'a forward test passes', evidence: [{ ref: 'E1', relation: 'contradicts' }] }] }) })
    return thesis
  }

  it('shows the challenged agent the challenge, records its reply and the thesis revision, and shows the reply to the challenger', async () => {
    const { challengeThreads } = await import('../../src/services/researchLedger/index.js')
    const thesis = await challengedThesis()
    let seen
    const out = await runResearchSession({ handle: 'julian', session: '2026-12-07', engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: new MockLLMProvider({ handler: async ({ userPrompt }) => {
        seen = userPrompt
        return { model: 'mock', usage: {}, structured: {
          theses: [{ op: 'revise', thesis: 'T1', conviction: 0.3, statement: 'Momentum is untested, not confirmed.' }],
          responses: [{ challenge: 'C1', stance: 'accept', response: 'The H04 test failed its Holm gate, so I lowered conviction and moved the thesis under review.', thesisAction: 'revised' }]
        } }
      } }) })
    expect(seen).toMatch(/CHALLENGES TO YOUR THESES[\s\S]*C1 @marcus challenges your thesis "NVDA momentum continues" \(T1\): H04 failed the Holm gate/)
    expect(out.applied.find(a => a.type === 'challenge_answered')).toMatchObject({ challenger: '@marcus', stance: 'accept', thesisAction: 'revised' })
    const [thread] = await challengeThreads({ targetOwnerId: 'julian' }, { prismaClient: db })
    expect(thread).toMatchObject({ challenger: 'marcus', status: 'open', target: { id: thesis.id } })
    expect(thread.replies[0]).toMatchObject({ by: 'julian', stance: 'accept', thesisAction: 'revised' })

    let marcusSaw
    await runResearchSession({ handle: 'marcus', session: '2026-12-08', engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db, force: true,
      provider: new MockLLMProvider({ handler: async ({ userPrompt }) => { marcusSaw = userPrompt; return { model: 'mock', usage: {}, structured: {} } } }) })
    expect(marcusSaw).toMatch(/CHALLENGES YOU MADE[\s\S]*to @julian on "NVDA momentum continues" \[open\][\s\S]*@julian \[accept\]/)
    const { getResearchPulse, getResearchOutlook } = await import('../../src/services/researchLedger/index.js')
    const pulse = await getResearchPulse({ prismaClient: db })
    expect(pulse.debates[0]).toMatchObject({ challengerName: expect.any(String), replies: [expect.objectContaining({ stance: 'accept' })] })
    const julian = await getResearchOutlook({ ownerKind: 'platform_agent', ownerId: 'julian' }, { prismaClient: db })
    const marcus = await getResearchOutlook({ ownerKind: 'platform_agent', ownerId: 'marcus' }, { prismaClient: db })
    expect(julian.debates).toHaveLength(1)
    expect(marcus.debates[0].challenger).toBe('marcus')
  })

  it('records a claimed revision as "kept" when the thesis was not actually revised', async () => {
    await challengedThesis()
    const out = await runResearchSession({ handle: 'julian', session: '2026-12-07', engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: provider({ responses: [{ challenge: 'C1', stance: 'rebut', response: 'The forward test is still running; H04 tested a different lookback.', thesisAction: 'revised' }] }) })
    expect(out.applied.find(a => a.type === 'challenge_answered')).toMatchObject({ stance: 'rebut', thesisAction: 'kept' })
    expect(out.rejected.some(r => r.type === 'response_action')).toBe(true)
    expect(out.rejected.some(r => /left without a reply/.test(r.reason))).toBe(false)
  })

  it('puts a challenge owed a reply first, and records it when the session leaves it unanswered', async () => {
    await challengedThesis()
    let plan
    const out = await runResearchSession({ handle: 'julian', session: '2026-12-07', engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: new MockLLMProvider({ handler: async ({ systemPrompt, userPrompt }) => { if (/Plan this session/.test(systemPrompt)) plan = userPrompt; return { model: 'mock', usage: {}, structured: {} } } }) })
    expect(plan).toMatch(/L1 \[challenge\] Owed a reply: @marcus challenges your thesis "NVDA momentum continues"/)
    expect(out.rejected).toContainEqual(expect.objectContaining({ type: 'response', reason: 'challenge left without a reply; carried to the next session' }))
  })

  it('preserves a corrected finding and shows the correction to the agent next session', async () => {
    const { correctFinding, reviseEntry } = await import('../../src/services/researchLedger/index.js')
    const [objective] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'objective' } })
    const { entry: finding } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'finding', status: 'published', session: SESSION,
      title: 'Risk-off regime', parentId: objective.id, body: { claim: 'Volatility term structure is backwardated.', basis: 'VIX/VIX3M 0.96.', limitations: ['one day'], evidenceRefs: ['alpha-engine:x'] } }, { prismaClient: db })
    await correctFinding({ entryId: finding.id, note: 'A VIX/VIX3M ratio of 0.96 is below 1, which is contango, not backwardation.', correctedText: 'The term structure is in mild contango.', by: 'tradeloom', session: '2026-12-05' }, { prismaClient: db })
    const fresh = await db.researchLedgerEntry.findUnique({ where: { id: finding.id } })
    await expect(reviseEntry({ entryId: finding.id, expectedRevision: fresh.currentRevision, session: '2026-12-05', body: { claim: 'rewritten' } }, { prismaClient: db }))
      .rejects.toThrow(/original claim/)
    const rev = await db.researchLedgerRevision.findFirst({ where: { entryId: finding.id, revision: fresh.currentRevision } })
    expect(rev.body.claim).toBe('Volatility term structure is backwardated.')
    expect(rev.body.corrections[0]).toMatchObject({ by: 'tradeloom', correctedText: 'The term structure is in mild contango.' })
    let seen
    await runResearchSession({ handle: 'victor', session: '2026-12-07', engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db, force: true,
      provider: new MockLLMProvider({ handler: async ({ userPrompt }) => { seen = userPrompt; return { model: 'mock', usage: {}, structured: {} } } }) })
    expect(seen).toMatch(/YOUR PREVIOUS FINDINGS[\s\S]*Risk-off regime: Volatility term structure is backwardated\. \| CORRECTED: A VIX\/VIX3M ratio of 0\.96/)
  })
})

describe('horizon outlooks', () => {
  it('writes only due horizons, turns checked expectations into graded watch items and requires revisiting the previous outlook', async () => {
    const { dueHorizons } = await import('../../src/services/researchWorkflows/horizons.js')
    let prompt
    const out = await runResearchSession({ handle: 'victor', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: new MockLLMProvider({ handler: async ({ userPrompt }) => {
        prompt = userPrompt
        return { model: 'mock', usage: {}, structured: { outlooks: [
          { horizon: 'monthly', stance: 'Risk-off regime persists into January.', drivers: ['VIX near 17'],
            expectations: [{ statement: 'SPY closes the month inside $640-$700', check: { symbol: 'SPY', lower: 640, upper: 700 } }, 'Rates fall somewhat'],
            wouldChangeMind: ['VIX below 13'] },
          { horizon: 'weekly', stance: 'not one of my horizons' }] } }
      } }) })
    expect(prompt).toMatch(/YOUR OUTLOOKS BY HORIZON\nMonth ahead \[DUE: write it this session\] \(focus: The macro regime/)
    expect(prompt).toMatch(/"horizon": "monthly\|quarterly\|annual"/)
    expect(out.applied.find(a => a.type === 'outlook_published')).toMatchObject({ horizon: 'monthly', expectations: 1, checks: 1 })
    expect(out.rejected.map(r => r.type)).toEqual(expect.arrayContaining(['outlook', 'outlook_expectation']))
    const [w] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'watch_item' } })
    expect(w).toMatchObject({ eventDate: '2027-01-03', title: 'Month ahead outlook: SPY' })
    const rev = await db.researchLedgerRevision.findFirst({ where: { entryId: w.id, revision: 1 } })
    expect(rev.body.check).toMatchObject({ symbol: 'SPY', anchorSession: SESSION, horizonSessions: 21, lower: 640, upper: 700 })

    const outlooks = []
    for (const e of await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'outlook' } })) {
      outlooks.push({ ...e, body: (await db.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: 1 } })).body })
    }
    expect(dueHorizons('victor', outlooks, '2026-12-10')).toEqual(['quarterly', 'annual'])
    expect(dueHorizons('victor', outlooks, '2026-12-18')).toEqual(['monthly', 'quarterly', 'annual'])

    const again = await runResearchSession({ handle: 'victor', session: '2026-12-18', engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: provider({ outlooks: [{ horizon: 'monthly', stance: 'Same view.' }] }) })
    expect(again.rejected.find(r => r.type === 'outlook').reason).toMatch(/what changed since the previous outlook/)
  })
  function provider(structured) { return new MockLLMProvider({ handler: async () => ({ structured, model: 'mock', usage: {} }) }) }
})

describe('autonomous investigation', () => {
  it('plans from leads before seeing evidence, retrieves what the plan asked for, and records the conclusion', async () => {
    const { runView } = await import('../../src/services/researchLedger/index.js')
    const { entry: q } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'question', status: 'open', session: '2026-12-01',
      parentId: (await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'objective' } }))[0].id,
      title: 'Is TLT confirming risk-off?', body: { question: 'Does the bond trend confirm the risk-off regime?' } }, { prismaClient: db })
    const engine = fakeEngine()
    const prompts = []
    const out = await runResearchSession({ handle: 'victor', session: SESSION, engine, governor: fakeGovernor(), prismaClient: db,
      provider: new MockLLMProvider({ handler: async ({ systemPrompt, userPrompt }) => {
        prompts.push({ systemPrompt, userPrompt })
        if (/Plan this session/.test(systemPrompt)) {
          const lead = userPrompt.match(/(L\d+) \[question\] Open question "Is TLT/)[1]
          return { model: 'mock', usage: {}, structured: { lead, question: 'Does the bond trend confirm the risk-off regime?', hypothesis: 'TLT is rising while SPY falls',
            wouldSettle: 'TLT regime risk_on alongside SPY risk_off', retrieve: { regime: ['TLT', 'NOPE'], context: ['TLT'], knowledge: ['price_range', 'astrology'] } } }
        }
        return { model: 'mock', usage: {}, structured: { investigation: { conclusion: 'refuted', summary: 'TLT is not rising; the bond trend does not confirm risk-off.', nextStep: 'Check credit spreads when available.' } } }
      } }) })
    expect(prompts[0].userPrompt).not.toMatch(/EVIDENCE\n/)
    expect(engine.getMarketResearchContext).toHaveBeenCalledWith('TLT', SESSION)
    expect(prompts[1].userPrompt).toMatch(/THIS SESSION'S INVESTIGATION[\s\S]*Question \(Q\d\): Does the bond trend confirm[\s\S]*Your hypothesis: TLT is rising/)
    const inv = out.applied[0]
    expect(inv).toMatchObject({ type: 'investigation', lead: 'question', conclusion: 'refuted', questionId: q.id, retrieved: ['TLT ranges', 'TLT regime', 'registry: price range'] })
    expect((await db.researchLedgerEntry.findUnique({ where: { id: q.id } })).status).toBe('investigating')
    const run = await db.researchRun.findFirst({ where: { ownerId: 'victor', session: SESSION } })
    expect(runView(run).investigation).toMatchObject({ conclusion: 'refuted', nextStep: 'Check credit spreads when available.' })
    expect(runView(run).changes.some(c => c.type === 'investigation')).toBe(false)

    // Next session the unfinished investigation is the first lead.
    let nextPlan
    let sessionPrompt
    const next = await runResearchSession({ handle: 'victor', session: '2026-12-07', engine, governor: fakeGovernor(), prismaClient: db, force: true,
      provider: new MockLLMProvider({ handler: async ({ systemPrompt, userPrompt }) => {
        if (!/Plan this session/.test(systemPrompt)) {
          sessionPrompt = userPrompt
          const ref = userPrompt.match(/Question \((Q\d+)\): Do credit spreads/)[1]
          return { model: 'mock', usage: {}, structured: { findings: [{ title: 'Credit spreads do not confirm risk-off', claim: 'Credit spreads are not widening, so the bond market does not confirm risk-off.',
            basis: 'The regime evidence shows SPY below trend while credit conditions are unchanged.', answers: ref, limitations: ['One session of evidence.'], evidence: [{ ref: 'E1', relation: 'supports' }] }] } }
        }
        nextPlan = userPrompt
        return { model: 'mock', usage: {}, structured: { lead: 'L1', question: 'Do credit spreads confirm the risk-off regime?', hypothesis: 'Spreads are widening', wouldSettle: 'Spreads widening alongside SPY risk-off', retrieve: { regime: ['SPY'] } } }
      } }) })
    // What the earlier investigation concluded stays in the agent's memory, for the plan and the session.
    expect(nextPlan).toMatch(/YOUR EARLIER INVESTIGATIONS[^\n]*\n\S+ Does the bond trend confirm the risk-off regime\? -> refuted: TLT is not rising/)
    expect(sessionPrompt).toMatch(/WHAT YOUR EARLIER INVESTIGATIONS FOUND[^\n]*\n\S+ Does the bond trend confirm/)
    expect(nextPlan).toMatch(/L1 \[continue\] Continue last investigation \("Does the bond trend confirm the risk-off regime\?"\): Check credit spreads/)
    // The follow-up question records the investigation it continues, and its publication says so.
    expect(next.applied[0]).toMatchObject({ type: 'investigation', lead: 'continue', followsQuestionId: q.id })
    const followUp = await db.researchLedgerEntry.findUnique({ where: { id: next.applied[0].questionId } })
    expect((await db.researchLedgerLink.findMany({ where: { fromEntryId: followUp.id, relation: 'refines' } }))[0]).toMatchObject({ toEntryId: q.id })
    const published = next.applied.find(a => a.type === 'finding_published')
    expect(published).toBeTruthy()
    const { getPublication } = await import('../../src/services/researchLedger/index.js')
    expect((await getPublication(published.entryId, { prismaClient: db })).context.followsUp).toMatchObject({ title: 'Is TLT confirming risk-off?', session: '2026-12-01', findings: [] })
  })
})

describe('check bounds', () => {
  it('fills missing bounds from the cited Alpha Engine range for that symbol and horizon, never by guessing', async () => {
    const out = await runResearchSession({ handle: 'victor', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: new MockLLMProvider({ handler: async ({ systemPrompt }) => /Plan this session/.test(systemPrompt) ? { model: 'mock', usage: {}, structured: {} } : ({ model: 'mock', usage: {}, structured: { outlooks: [
        { horizon: 'monthly', stance: 'Range-bound month.', expectations: [{ statement: 'SPY closes the month inside its 21-session 80% range', check: { symbol: 'SPY', lower: '<bound>', upper: '<bound>' } }] },
        { horizon: 'quarterly', stance: 'Range-bound quarter.', expectations: [{ statement: 'SPY ends the quarter within 10% of today', check: { symbol: 'SPY' } }] },
        { horizon: 'annual', stance: 'Range-bound year.', expectations: [{ statement: 'SPY closes the next 21 sessions inside its 80% range', check: {} }] }] } }) }) })
    expect(out.applied.find(a => a.horizon === 'monthly')).toMatchObject({ checks: 1 })
    expect(out.applied.find(a => a.horizon === 'quarterly')).toMatchObject({ checks: 0 })
    const [w] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'watch_item' } })
    const rev = await db.researchLedgerRevision.findFirst({ where: { entryId: w.id, revision: 1 } })
    expect(rev.body.check).toMatchObject({ symbol: 'SPY', horizonSessions: 21, lower: CONTEXT.priceRange.horizons['21'].lower80, upper: CONTEXT.priceRange.horizons['21'].upper80 })
  })
})

describe('collaboration', () => {
  it('lets an agent build on a peer finding and ask a peer a question, which the peer sees and answers', async () => {
    const { researchRelationships, peerRequests } = await import('../../src/services/researchLedger/index.js')
    const obj = async h => (await db.researchLedgerEntry.findMany({ where: { ownerId: h, kind: 'objective' } }))[0]
    const { entry: vf } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'finding', status: 'published', session: '2026-12-03',
      title: 'Risk-off regime', parentId: (await obj('victor')).id, body: { claim: 'SPY is in a risk-off regime.', basis: 'Regime evidence.', limitations: ['one day'], evidenceRefs: ['x'] } }, { prismaClient: db })
    const mock = structured => new MockLLMProvider({ handler: async ({ systemPrompt, userPrompt }) => {
      if (/Plan this session/.test(systemPrompt)) return { model: 'mock', usage: {}, structured: {} }
      return { model: 'mock', usage: {}, structured: typeof structured === 'function' ? structured(userPrompt) : structured }
    } })
    let mayaPrompt
    const out = await runResearchSession({ handle: 'maya', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db, force: true,
      provider: mock(p => { mayaPrompt = p; return {
        theses: [{ op: 'open', objective: 'O1', title: 'Earnings reactions stay inside ranges in risk-off', statement: 'Post-earnings moves stay inside 80% ranges.', builds: ['PF1'] }],
        requests: [{ to: '@victor', about: 'O1', question: 'Does the risk-off regime usually widen post-earnings moves?', why: 'It sets my expectation bounds.' }]
      } }) })
    expect(mayaPrompt).toMatch(/OTHER AGENTS' RECENT FINDINGS[\s\S]*PF1 @victor 2026-12-03 Risk-off regime/)
    expect(out.applied.find(a => a.type === 'thesis_opened')).toMatchObject({ builds: 1 })
    expect(out.applied.find(a => a.type === 'request_sent')).toMatchObject({ to: '@victor' })
    const [req] = await peerRequests({ targetOwnerId: 'victor' }, { prismaClient: db })
    expect(req).toMatchObject({ from: 'maya', to: 'victor', status: 'open' })

    let victorPrompt
    await runResearchSession({ handle: 'victor', session: '2026-12-07', engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: mock(p => { victorPrompt = p; const ref = p.match(/RESEARCH REQUESTS FROM OTHER AGENTS[^\n]*\n(Q\d+) from @maya/)[1]
        return { questions: [{ op: 'answer', question: ref, answer: 'Regime evidence alone does not show wider moves.', evidence: [{ ref: 'E1', relation: 'informs' }] }] } }) })
    expect(victorPrompt).toMatch(/from @maya \(about "[^"]+"\): Does the risk-off regime usually widen/)
    expect((await peerRequests({ requesterOwnerId: 'maya' }, { prismaClient: db }))[0]).toMatchObject({ status: 'answered', answer: expect.stringMatching(/does not show/) })
    const rel = await researchRelationships('maya', { prismaClient: db })
    expect(rel[0]).toMatchObject({ handle: 'victor', citedThem: 1, requestsTo: 1 })
    expect((await researchRelationships('victor', { prismaClient: db }))[0]).toMatchObject({ handle: 'maya', citedBy: 1, requestsFrom: 1 })
    expect(vf.id).toBeTruthy()
  })
})

describe('answered questions', () => {
  it('lists earlier answers in the next session without failing', async () => {
    const [objective] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'objective' } })
    const { reviseEntry } = await import('../../src/services/researchLedger/index.js')
    const { entry } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'question', status: 'open', session: '2026-12-01', parentId: objective.id,
      title: 'Is VIX elevated?', body: { question: 'Is VIX elevated versus its year?' } }, { prismaClient: db })
    await reviseEntry({ entryId: entry.id, expectedRevision: 1, session: '2026-12-02', status: 'answered', body: { answer: 'Yes, near 21.' } }, { prismaClient: db })
    let seen
    const out = await runResearchSession({ handle: 'victor', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: new MockLLMProvider({ handler: async ({ userPrompt }) => { seen = userPrompt; return { model: 'mock', usage: {}, structured: {} } } }) })
    expect(out.status).toBe('completed')
    expect(seen).toMatch(/QUESTIONS YOU ANSWERED EARLIER[^\n]*\n2026-12-02 Is VIX elevated\?: Yes, near 21\./)
  })
})

describe('commissioned research', () => {
  function labEngine() {
    const store = new Map()
    return Object.assign(fakeEngine(), {
      submitExperimentRequest: vi.fn(async payload => {
        const request = { ...payload, request_id: 'req_abc12345', preregistration_hash: 'sha256:pre', status: 'queued', result: null }
        store.set(request.request_id, request)
        return { request }
      }),
      getExperimentRequest: vi.fn(async id => store.get(id)),
      publish(id, result) { Object.assign(store.get(id), { status: 'published', result }) }
    })
  }
  const mock = fn => new MockLLMProvider({ handler: async ({ systemPrompt, userPrompt }) =>
    /Plan this session/.test(systemPrompt) ? { model: 'mock', usage: {}, structured: {} } : { model: 'mock', usage: {}, structured: fn(userPrompt, systemPrompt) } })

  it('validates and commissions an experiment, syncs the signed result, and has the agent interpret it', async () => {
    const { reviseEntry } = await import('../../src/services/researchLedger/index.js')
    const engine = labEngine()
    const [objective] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'julian', kind: 'objective' } })
    await createEntry({ ownerKind: 'platform_agent', ownerId: 'julian', kind: 'question', status: 'open', session: '2026-12-01', parentId: objective.id,
      title: 'Does short-term reversal survive in volatile names?', body: { question: 'Does 5-day reversal rank returns among high-volatility stocks?' } }, { prismaClient: db })
    let prompt
    const out = await runResearchSession({ handle: 'julian', session: SESSION, engine, governor: fakeGovernor(), prismaClient: db, force: true,
      provider: mock((p, sys) => { prompt = sys; return { experiments: [
        { question: 'Q1', hypothesis: 'Negative 5-day return predicts higher 5-day rank among high-vol stocks', target: 'rank_5s', inputs: ['-1 * r5 * zscore(vol21, 60)', 'os.system'] }] } }) })
    expect(prompt).toMatch(/LAB VOCABULARY\nTargets: range_5s/)
    expect(out.rejected.find(r => r.type === 'experiment').reason).toMatch(/unknown name "os"/)
    expect(engine.submitExperimentRequest).not.toHaveBeenCalled()

    const ok = await runResearchSession({ handle: 'julian', session: '2026-12-07', engine, governor: fakeGovernor(), prismaClient: db,
      provider: mock(() => ({ experiments: [{ question: 'Q1', hypothesis: 'Negative 5-day return predicts higher 5-day rank among high-vol stocks', target: 'rank_5s', inputs: ['-1 * r5 * zscore(vol21, 60)'], family: 'reversal_vol' }] })) })
    expect(engine.submitExperimentRequest).toHaveBeenCalledWith(expect.objectContaining({ contract: 'alpha-engine-experiment-request/v1', stage: 'screen',
      requested_by_agent: 'julian', dataset: 'pit_v4', lane: 'stock', target: 'rank_5s', baseline: 'zero', horizon: 5, family: 'reversal_vol' }))
    expect(ok.applied.find(a => a.type === 'experiment_commissioned')).toMatchObject({ requestId: 'req_abc12345' })
    const [x] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'julian', kind: 'experiment' } })
    await expect(reviseEntry({ entryId: x.id, expectedRevision: 1, session: '2026-12-07', actor: 'model', body: { verdict: 'supported' } }, { prismaClient: db }))
      .rejects.toThrow(/laboratory sync/)

    engine.publish('req_abc12345', { verdict: 'not_supported', result_id: 'res_1', folds: 5, metrics: { rank_ic: 0.002 }, vs_baseline: { delta_ic: 0.002 }, limitations: ['Screen stage only'] })
    let next
    const after = await runResearchSession({ handle: 'julian', session: '2026-12-08', engine, governor: fakeGovernor(), prismaClient: db,
      provider: mock(p => { next = p; return { interpretations: [{ experiment: 'X1', interpretation: 'Reversal does not rank returns even among volatile names; I am dropping this line.' }] } }) })
    expect(after.applied.find(a => a.type === 'experiment_updated')).toMatchObject({ status: 'published', verdict: 'not_supported' })
    expect(next).toMatch(/X1 \[published\] Negative 5-day return[\s\S]*Verdict: not_supported \(screen stage, 5 folds, holdout not used\)\. Metrics: rank_ic 0\.002[\s\S]*NOT YET INTERPRETED/)
    expect(after.applied.find(a => a.type === 'experiment_interpreted')).toMatchObject({ verdict: 'not_supported' })
    const ev = await db.researchLedgerEvidence.findMany({ where: { ownerId: 'julian', sourceRef: 'alpha-engine:lab-result:res_1' } })
    expect(ev[0]).toMatchObject({ evidenceClass: 'rejected', sourceKind: 'engine' })
  })
  it('commissions an experiment designed in the plan against the investigation question', async () => {
    const engine = labEngine()
    let planPrompt
    const out = await runResearchSession({ handle: 'julian', session: SESSION, engine, governor: fakeGovernor(), prismaClient: db,
      provider: new MockLLMProvider({ handler: async ({ systemPrompt }) => {
        if (/Plan this session/.test(systemPrompt)) {
          planPrompt = systemPrompt
          return { model: 'mock', usage: {}, structured: { question: 'Does vol21 predict big 5-session moves beyond the base rate?', hypothesis: 'It does',
            experiment: { hypothesis: 'vol21 predicts bigmove_5s beyond the base rate', target: 'bigmove_5s', inputs: ['vol21'] } } }
        }
        return { model: 'mock', usage: {}, structured: {} }
      } }) })
    expect(planPrompt).toMatch(/LAB VOCABULARY/)
    expect(out.applied.find(a => a.type === 'experiment_commissioned')).toBeTruthy()
    const inv = out.applied.find(a => a.type === 'investigation')
    const [x] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'julian', kind: 'experiment' } })
    expect(x.parentId).toBe(inv.questionId)
  })
})

describe('self-evaluation', () => {
  it('is due two weeks after research starts, sees a ledger-computed scorecard, must cite it and name problems, and feeds the next session', async () => {
    const [objective] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'objective' } })
    const { entry: t } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'thesis', session: '2026-11-16', parentId: objective.id,
      title: 'Rates fall', status: 'investigating', body: { statement: 'Rates fall.', assumptions: ['Inflation keeps cooling'] } }, { prismaClient: db })
    const { reviseEntry } = await import('../../src/services/researchLedger/index.js')
    await reviseEntry({ entryId: t.id, expectedRevision: 1, session: '2026-11-25', status: 'invalidated', body: { resolution: 'Rates rose.' } }, { prismaClient: db })
    await db.researchRun.create({ data: { ownerKind: 'platform_agent', ownerId: 'victor', session: '2026-11-20', workflow: 'macro_regime', status: 'completed',
      rejected: [{ type: 'outlook_expectation', reason: 'x' }, { type: 'outlook_expectation', reason: 'x' }] } })
    const mock = structured => new MockLLMProvider({ handler: async ({ systemPrompt, userPrompt }) =>
      /Plan this session/.test(systemPrompt) ? { model: 'mock', usage: {}, structured: {} } : { model: 'mock', usage: {}, structured: structured(userPrompt) } })
    let prompt
    const vague = await runResearchSession({ handle: 'victor', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: mock(p => { prompt = p; return { selfEvaluation: { summary: 'Solid month overall with 1 thesis closed.', wentWell: ['Good calls'] } } }) })
    expect(prompt).toMatch(/SELF-EVALUATION DUE THIS SESSION\nYour methodology asks: Quarterly: were regime calls right/)
    expect(prompt).toMatch(/Proposals refused by validation: 2x expectations written without a number or threshold/)
    expect(prompt).toMatch(/Assumptions behind invalidated theses: "Inflation keeps cooling" \(Rates fall\)/)
    expect(vague.rejected.find(r => r.type === 'self_evaluation').reason).toMatch(/name them/)

    const honest = await runResearchSession({ handle: 'victor', session: '2026-12-07', engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db,
      provider: mock(() => ({ selfEvaluation: { summary: '1 thesis invalidated and 2 expectations refused for lacking numbers.', recurringMistakes: ['Writing expectations without thresholds'],
        unsupportedAssumptions: ['Inflation keeps cooling'], knowledgeGaps: ['How rates react to CPI surprises'], investigateNext: ['Does TLT lead SPY around CPI releases?'], changes: ['Every expectation gets a number'] } })) })
    expect(honest.applied.find(a => a.type === 'self_evaluation')).toMatchObject({ mistakes: 1, gaps: 1 })
    const [ev] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'evaluation' } })
    const body = (await db.researchLedgerRevision.findFirst({ where: { entryId: ev.id, revision: 1 } })).body
    expect(body.scorecard.theses.invalidated).toBe(1)

    let planPrompt, mainPrompt
    await runResearchSession({ handle: 'victor', session: '2026-12-08', engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db, force: true,
      provider: new MockLLMProvider({ handler: async ({ systemPrompt, userPrompt }) => {
        if (/Plan this session/.test(systemPrompt)) planPrompt = userPrompt; else mainPrompt = userPrompt
        return { model: 'mock', usage: {}, structured: {} }
      } }) })
    expect(planPrompt).toMatch(/\[self_evaluation\] From your last self-evaluation: Does TLT lead SPY around CPI releases\?/)
    expect(mainPrompt).toMatch(/Method change you committed to: Every expectation gets a number/)
    expect(mainPrompt).not.toMatch(/SELF-EVALUATION DUE/)
  })
})

describe('research voices', () => {
  it('gives each agent its own voice and refuses findings that skip the methodology evidence on offer', async () => {
    const { RESEARCH_VOICES } = await import('../../src/services/researchLedger/index.js')
    expect(Object.keys(RESEARCH_VOICES).sort()).toEqual(Object.keys(PERSONALITY_METHODOLOGIES).sort())
    expect(new Set(Object.values(RESEARCH_VOICES).map(v => v.style)).size).toBe(8)
    let sys
    const out = await runResearchSession({ handle: 'eleanor', session: SESSION, engine: fakeEngine(), governor: fakeGovernor(), prismaClient: db, force: true,
      filingsClient: { async listFilings() { return [] } },
      provider: new MockLLMProvider({ handler: async ({ systemPrompt, userPrompt }) => {
        if (/Plan this session/.test(systemPrompt)) return { model: 'mock', usage: {}, structured: {} }
        sys = systemPrompt
        const range = userPrompt.match(/(E\d+) \[range_and_base_rates\]/)?.[1]
        return { model: 'mock', usage: {}, structured: { findings: [{ objective: 'O1', title: 'AAPL range', claim: 'AAPL moves within its range.', basis: 'Range.', limitations: ['x'], evidence: [{ ref: range, relation: 'supports' }] }] } }
      } }) })
    expect(sys).toMatch(/How you write: Owner-like and plain\. Cites the filing by form and date/)
    expect(out.rejected.find(r => r.type === 'finding_off_method').reason).toMatch(/cite your methodology's evidence \(filing or fundamentals or earnings_date_estimate or engine_finding\)/)
    expect(out.applied.some(a => a.type === 'finding_published')).toBe(false)
  })
})

describe('public intelligence pulse', () => {
  it('reports investigations, answered questions and what went wrong', async () => {
    const { getResearchPulse, correctFinding, reviseEntry } = await import('../../src/services/researchLedger/index.js')
    const [objective] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'objective' } })
    const { entry: f } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'finding', status: 'published', session: SESSION, parentId: objective.id,
      title: 'Risk-off', body: { claim: 'Backwardated.', basis: 'x', limitations: ['x'], evidenceRefs: ['x'] } }, { prismaClient: db })
    await correctFinding({ entryId: f.id, note: '0.96 is contango.', by: 'tradeloom', session: '2026-12-05' }, { prismaClient: db })
    const { entry: t } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'thesis', status: 'investigating', session: '2026-12-01', parentId: objective.id, title: 'Rates fall', body: { statement: 'x' } }, { prismaClient: db })
    await reviseEntry({ entryId: t.id, expectedRevision: 1, session: '2026-12-06', status: 'invalidated', body: { resolution: 'Rates rose.' } }, { prismaClient: db })
    const { entry: q } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'question', status: 'open', session: '2026-12-01', parentId: objective.id,
      title: 'Ranges?', body: { question: 'Do ranges widen?', whyItMatters: 'Requested by @maya: bounds' } }, { prismaClient: db })
    await reviseEntry({ entryId: q.id, expectedRevision: 1, session: '2026-12-07', status: 'answered', body: { answer: 'No.' } }, { prismaClient: db })
    await db.researchRun.create({ data: { ownerKind: 'platform_agent', ownerId: 'victor', session: '2026-12-07', workflow: 'macro_regime', status: 'completed',
      applied: [{ type: 'investigation', question: 'Does TLT confirm?', lead: 'question', hypothesis: 'TLT rising', conclusion: 'refuted', summary: 'It is not.' }] } })
    const pulse = await getResearchPulse({ prismaClient: db })
    expect(pulse.investigations[0]).toMatchObject({ handle: 'victor', conclusion: 'refuted' })
    expect(pulse.answered[0]).toMatchObject({ question: 'Do ranges widen?', answer: 'No.', requestedBy: 'maya' })
    expect(pulse.wrong.map(w => w.kind)).toEqual(expect.arrayContaining(['correction', 'invalidated', 'refuted']))
    expect(pulse.perspectives).toHaveLength(8)
    expect(pulse.perspectives.find(x => x.handle === 'victor')).toMatchObject({ name: 'Victor', methodology: 'Macro regime rotation', stance: 'Backwardated.' })
    expect(pulse.publications.map(x => x.title)).toEqual(['Risk-off'])
  })
})

describe('research history', () => {
  it('tells how understanding changed, week by week, and keeps what did not hold up', async () => {
    const { researchHistory, reviseEntry, correctFinding } = await import('../../src/services/researchLedger/index.js')
    const [objective] = await db.researchLedgerEntry.findMany({ where: { ownerId: 'victor', kind: 'objective' } })
    const o = { prismaClient: db }
    const { entry: t } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'thesis', status: 'investigating', session: '2026-11-23', parentId: objective.id,
      title: 'Rates fall', body: { statement: 'Rates fall by spring.', conviction: 0.6 } }, o)
    await reviseEntry({ entryId: t.id, expectedRevision: 1, session: '2026-11-30', body: { statement: 'Rates fall only if CPI cools.', conviction: 0.4 }, reason: 'CPI surprise' }, o)
    await reviseEntry({ entryId: t.id, expectedRevision: 2, session: '2026-12-07', status: 'invalidated', body: { resolution: 'CPI re-accelerated; yields rose.' } }, o)
    const { entry: f } = await createEntry({ ownerKind: 'platform_agent', ownerId: 'victor', kind: 'finding', status: 'published', session: SESSION, parentId: objective.id,
      title: 'Risk-off', body: { claim: 'Backwardated.', basis: 'x', limitations: ['x'], evidenceRefs: ['x'] } }, o)
    await correctFinding({ entryId: f.id, note: '0.96 is contango.', by: 'tradeloom', session: '2026-12-05' }, o)
    const h = await researchHistory({ ownerId: 'victor' }, o)
    expect(h.weeks.map(w => w.week)).toEqual(['2026-12-07', '2026-11-30', '2026-11-23'])
    const restated = h.weeks.flatMap(w => w.events).find(e => e.type === 'thesis_restated')
    expect(restated).toMatchObject({ statementBefore: 'Rates fall by spring.', text: 'Rates fall only if CPI cools.', convictionBefore: 0.6, conviction: 0.4 })
    expect(h.didNotHold.map(e => e.type).sort()).toEqual(['correction', 'thesis_invalidated'])
    expect(h.didNotHold.find(e => e.type === 'thesis_invalidated')).toMatchObject({ text: 'CPI re-accelerated; yields rose.', statementBefore: 'Rates fall only if CPI cools.' })
  })
})

describe('research partners in the shared research domain', () => {
  it('runs the longitudinal workflow for a partner: private, mandate-driven, owner-billed, no debate or lab', async () => {
    const { createPartnerLedgerResearch } = await import('../../src/services/researchPartner/ledgerResearch.js')
    await db.researchPartner.create({ data: { id: 'rp1', userId: 'u1', name: 'Rate Watch', status: 'active', currentMandateVersion: 2 } })
    const mandate = v => ({ objective: v, interests: ['rates'], watchlist: ['AAPL', 'TLT'], hypotheses: ['Falling yields lift long-duration tech'],
      preferences: { horizon: 'medium', researchDepth: 'standard' }, exclusions: ['TSLA'] })
    await db.researchMandateVersion.create({ data: { partnerId: 'rp1', version: 1, content: mandate('Old objective about rates.'), createdBy: 'u1' } })
    await db.researchMandateVersion.create({ data: { partnerId: 'rp1', version: 2, content: mandate('Understand how rates affect AAPL.'), createdBy: 'u1' } })
    const { ensureMandateObjective } = await import('../../src/services/researchPartner/ledgerResearch.js')
    await ensureMandateObjective({ partner: { id: 'rp1', userId: 'u1' }, mandate: mandate('Old objective about rates.'), version: 1, session: '2026-11-20', prismaClient: db })
    const reserve = vi.fn(async a => ({ id: `c-${a.jobKey}`, ...a, period: '2026-12', reservedCents: 10 }))
    const governor = { enabled: () => true, reserve, settle: vi.fn(async () => ({ settled: true, actualCents: 1 })) }
    const prompts = []
    const provider = new MockLLMProvider({ handler: async ({ systemPrompt, userPrompt }) => {
      prompts.push({ systemPrompt, userPrompt })
      if (/Plan this session/.test(systemPrompt)) return { model: 'mock', usage: {}, structured: { question: 'Do AAPL ranges widen when TLT trends down?', hypothesis: 'They widen.', lead: 'new_question' } }
      const range = userPrompt.match(/(E\d+) \[range_and_base_rates\]/)?.[1]
      return { model: 'mock', usage: {}, structured: {
        findings: [{ objective: 'O1', title: 'AAPL range is normal', claim: 'AAPL trades inside its usual range.', basis: 'Range.', limitations: ['No direction.'], evidence: [{ ref: range, relation: 'supports' }] }],
        challenges: [{ target: 'P1', title: 'x', argument: 'x', evidence: [{ ref: range, relation: 'contradicts' }] }],
        requests: [{ to: 'victor', about: 'O1', question: 'What regime are we in for rates?' }],
        experiments: [{ question: 'O1', hypothesis: 'vol21 predicts range', target: 'range_5s', inputs: ['vol21'] }]
      } }
    } })
    const svc = createPartnerLedgerResearch({ db, governor, provider, engine: { ...fakeEngine(), getResearchConsole: async () => ({ lifecycle: { market_session: SESSION } }) }, env: { RESEARCH_MODEL: 'gpt-4o-mini' } })
    const run = await svc.run('u1', 'rp1')
    expect(run.status).toBe('completed')
    // Billed to the owner's Research Partner budget, one plan call and one session call.
    expect(reserve.mock.calls.map(c => c[0])).toEqual([
      expect.objectContaining({ userId: 'u1', partnerId: 'rp1', jobKey: `ledger:research-plan:${SESSION}` }),
      expect.objectContaining({ userId: 'u1', partnerId: 'rp1', jobKey: `ledger:research:${SESSION}` })])
    const main = prompts[1]
    expect(main.systemPrompt).toMatch(/You are Rate Watch, a private TradeLoom Research Partner/)
    expect(main.systemPrompt).toMatch(/owner's hypotheses to test \(input, not conclusions\): Falling yields lift long-duration tech/)
    expect(main.systemPrompt).not.toMatch(/LAB VOCABULARY|Collaboration: you work alongside/)
    expect(main.userPrompt).toMatch(/Month ahead \[DUE[\s\S]*Quarter ahead \[DUE/)
    expect(main.userPrompt).not.toMatch(/TSLA/)
    // Its own ledger: a finding (never published), no writes into platform agents' ledgers.
    const mine = await db.researchLedgerEntry.findMany({ where: { ownerKind: 'research_partner', ownerId: 'rp1' } })
    expect(mine.filter(e => e.kind === 'objective').map(e => [e.title, e.status])).toEqual(expect.arrayContaining([
      ['Old objective about rates.', 'paused'], ['Understand how rates affect AAPL.', 'active']]))
    expect(mine.some(e => e.kind === 'finding' && e.status === 'published')).toBe(true)
    expect(mine.some(e => e.kind === 'experiment')).toBe(false)
    expect(await db.publicResearchPublication.count()).toBe(0)
    expect(await db.researchLedgerEntry.count({ where: { ownerKind: 'platform_agent', kind: 'question' } })).toBe(0)
    // Once per market session.
    expect((await svc.run('u1', 'rp1')).status).toBe('completed')
    expect(reserve).toHaveBeenCalledTimes(2)
    const view = await svc.view('u1', 'rp1')
    expect(view.sessions[0]).toMatchObject({ status: 'completed', investigation: { question: 'Do AAPL ranges widen when TLT trends down?' } })
    expect(view.history.weeks.flatMap(w => w.events).some(e => e.type === 'finding')).toBe(true)
    expect(view.horizonOutlooks.map(h => h.horizon)).toEqual([])
    await expect(svc.view('someone-else', 'rp1')).rejects.toThrow()
  })
})
