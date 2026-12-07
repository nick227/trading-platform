/**
 * AD5: Julian — Quantitative Science (Read-Only Alpha Engine Consumer).
 *
 * - Consumes Alpha Engine's existing read-only contracts ONLY:
 *   getResearchExperiments, getResearchContradictions, getResearchDiscoveries, getResearchGraph.
 * - Never commissions new experiments or modifies Alpha Engine infrastructure.
 * - Never recalculates Alpha Engine statistics.
 * - Triggers strictly on unseen experimental verdicts, contradictions, or discoveries.
 * - Preserves study periods, sample sizes, negative results, limitations, and provenance.
 */
import { sha256Hex } from './sourceSecurity.js'

function pickList(payload, keys) {
  if (!payload || typeof payload !== 'object') return []
  for (const k of keys) {
    if (Array.isArray(payload[k])) return payload[k]
  }
  return Array.isArray(payload) ? payload : []
}

function normalizeLimitations(item) {
  const raw = item?.limitations ?? item?.caveats ?? item?.failure_modes ?? []
  const list = Array.isArray(raw) ? raw : (raw ? [raw] : [])
  const cleaned = list.map(x => String(x ?? '').trim()).filter(Boolean).slice(0, 5)
  return cleaned.length > 0 ? cleaned : ['Subject to Alpha Engine out-of-sample and regime coverage bounds.']
}

