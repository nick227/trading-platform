/**
 * Observed use of Alpha Engine outputs by Trading Platform (tradeloom-evidence-usage/v1), per session and per output.
 *
 * Three uses, each counted from stored records with its definition:
 *   offered  research runs whose evidence pack contained the output (ResearchRun.evidence, recorded since P3)
 *   cited    evidence items an analyst cited (ResearchLedgerEvidence, first citation per owner; class from
 *            provenance.outputs since P3, inferred from the recorded evidence kind before)
 *   applied  scheduled bot evaluations that read the output (BotEvaluation.details.inputs, recorded since P3)
 *
 * Read-only aggregation; counts only (no user, bot or portfolio identities).
 */
import { AE_OUTPUTS } from '../../clients/engineOutputs.js'
import { USAGE_CONTRACT, citationOutputs } from './evidenceProvenance.js'

const DEFINITIONS = Object.freeze({
  offered: 'research runs whose evidence pack included the output (one per run)',
  cited: 'evidence items first cited by an analyst that came from the output',
  applied: 'scheduled bot evaluations whose recorded inputs include the output',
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
  const empty = { contract: USAGE_CONTRACT, generatedAt: new Date().toISOString(), definitions: DEFINITIONS, sessions: [], outputs: {} }
  if (!sessions.length) return empty
  const where = { session: { in: sessions } }
  const [runs, citations, evaluations] = await Promise.all([
    prisma.researchRun.findMany({ where, select: { session: true, status: true, evidence: true } }),
    prisma.researchLedgerEvidence.findMany({ where, select: { session: true, sourceKind: true, sourceRef: true, provenance: true } }),
    prisma.botEvaluation.findMany({ where, select: { session: true, evaluationKind: true, details: true } })
  ])

  const bySession = Object.fromEntries(sessions.map(s => [s, {
    session: s,
    researchRuns: { total: 0, byStatus: {}, withEvidenceRecord: 0 },
    evaluations: { total: 0, byKind: {}, withInputs: 0 },
    offered: {}, cited: {}, applied: {},
    citations: { total: 0, alphaEngine: 0, inferred: 0, other: 0 }
  }]))
  const outputs = {}
  const touch = (id, use, session) => {
    const meta = AE_OUTPUTS[id] ?? {}
    const o = outputs[id] ??= { family: meta.family ?? null, class: meta.class ?? null, status: meta.status ?? null,
      offered: 0, cited: 0, applied: 0, lastOffered: null, lastCited: null, lastApplied: null }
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

  for (const c of citations) {
    const s = bySession[c.session]; if (!s) continue
    s.citations.total += 1
    const { outputs: outs, inferred } = citationOutputs(c)
    if (!outs.length) { s.citations.other += 1; continue }
    s.citations.alphaEngine += 1
    if (inferred) s.citations.inferred += 1
    for (const o of outs) { bump(s.cited, o.id); touch(o.id, 'cited', c.session) }
  }

  for (const e of evaluations) {
    const s = bySession[e.session]; if (!s) continue
    s.evaluations.total += 1
    bump(s.evaluations.byKind, e.evaluationKind)
    const inputs = e.details?.inputs?.inputs
    if (!Array.isArray(inputs)) continue
    s.evaluations.withInputs += 1
    for (const i of inputs) { bump(s.applied, i.output); touch(i.output, 'applied', e.session) }
  }

  // Every production or shadow calculation and every finding appears, used or not: an unused output is a result.
  for (const [id, meta] of Object.entries(AE_OUTPUTS)) {
    if (meta.status === 'legacy' || meta.status === 'internal') continue
    outputs[id] ??= { family: meta.family, class: meta.class, status: meta.status, offered: 0, cited: 0, applied: 0,
      lastOffered: null, lastCited: null, lastApplied: null }
  }

  return { ...empty, sessions: sessions.map(s => bySession[s]), outputs }
}
