/**
 * Bridge between the consolidated Alpha Engine evidence gateway
 * (services/ai/evidence/alphaEngineEvidenceGateway.js) and the research ledger.
 *
 * - citeEngineEvidence: store a gateway record, or one registry finding, as ledger evidence
 *   with its provenance and an evidence class. The gateway decides what the evidence says;
 *   this only records that an owner cited it.
 * - engineInputAvailability: which Alpha Engine research inputs are being served right now,
 *   for the "Ready" indicators on personality methodologies.
 */
import { engineClient } from '../../clients/engine.js'
import {
  formatEngineEvidenceForLedger, readHistoricalBaseRates, readMarketRegime, readResearchKnowledge
} from '../ai/evidence/alphaEngineEvidenceGateway.js'
import { recordEvidence } from './ledger.js'
import { describeEvidence } from '../evidence/evidenceProvenance.js'

/** Registry status (or record type) → ledger evidence class. */
const STATUS_CLASS = {
  supported: 'supported', unsupported: 'rejected', closed: 'rejected', experimental: 'experimental', calibration: 'measured'
}
const RECORD_CLASS = {
  base_rates: 'measured', portfolio_risk: 'measured', market_regime: 'descriptive', research_knowledge: 'measured',
  fundamentals: 'measured', horizon_statistics: 'measured', macro_regimes: 'measured', historical_analogs: 'descriptive',
  company_dossier: 'measured', research_synthesis: 'measured', research_contradiction: 'descriptive'
}

export function evidenceClassOf(recordOrFinding) {
  if (recordOrFinding?.category) return STATUS_CLASS[recordOrFinding.status] ?? 'experimental'
  return RECORD_CLASS[recordOrFinding?.recordType] ?? 'descriptive'
}

/** A registry finding as a citable record (stable source_ref from the engine). */
export function findingRecord(finding, asOfSession) {
  const m = finding.metrics ?? {}
  const stats = [
    m.rank_ic != null && `rank IC ${Number(m.rank_ic).toFixed(3)}`,
    m.p_holm != null && `Holm p ${Number(m.p_holm).toFixed(3)}`,
    m.min_detectable_ic_80pct_power != null && `min detectable IC ${Number(m.min_detectable_ic_80pct_power).toFixed(3)}`,
    m.coverage80 != null && `80% coverage ${(Number(m.coverage80) * 100).toFixed(1)}%`,
    m.hit_rate != null && `hit rate ${(Number(m.hit_rate) * 100).toFixed(1)}%`
  ].filter(Boolean).join(', ')
  return {
    recordType: 'research_knowledge',
    source_ref: finding.source_ref,
    title: `Alpha Engine: ${finding.title} (${finding.status})`,
    summary: `${finding.title}: ${finding.status} on ${finding.evidence_kind ?? 'historical'} evidence${stats ? ` (${stats})` : ''}.`,
    asOfSession,
    evidence_kind: finding.evidence_kind,
    limitations: finding.limitations ?? [],
    category: finding.category,
    status: finding.status
  }
}

export async function citeEngineEvidence({ ownerKind, ownerId, record, session }, opts = {}) {
  if (!record) throw new Error('Gateway record required')
  const p = formatEngineEvidenceForLedger(record, { session })
  return recordEvidence({
    ownerKind, ownerId, sourceKind: p.sourceKind, sourceRef: p.sourceRef, session: p.session,
    title: p.title, summary: p.summary, url: p.url, observedAt: p.observedAt,
    evidenceClass: evidenceClassOf(record),
    provenance: {
      contract: p.provenanceContract, sourceContract: record.sourceContract ?? record.contract ?? null,
      gatewayContract: record.gatewayContract ?? null, evidenceKind: p.evidenceKind, contentHash: p.contentHash,
      asOfSession: record.asOfSession ?? null, symbol: record.symbol ?? null,
      category: record.category ?? null, status: record.status ?? null, limitations: p.limitations,
      // P3: the Alpha Engine outputs behind this record, each with family, class, status and time anchor.
      outputs: describeEvidence(record).outputs,
      // The numbers a publication may chart: exactly what was cited, nothing fetched later.
      // Provenance is capped at 8 KB, so an oversized series is dropped rather than failing the citation.
      ...(record.chart && JSON.stringify(record.chart).length <= 5000 ? { chart: record.chart } : {}),
      // An Alpha Engine page for the cited record (its own site path), when it has one.
      ...(typeof record.link === 'string' && /^\/alpha-engine\/[\w\-/%]+$/.test(record.link) ? { link: record.link } : {})
    }
  }, opts)
}

let cached = null
const TTL_MS = 10 * 60 * 1000

/** { engine_findings, engine_regime, engine_range, engine_base_rates } → served right now? */
export async function engineInputAvailability({ engine = engineClient, now = () => Date.now() } = {}) {
  if (cached && now() - cached.at < TTL_MS) return cached.value
  const inputs = { engine_findings: false, engine_regime: false, engine_range: false, engine_base_rates: false }
  try {
    const k = await readResearchKnowledge(engine, { limit: 5 })
    inputs.engine_findings = k?.status === 'available'
    const session = (await engine.getResearchConsole('summary').catch(() => null))?.lifecycle?.market_session ?? k?.asOfSession
    if (session) {
      const [br, rg] = await Promise.all([
        readHistoricalBaseRates(engine, 'SPY', { asOfSession: session }).catch(() => null),
        readMarketRegime(engine, 'SPY', { asOfSession: session }).catch(() => null)
      ])
      inputs.engine_base_rates = br?.status === 'available'
      inputs.engine_range = Boolean(br?.priceRange)
      inputs.engine_regime = rg?.status === 'available'
    }
  } catch { /* engine down: every input reports not served */ }
  cached = { at: now(), value: inputs }
  return inputs
}

export function resetEngineInputAvailabilityCache() { cached = null }