export async function acquireQuantEvents({
  engine = null,
  asOfSession,
  retrievedCutoff = null,
  processedAccessions = new Set()
} = {}) {
  if (!engine) {
    return { events: [], graphSummary: null, errors: ['Alpha Engine client unavailable'] }
  }

  const retrievedAt = retrievedCutoff || new Date().toISOString()
  const errors = []
  const candidates = []

  const [expPayload, contraPayload, discPayload, graphPayload] = await Promise.all([
    typeof engine.getResearchExperiments === 'function'
      ? engine.getResearchExperiments().catch(e => { errors.push(`experiments: ${e.message}`); return null })
      : null,
    typeof engine.getResearchContradictions === 'function'
      ? engine.getResearchContradictions().catch(e => { errors.push(`contradictions: ${e.message}`); return null })
      : null,
    typeof engine.getResearchDiscoveries === 'function'
      ? engine.getResearchDiscoveries().catch(e => { errors.push(`discoveries: ${e.message}`); return null })
      : null,
    typeof engine.getResearchGraph === 'function'
      ? engine.getResearchGraph({ depth: 1 }).catch(() => null)
      : null
  ])

  const experiments = pickList(expPayload, ['experiments', 'runs', 'results', 'items'])
  for (const exp of experiments) {
    const verdict = String(exp.verdict ?? exp.status ?? '').trim()
    if (!verdict || ['queued', 'running', 'pending'].includes(verdict.toLowerCase())) continue
    const id = String(exp.request_id || exp.experiment_key || exp.id || '').trim()
    if (!id) continue
    const studyPeriod = String(exp.study_period || exp.window || exp.date_range || 'pre-holdout').trim()
    const sampleSize = exp.sample_size ?? exp.n_obs ?? exp.n ?? null
    const limitations = normalizeLimitations(exp)
    const quantEventKey = `ae_exp:${id}:${verdict.toLowerCase()}:${sha256Hex(`${studyPeriod}|${sampleSize}`).slice(0, 8)}`
    const snapshot = [
      `Alpha Engine Experiment ${id} (${exp.family || exp.hypothesis_family || 'quant'}): verdict=${verdict}.`,
      exp.hypothesis ? `Hypothesis: ${String(exp.hypothesis).slice(0, 300)}` : null,
      `Study period: ${studyPeriod}; Sample size: ${sampleSize ?? 'unspecified'}.`,
      exp.summary ? `Reported metrics/outcome: ${String(exp.summary).slice(0, 400)}` : null,
      `Limitations: ${limitations.join('; ')}`
    ].filter(Boolean).join(' ')

    candidates.push({
      quantEventKey,
      eventKind: 'experiment_verdict',
      title: `Experiment ${id}: ${verdict}`,
      sourceKind: 'alpha_engine_quant',
      contract: expPayload?.contract || 'alpha-engine-experiments/v1',
      url: 'alpha-engine://api/research/experiments',
      eventDate: String(exp.completed_at || exp.published_at || asOfSession).slice(0, 10),
      studyPeriod,
      sampleSize: sampleSize != null && Number.isFinite(Number(sampleSize)) ? Number(sampleSize) : null,
      verdict,
      isNegativeResult: ['rejected', 'not_supported', 'inconclusive', 'failed', 'refuted'].includes(verdict.toLowerCase()),
      limitations,
      evidenceSnapshot: snapshot,
      contentSha256: sha256Hex(snapshot),
      retrievedAt
    })
  }

  const contradictions = pickList(contraPayload, ['contradictions', 'items', 'results'])
  for (const c of contradictions) {
    const id = String(c.id || c.contradiction_id || c.key || '').trim()
    const status = String(c.status || 'open').trim()
    if (!id) continue
    const studyPeriod = String(c.study_period || c.window || 'cross-regime').trim()
    const sampleSize = c.sample_size ?? c.n ?? null
    const limitations = normalizeLimitations(c)
    const quantEventKey = `ae_contra:${id}:${status.toLowerCase()}:${sha256Hex(String(c.summary || c.title || '')).slice(0, 8)}`
    const snapshot = [
      `Alpha Engine Contradiction ${id} (${c.kind || 'methodological'}, status=${status}): ${String(c.title || c.summary || '').slice(0, 350)}.`,
      `Study period: ${studyPeriod}; Sample size: ${sampleSize ?? 'unspecified'}.`,
      `Limitations: ${limitations.join('; ')}`
    ].join(' ')

    candidates.push({
      quantEventKey,
      eventKind: 'contradiction',
      title: `Contradiction ${id} (${status})`,
      sourceKind: 'alpha_engine_quant',
      contract: contraPayload?.contract || 'alpha-engine-contradictions/v1',
      url: 'alpha-engine://api/research/contradictions',
      eventDate: String(c.updated_at || c.detected_at || asOfSession).slice(0, 10),
      studyPeriod,
      sampleSize: sampleSize != null && Number.isFinite(Number(sampleSize)) ? Number(sampleSize) : null,
      verdict: status,
      isNegativeResult: true,
      limitations,
      evidenceSnapshot: snapshot,
      contentSha256: sha256Hex(snapshot),
      retrievedAt
    })
  }

  const discoveries = pickList(discPayload, ['discoveries', 'items', 'results'])
  for (const d of discoveries) {
    const id = String(d.id || d.discovery_id || d.key || '').trim()
    const verdict = String(d.verdict || d.status || 'discovered').trim()
    if (!id) continue
    const studyPeriod = String(d.study_period || d.window || 'pre-holdout').trim()
    const sampleSize = d.sample_size ?? d.n ?? null
    const limitations = normalizeLimitations(d)
    const quantEventKey = `ae_disc:${id}:${verdict.toLowerCase()}:${sha256Hex(String(d.summary || d.title || '')).slice(0, 8)}`
    const snapshot = [
      `Alpha Engine Discovery ${id} (${d.category || 'methodological'}, verdict=${verdict}): ${String(d.title || d.summary || '').slice(0, 350)}.`,
      `Study period: ${studyPeriod}; Sample size: ${sampleSize ?? 'unspecified'}.`,
      `Limitations: ${limitations.join('; ')}`
    ].join(' ')

    candidates.push({
      quantEventKey,
      eventKind: 'discovery',
      title: `Discovery ${id}: ${verdict}`,
      sourceKind: 'alpha_engine_quant',
      contract: discPayload?.contract || 'alpha-engine-discoveries/v1',
      url: 'alpha-engine://api/research/discoveries',
      eventDate: String(d.published_at || asOfSession).slice(0, 10),
      studyPeriod,
      sampleSize: sampleSize != null && Number.isFinite(Number(sampleSize)) ? Number(sampleSize) : null,
      verdict,
      isNegativeResult: ['rejected', 'not_supported', 'inconclusive', 'refuted'].includes(verdict.toLowerCase()),
      limitations,
      evidenceSnapshot: snapshot,
      contentSha256: sha256Hex(snapshot),
      retrievedAt
    })
  }

  const pitCandidates = candidates.filter(c => !asOfSession || !c.eventDate || c.eventDate <= asOfSession)
  const unseen = pitCandidates.filter(c => !processedAccessions.has(c.quantEventKey))
  const graphSummary = graphPayload
    ? {
        contract: graphPayload.contract || 'alpha-engine-scientific-knowledge-graph/v1',
        nodeCount: Array.isArray(graphPayload.nodes) ? graphPayload.nodes.length : (graphPayload.node_count ?? null),
        edgeCount: Array.isArray(graphPayload.edges) ? graphPayload.edges.length : (graphPayload.edge_count ?? null)
      }
    : null

  return {
    allCandidatesCount: pitCandidates.length,
    events: unseen,
    graphSummary,
    errors
  }
}
