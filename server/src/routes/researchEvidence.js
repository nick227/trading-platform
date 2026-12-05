import { evidenceGateway } from '../services/researchEvidence/gateway.js'
import { getResearchCounts } from '../services/researchLedger/outlook.js'
import { PERSONALITY_METHODOLOGIES } from '../services/researchLedger/methodologies.js'

/**
 * Public, read-only research evidence from Alpha Engine via the evidence gateway.
 *   GET /engine          engine-wide evidence: directional status, registered hypotheses
 *                        (supported and rejected), experiment metadata, range reliability, gaps
 *   GET /symbol/:ticker  one symbol: calibrated ranges, base rates, regime, market state
 *   GET /pulse           compact homepage summary, plus open research across the personalities
 * Aggregate research statistics only: no user, portfolio or Research Partner data.
 */
const TICKER = /^[A-Z][A-Z0-9.-]{0,9}$/

const byClass = items => items.reduce((acc, i) => ({ ...acc, [i.evidenceClass]: (acc[i.evidenceClass] ?? 0) + 1 }), {})

export function enginePayload(e) {
  const of = kind => e.items.filter(i => i.kind === kind)
  return {
    asOfSession: e.asOfSession,
    contract: e.contract,
    directional: of('directional_status')[0] ?? null,
    validated: of('validated_finding'),
    experiment: of('experiment')[0] ?? null,
    hypotheses: of('registered_hypothesis'),
    rangeReliability: of('range_reliability'),
    gaps: e.gaps,
    counts: byClass(e.items)
  }
}

export default async function researchEvidenceRoutes(app, opts = {}) {
  const gateway = opts.gateway ?? evidenceGateway
  const counts = opts.getResearchCounts ?? getResearchCounts
  const unavailable = reply => reply.code(503).send({ error: 'research_evidence_unavailable' })

  app.get('/engine', async (_request, reply) => {
    try {
      const e = await gateway.engineLevel()
      if (!e) return unavailable(reply)
      reply.header('Cache-Control', 'public, max-age=300')
      return { data: enginePayload(e) }
    } catch { return unavailable(reply) }
  })

  app.get('/symbol/:ticker', async (request, reply) => {
    const ticker = String(request.params.ticker ?? '').trim().toUpperCase()
    if (!TICKER.test(ticker)) return reply.code(400).send({ error: 'invalid_ticker' })
    try {
      const e = await gateway.forSymbol(ticker)
      if (!e) return reply.code(404).send({ error: 'no_engine_evidence', ticker })
      reply.header('Cache-Control', 'public, max-age=300')
      return { data: { ...e, counts: byClass(e.items) } }
    } catch { return unavailable(reply) }
  })

  app.get('/pulse', async (_request, reply) => {
    let engine = null
    let market = null
    try {
      const e = await gateway.engineLevel()
      if (e) {
        const p = enginePayload(e)
        const rel = h => p.rangeReliability.find(r => r.horizonSessions === 5 && r.data.track === h)?.data ?? null
        engine = {
          asOfSession: p.asOfSession,
          validatedSignals: p.validated.length,
          hypothesesTested: p.experiment?.data.tests ?? p.hypotheses.length,
          hypothesesSupported: p.experiment?.data.supported ?? p.hypotheses.filter(h => h.evidenceClass === 'supported').length,
          rangeCoverage5: { backtest: rel('historical_simulation')?.coverage80 ?? null, live: rel('forward')?.coverage80 ?? null,
            liveStatus: rel('forward')?.status ?? null, target: 0.8 }
        }
      }
      const spy = await gateway.forSymbol('SPY')
      const state = spy?.items.find(i => i.kind === 'market_state')
      const regime = spy?.items.find(i => i.kind === 'regime')
      if (state || regime) market = { asOfSession: spy.asOfSession, spyRegime: regime?.data.regime ?? null, ...(state?.data ?? {}) }
    } catch { /* engine unreachable: the research half still renders */ }
    let research = null
    try {
      const handles = Object.keys(PERSONALITY_METHODOLOGIES)
      const c = await counts('platform_agent', handles)
      research = Object.values(c).reduce((a, r) => ({
        objectives: a.objectives + r.objectives, theses: a.theses + r.theses, questions: a.questions + r.questions,
        watching: a.watching + r.watching, plans: a.plans + r.plans
      }), { objectives: 0, theses: 0, questions: 0, watching: 0, plans: 0 })
      research.agents = handles.length
    } catch { /* ledger unavailable */ }
    if (!engine && !market && !research) return unavailable(reply)
    reply.header('Cache-Control', 'public, max-age=120')
    return { data: { engine, market, research } }
  })
}
