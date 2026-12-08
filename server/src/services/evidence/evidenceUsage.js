/**
 * Observed use of Alpha Engine outputs by Trading Platform (tradeloom-evidence-usage/v1), per session and per output.
 *
 * Declared and observed use are kept apart:
 *   offered   research runs whose evidence pack contained the output (ResearchRun.evidence, recorded since P3); for
 *             original-source analysts, one per analyst and session whose ledger evidence came from the output
 *   cited     evidence items an analyst cited (ResearchLedgerEvidence, first citation per owner; class from
 *             provenance.outputs since P3, inferred from the recorded source_ref before)
 *   declared  scheduled bot evaluations whose declared inputs include the output (BotEvaluation.details.inputs,
 *             basis 'declared': what the evaluation kind reads by design, not a traced read)
 *   observed  Alpha Engine reads actually made, per UTC day (EngineReadDay, recorded since P4), attributed to outputs
 *             through the client method map (clients/engineOutputs.js)
 *
 * Read-only aggregation; counts only (no user, bot or portfolio identities).
 */
import { AE_OUTPUTS, ENGINE_METHOD_OUTPUTS } from '../../clients/engineOutputs.js'
import { USAGE_CONTRACT, citationOutputs } from './evidenceProvenance.js'

const DEFINITIONS = Object.freeze({
  offered: 'research runs whose evidence pack included the output (one per run)',
  cited: 'evidence items first cited by an analyst that came from the output',
  declared: 'scheduled bot evaluations whose declared inputs include the output (by design, not a traced read)',
  observed: 'Alpha Engine reads actually made by Trading Platform, per UTC day, attributed through the client method map',
  researchRuns: 'research runs by status for the session',
  evaluations: 'scheduled bot evaluations for the session, and how many recorded their inputs'
})

const bump = (obj, key, n = 1) => { obj[key] = (obj[key] ?? 0) + n }

async function windowSessions(prisma, limit) {
  const [evals, runs] = await Promise.all([
    prisma.botEvaluation.groupBy({ by: ['session'], orderBy: { session: 'desc' }, take: limit }).catch(() => []),
    prisma.researchRun.groupBy({ by: ['session'], orderBy: { session: 'desc' }, take: limit }).catch(() => [])
  ])
  return [...new Set([...evals, ...runs].map(r => r.session).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s)))]
    .sort().reverse().slice(0, limit)
}

