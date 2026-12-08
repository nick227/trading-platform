/**
 * Evidence provenance (tradeloom-evidence-usage/v1): which Alpha Engine outputs a piece of evidence or a decision
 * input came from, with each output's family, class, status and time anchor.
 *
 * Classes and anchors follow Alpha Engine's inventory (alpha-engine-outputs/v1, snapshot in clients/engineOutputs.js):
 *   session_calculation, forward_evaluation  → as_of_session (the session the value was computed for)
 *   reference_dataset                         → vintage (when the dataset was built or last revised)
 *   study, synthesis                          → study_period (a finding; it stays historical evidence)
 *
 * Recording only: nothing here changes what evidence is offered, what a model may cite, or any decision.
 */
import { AE_OUTPUTS, CLASS_ANCHOR } from '../../clients/engineOutputs.js'

export const USAGE_CONTRACT = 'tradeloom-evidence-usage/v1'

/** Research-knowledge finding category → Alpha Engine output. */
const FINDING_CATEGORY_OUTPUT = Object.freeze({
  directional_hypothesis: 'directional_hypotheses',
  price_range: 'range_calibration_backtest',
  base_rates: 'base_rate_table',
  forward_strategy: 'strategy_forward_evaluation',
  lab_experiment: 'lab_experiments',
  closed_path: 'investigations'
})

/** Gateway record type → the Alpha Engine outputs it is built from (first = primary). */
const RECORD_OUTPUTS = Object.freeze({
  base_rates: ['price_range', 'base_rate_table'],
  market_regime: ['market_regime'],
  portfolio_risk: ['price_range'],
  fundamentals: ['fundamentals', 'industry_benchmarks'],
  company_dossier: ['price_range', 'fundamentals', 'industry_benchmarks'],
  historical_analogs: ['macro_analog_archive'],
  horizon_statistics: ['multi_horizon_studies'],
  macro_regimes: ['macro_regime_studies'],
  research_synthesis: ['syntheses'],
  research_contradiction: ['contradictions']
})

/** Views: composed from several outputs; each part keeps its own class. */
const RECORD_VIEW = Object.freeze({ company_dossier: 'company_dossier' })

const day = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)

/** The value of an output's time anchor, as far as the record states it. */
function anchorOf(id, record) {
  const out = AE_OUTPUTS[id]
  const type = CLASS_ANCHOR[out?.class] ?? null
  if (type === 'as_of_session') return { type, value: day(record?.asOfSession) ?? day(record?.as_of_session) }
  if (type === 'vintage') {
    const value = (id === 'base_rate_table' ? day(record?.baseRates?.builtAt) : null) ??
      day(record?.vintage) ?? day(record?.data_through) ?? day(record?.dataThrough)
    return { type, value, ...(value ? {} : { note: 'vintage not published with this record' }) }
  }
  if (type === 'study_period') {
    const p = record?.study_period ?? record?.studyPeriod ?? null
    const sample = record?.sample && typeof record.sample === 'object' ? record.sample : null
    return { type, value: p, ...(sample ? { sample } : {}), ...(p ? {} : { note: 'study period not published yet (research build manifest, P6)' }) }
  }
  return { type, value: null }
}

function outputEntry(id, record, { verdict = null } = {}) {
  const out = AE_OUTPUTS[id]
  if (!out) return { id, family: null, class: null, status: 'unknown', anchor: { type: null, value: null } }
  return {
    id, family: out.family, class: out.class,
    // A finding's status is its verdict (supported, unsupported...); a calculation's is its inventory status.
    status: out.family === 'finding' ? (verdict ?? out.status) : out.status,
    anchor: anchorOf(id, record)
  }
}

/**
 * Provenance of one citable item (an evidence-pack `cite`, or a gateway record).
 * Returns { source, sourceRef, view, outputs: [{ id, family, class, status, anchor }] }.
 */
export function describeEvidence(cite) {
  if (!cite) return { source: null, sourceRef: null, view: null, outputs: [] }
  if (cite.type === 'filing') {
    return { source: 'sec_edgar', sourceRef: cite.sourceRef ?? null, view: null, outputs: [],
      anchor: { type: 'filed', value: day(cite.observedAt instanceof Date ? cite.observedAt.toISOString() : cite.observedAt) } }
  }
  const record = cite.type === 'engine' ? cite.record : cite
  if (!record || typeof record !== 'object') return { source: null, sourceRef: null, view: null, outputs: [] }
  const sourceRef = record.source_ref ?? record.provenance?.sourceRef ?? null
  if (record.category) {
    const id = FINDING_CATEGORY_OUTPUT[record.category] ?? 'discoveries'
    return { source: 'alpha_engine', sourceRef, view: null, outputs: [outputEntry(id, record, { verdict: record.status ?? null })] }
  }
  const ids = RECORD_OUTPUTS[record.recordType] ?? []
  return { source: 'alpha_engine', sourceRef, view: RECORD_VIEW[record.recordType] ?? null, outputs: ids.map(id => outputEntry(id, record)) }
}

/**
 * Provenance of a stored citation (ResearchLedgerEvidence row). Rows recorded since P3 carry `provenance.outputs`;
 * older rows are inferred from their recorded evidence kind, category and status (`inferred: true`).
 */
export function citationOutputs(row) {
  const p = row?.provenance && typeof row.provenance === 'object' ? row.provenance : {}
  if (Array.isArray(p.outputs)) return { outputs: p.outputs, inferred: false }
  const original = originalSourceOutputs(p)
  if (original) return { outputs: original, inferred: false, basis: 'original_source' }
  if (row?.sourceKind !== 'engine') return { outputs: [], inferred: false }
  const record = p.category
    ? { category: p.category, status: p.status }
    : { recordType: recordTypeFromRef(row.sourceRef), asOfSession: p.asOfSession ?? row.session }
  return { outputs: describeEvidence(record).outputs, inferred: true }
}

/**
 * Original-source research (researchSources/*) stores the Alpha Engine read an evidence item came from as
 * provenance.url `alpha-engine://<path>` (Julian's experiments, contradictions and discoveries; Victor's macro_series
 * rows). This is the telemetry contract with that pipeline: keep the URL, and these are counted as Alpha Engine use.
 */
export const ORIGINAL_SOURCE_AE_PATHS = Object.freeze({
  'api/research/experiments': 'commissioned_experiments',
  'api/research/contradictions': 'contradictions',
  'api/research/discoveries': 'discoveries',
  'api/research/data/macro_series': 'macro_series',
  'api/research/macro': 'macro_regime_studies',
  'api/research/industries': 'industry_benchmarks'
})
function originalSourceOutputs(p) {
  const m = /^alpha-engine:\/\/([a-z0-9_/.-]+?)\/?(?:[?#].*)?$/i.exec(String(p.url ?? ''))
  const id = m ? ORIGINAL_SOURCE_AE_PATHS[m[1].toLowerCase()] : null
  if (!id) return null
  const meta = AE_OUTPUTS[id] ?? {}
  return [{ id, class: meta.class ?? null, status: meta.status ?? null, anchor: null }]
}

/** Gateway source_ref prefix (alpha-engine:<kind>:...) → record type, for citations stored before P3. */
const REF_RECORD_TYPE = Object.freeze({
  'base-rates': 'base_rates', regime: 'market_regime', 'portfolio-risk': 'portfolio_risk', fundamentals: 'fundamentals',
  dossier: 'company_dossier', analogs: 'historical_analogs', horizons: 'horizon_statistics', macro: 'macro_regimes',
  synthesis: 'research_synthesis', contradiction: 'research_contradiction'
})
function recordTypeFromRef(ref) {
  const m = /^alpha-engine:([a-z-]+):/.exec(String(ref ?? ''))
  return m ? REF_RECORD_TYPE[m[1]] ?? null : null
}

/** What one research run was offered, for ResearchRun.evidence. */
export function offeredRecord(pack, { citedRefs = [] } = {}) {
  const offered = (pack?.items ?? []).map(i => {
    const d = describeEvidence(i.cite)
    return { ref: i.ref, kind: i.kind, source: d.source, sourceRef: d.sourceRef, ...(d.view ? { view: d.view } : {}),
      outputs: d.outputs.map(o => ({ id: o.id, class: o.class, status: o.status, anchor: o.anchor.value ?? null })) }
  })
  const byOutput = {}
  for (const item of offered) for (const o of item.outputs) byOutput[o.id] = (byOutput[o.id] ?? 0) + 1
  const cited = [...new Set(citedRefs)].filter(r => offered.some(i => i.ref === r))
  return { contract: USAGE_CONTRACT, offered, byOutput, cited, errors: (pack?.errors ?? []).length }
}

/**
 * The Alpha Engine outputs a scheduled evaluation reads, as the code declares them (clients/engineOutputs.js), with
 * the as-of actually in force: the evaluated session for bars and closes, and the regime snapshot's own as-of for
 * the regime snapshot (it can lag the session; see P1). Declared, not traced per read: `basis: 'declared'`.
 *
 * Regime (P7 correction): the MarketRegime snapshot is read only by a bot's `trend_filter` rule. The risk gate gets no
 * regime while BROKER_MODE=simulated, and AI evaluations call Alpha Engine's regime read in their research context
 * instead of the snapshot.
 */
const DECISION_INPUTS = Object.freeze({
  scheduled_rule: [
    { id: 'daily_bars', via: 'getDailyBars (rule lookbacks)' },
    { id: 'session_close', via: 'getSessionClose (volume, fill price)' },
    { id: 'market_regime', via: 'MarketRegime snapshot (trend_filter rule only)', snapshot: true }
  ],
  scheduled_ai_close: [
    { id: 'daily_bars', via: 'getDailyBars (research context)' },
    { id: 'session_close', via: 'getSessionClose (fill price)' },
    { id: 'market_regime', via: 'getRegime (AI research context; used only when it matches the session)' }
  ],
  scheduled_ai_open: [
    { id: 'session_close', via: 'getSessionClose (fill price)' }
  ]
})

export function decisionInputs(evaluationKind, { session = null, regimeAsOf = null } = {}) {
  const list = DECISION_INPUTS[evaluationKind]
  if (!list) return null
  return {
    contract: USAGE_CONTRACT, basis: 'declared',
    inputs: list.map(({ id, via, snapshot }) => {
      const out = AE_OUTPUTS[id]
      return { output: id, class: out?.class ?? null, status: out?.status ?? null, via,
        asOf: snapshot ? (regimeAsOf ?? null) : (session ?? null) }
    })
  }
}

let regimeCache = null
/** The SPY regime snapshot's as-of (the snapshot job captures every symbol together), cached for a minute. */
export async function regimeSnapshotAsOf(prismaClient, { now = () => Date.now() } = {}) {
  if (regimeCache && now() - regimeCache.at < 60_000) return regimeCache.value
  let value = null
  try {
    const row = await prismaClient?.marketRegime?.findFirst?.({ where: { symbol: 'SPY' }, orderBy: { asOf: 'desc' }, select: { asOf: true } })
    value = row?.asOf ? new Date(row.asOf).toISOString().slice(0, 10) : null
  } catch { value = null }
  regimeCache = { at: now(), value }
  return value
}
export function resetRegimeSnapshotCache() { regimeCache = null }