export async function evidenceUsage(prisma, { sessions: limit = 10 } = {}) {
  const sessions = await windowSessions(prisma, Math.max(1, Math.min(30, limit)))
  const empty = { contract: USAGE_CONTRACT, generatedAt: new Date().toISOString(), definitions: DEFINITIONS, sessions: [], outputs: {},
    observed: { recordedSince: 'P4', days: [] } }
  if (!sessions.length) return empty
  const where = { session: { in: sessions } }
  const [runs, citations, evaluations] = await Promise.all([
    prisma.researchRun.findMany({ where, select: { session: true, status: true, evidence: true } }),
    prisma.researchLedgerEvidence.findMany({ where, select: { session: true, ownerId: true, sourceKind: true, sourceRef: true, evidenceClass: true, provenance: true } }),
    prisma.botEvaluation.findMany({ where, select: { session: true, evaluationKind: true, details: true } })
  ])

  const bySession = Object.fromEntries(sessions.map(s => [s, {
    session: s,
    researchRuns: { total: 0, byStatus: {}, withEvidenceRecord: 0 },
    evaluations: { total: 0, byKind: {}, withInputs: 0 },
    offered: {}, cited: {}, declared: {},
    citations: { total: 0, alphaEngine: 0, inferred: 0, originalSource: 0, withheld: 0, other: 0 }
  }]))
  const outputs = {}
  const touch = (id, use, session) => {
    const meta = AE_OUTPUTS[id] ?? {}
    const o = outputs[id] ??= { family: meta.family ?? null, class: meta.class ?? null, status: meta.status ?? null,
      offered: 0, cited: 0, declared: 0, observed: 0, observedErrors: 0,
      lastOffered: null, lastCited: null, lastDeclared: null, lastObserved: null }
    o[use] += 1
    const key = `last${use[0].toUpperCase()}${use.slice(1)}`
    if (!o[key] || session > o[key]) o[key] = session
  }

  for (const r of runs) {
    const s = bySession[r.session]; if (!s) continue
    s.researchRuns.total += 1
    bump(s.researchRuns.byStatus, r.status)
    const ev = r.evidence && typeof r.evidence === 'object' ? r.evidence : null
    if (!ev) continue
    s.researchRuns.withEvidenceRecord += 1
    for (const id of Object.keys(ev.byOutput ?? {})) { bump(s.offered, id); touch(id, 'offered', r.session) }
  }

  const originalOffered = new Set()
  for (const c of citations) {
    const s = bySession[c.session]; if (!s) continue
    s.citations.total += 1
    const { outputs: outs, inferred, basis } = citationOutputs(c)
    if (!outs.length) { s.citations.other += 1; continue }
    s.citations.alphaEngine += 1
    if (inferred) s.citations.inferred += 1
    if (basis === 'original_source') {
      // Original-source analysts record every Alpha Engine item they considered: offered once per analyst, session
      // and output; cited only when the item was kept (withheld = rejected or absent, considered but not cited).
      s.citations.originalSource += 1
      for (const o of outs) {
        const key = `${c.session}|${c.ownerId}|${o.id}`
        if (!originalOffered.has(key)) { originalOffered.add(key); bump(s.offered, o.id); touch(o.id, 'offered', c.session) }
      }
      if (c.evidenceClass === 'rejected' || c.evidenceClass === 'absent') { s.citations.withheld += 1; continue }
    }
    for (const o of outs) { bump(s.cited, o.id); touch(o.id, 'cited', c.session) }
  }

  for (const e of evaluations) {
    const s = bySession[e.session]; if (!s) continue
    s.evaluations.total += 1
    bump(s.evaluations.byKind, e.evaluationKind)
    const inputs = e.details?.inputs?.inputs
    if (!Array.isArray(inputs)) continue
    s.evaluations.withInputs += 1
    for (const i of inputs) { bump(s.declared, i.output); touch(i.output, 'declared', e.session) }
  }

  // Every production or shadow calculation and every finding appears, used or not: an unused output is a result.
  for (const [id, meta] of Object.entries(AE_OUTPUTS)) {
    if (meta.status === 'legacy' || meta.status === 'internal') continue
    outputs[id] ??= { family: meta.family, class: meta.class, status: meta.status, offered: 0, cited: 0, declared: 0,
      observed: 0, observedErrors: 0, lastOffered: null, lastCited: null, lastDeclared: null, lastObserved: null }
  }

  const observed = await observedReads(prisma, { from: sessions.at(-1) })
  for (const d of observed.days) {
    for (const [id, v] of Object.entries(d.byOutput)) {
      const o = outputs[id]
      if (!o) continue
      o.observed += v.reads
      o.observedErrors += v.errors
      if (v.reads && (!o.lastObserved || d.day > o.lastObserved)) o.lastObserved = d.day
    }
  }

  return { ...empty, sessions: sessions.map(s => bySession[s]), outputs, observed }
}

/** Reads not made through engineClient, named as recorded by their callers. */
const DIRECT_READS = Object.freeze({ fetchAlphaEngineRegime: { use: 'application', outputs: ['market_regime'] } })

/** Observed Alpha Engine reads per UTC day (EngineReadDay), attributed to outputs through the method map. */
export async function observedReads(prisma, { from = null } = {}) {
  const rows = await prisma.engineReadDay?.findMany?.({
    where: from ? { day: { gte: from } } : {}, orderBy: { day: 'desc' }, take: 5000
  }).catch(() => null)
  if (!rows) return { recordedSince: 'P4', days: [], unavailable: true }
  const days = {}
  for (const r of rows) {
    const d = days[r.day] ??= { day: r.day, reads: 0, notFound: 0, errors: 0, byProcess: {}, byMethod: {}, byOutput: {}, unmapped: {} }
    const ok = r.outcome === 'ok'
    // not_found (404: not covered by Alpha Engine) is reported apart from real errors.
    const field = ok ? 'reads' : (r.outcome === 'not_found' ? 'notFound' : 'errors')
    d[field] += r.count
    bump(d.byProcess, r.process, r.count)
    const m = d.byMethod[r.method] ??= { reads: 0, notFound: 0, errors: 0 }
    m[field] += r.count
    const map = ENGINE_METHOD_OUTPUTS[r.method] ?? DIRECT_READS[r.method]
    if (!map || !map.outputs?.length) { bump(d.unmapped, r.method, r.count); continue }
    for (const id of map.outputs) {
      const o = d.byOutput[id] ??= { reads: 0, notFound: 0, errors: 0, byUse: {} }
      o[field] += r.count
      if (ok) bump(o.byUse, map.use, r.count)
    }
  }
  return { recordedSince: 'P4', days: Object.values(days).sort((a, b) => b.day.localeCompare(a.day)) }
}
