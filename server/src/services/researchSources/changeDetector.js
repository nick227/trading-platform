/**
 * CR4: Deterministic Cross-Filing Change Detection.
 *
 * Distinguishes genuine financial/commitment/risk changes from:
 *  - Rounding differences
 *  - Unit conversions ($63,900M vs $63.9B)
 *  - Incompatible fiscal periods or accounting bases
 *  - Extraction completeness issues (truncated/partial)
 *  - Formal accounting restatements
 *
 * Pre-computes all numerical deltas deterministically so the LLM explains verified
 * changes rather than performing mental arithmetic.
 */

const UNIT_SCALE_TO_USD_M = Object.freeze({
  USD_B: 1000,
  USD_M: 1,
  USD_K: 0.001,
  USD: 0.000001
})

export function toCommonScale(value, unit) {
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  if (unit in UNIT_SCALE_TO_USD_M) {
    return { scaled: num * UNIT_SCALE_TO_USD_M[unit], family: 'USD' }
  }
  return { scaled: num, family: unit || 'OTHER' }
}

const RESTATEMENT_DOC_RE = /\b(?:restat(?:e|ed|ement)|revis(?:ed|ion)\s+of\s+prior|non-reliance|reclassif(?:ied|ication)|error\s+correction|retrospectively\s+adjusted)\b/i

function isWithinRoundingTolerance(prev, curr, diff, pctChange) {
  if (curr.unit === 'PCT') return Math.abs(diff) <= 0.15
  if (curr.unit === 'PER_SHARE') return Math.abs(diff) <= 0.02
  const base = Math.abs(toCommonScale(prev.value, prev.unit)?.scaled ?? 0)
  return base > 0 ? Math.abs(pctChange) <= 0.5 : Math.abs(diff) <= 0.05
}

export function compareMetricPair(prev, curr, { explicitRestatementSupport = false } = {}) {
  if (!prev || !curr) return null
  if ((prev.accountingBasis || 'gaap') !== (curr.accountingBasis || 'gaap')) {
    return {
      metricKey: curr.metricKey,
      classification: 'incompatible_basis',
      detail: `${prev.accountingBasis} vs ${curr.accountingBasis}`
    }
  }

  const prevScaled = toCommonScale(prev.value, prev.unit)
  const currScaled = toCommonScale(curr.value, curr.unit)
  if (!prevScaled || !currScaled || prevScaled.family !== currScaled.family) {
    return {
      metricKey: curr.metricKey,
      classification: 'incompatible_unit',
      detail: `${prev.unit} vs ${curr.unit}`
    }
  }

  const diff = currScaled.scaled - prevScaled.scaled
  const base = Math.abs(prevScaled.scaled)
  const pctChange = base > 0 ? (diff / base) * 100 : (diff === 0 ? 0 : null)
  const isRounding = isWithinRoundingTolerance(prev, curr, diff, pctChange)

  // Same period & basis
  if (prev.fiscalPeriod === curr.fiscalPeriod) {
    if (Math.abs(diff) < 1e-6) {
      return {
        metricKey: curr.metricKey,
        fiscalPeriod: curr.fiscalPeriod,
        classification: prev.unit !== curr.unit ? 'unit_conversion_equivalent' : 'unchanged',
        delta: 0,
        pctChange: 0
      }
    }
    if (isRounding) {
      return {
        metricKey: curr.metricKey,
        fiscalPeriod: curr.fiscalPeriod,
        classification: 'rounding_only',
        delta: Number(diff.toFixed(4)),
        pctChange: pctChange != null ? Number(pctChange.toFixed(2)) : null
      }
    }
    if (prev.accession && curr.accession && prev.accession !== curr.accession) {
      const hasDocSupport = explicitRestatementSupport || Boolean(curr.isExplicitRestatement)
      return {
        metricKey: curr.metricKey,
        fiscalPeriod: curr.fiscalPeriod,
        classification: hasDocSupport ? 'formal_restatement' : 'same_period_discrepancy',
        priorValue: prev.value,
        priorUnit: prev.unit,
        currentValue: curr.value,
        currentUnit: curr.unit,
        delta: Number(diff.toFixed(4)),
        pctChange: pctChange != null ? Number(pctChange.toFixed(2)) : null
      }
    }
    return {
      metricKey: curr.metricKey,
      fiscalPeriod: curr.fiscalPeriod,
      classification: 'contradictory_same_period',
      delta: Number(diff.toFixed(4)),
      pctChange: pctChange != null ? Number(pctChange.toFixed(2)) : null
    }
  }

  // Different fiscal periods: verify periodType compatibility before computing delta
  if (prev.periodType && curr.periodType && prev.periodType !== curr.periodType) {
    return {
      metricKey: curr.metricKey,
      classification: 'incompatible_period',
      detail: `${prev.fiscalPeriod} (${prev.periodType}) vs ${curr.fiscalPeriod} (${curr.periodType})`
    }
  }

  if (Math.abs(diff) < 1e-6 || isRounding) {
    return {
      metricKey: curr.metricKey,
      priorPeriod: prev.fiscalPeriod,
      currentPeriod: curr.fiscalPeriod,
      classification: Math.abs(diff) < 1e-6 ? 'unchanged' : 'rounding_only',
      delta: Number(diff.toFixed(4)),
      pctChange: pctChange != null ? Number(pctChange.toFixed(2)) : null
    }
  }

  return {
    metricKey: curr.metricKey,
    priorPeriod: prev.fiscalPeriod,
    currentPeriod: curr.fiscalPeriod,
    classification: 'material_change',
    delta: Number(diff.toFixed(4)),
    pctChange: pctChange != null ? Number(pctChange.toFixed(2)) : null
  }
}

const RISK_COMMITMENT_PATTERNS = [
  { key: 'supply_commitments', re: /\b(?:supply|purchase|capacity)\s+commitments?\b/i },
  { key: 'restatement_or_weakness', re: /\b(?:restatement|material\s+weakness|non-reliance)\b/i },
  { key: 'debt_or_covenant', re: /\b(?:credit\s+facility|senior\s+notes|underwriting|covenant)\b/i },
  { key: 'executive_or_board', re: /\b(?:resigned|resignation|appointed|successor|reinstated|not\s+standing\s+for\s+re-election)\b/i },
  { key: 'guidance_or_demand_risk', re: /\b(?:guidance|outlook|tariff|export\s+control|demand\s+uncertainty)\b/i }
]

/**
 * Deterministic cross-filing change detection across evidence hashes, completeness,
 * disclosed risks/commitments, and normalized financial metrics.
 */
export function detectCrossFilingChanges({
  evidenceItems = [],
  priorEvidence = [],
  priorMetrics = [],
  incomingMetrics = []
}) {
  const extractionIssues = []
  const currentSignals = new Set()
  const priorSignals = new Set()

  const priorHashes = new Set(priorEvidence.map(e => e.contentHash || e.provenance?.contentSha256).filter(Boolean))
  let identicalHashCount = 0

  let explicitRestatementSupport = false
  for (const item of evidenceItems) {
    const comp = item.provenance?.extractionCompleteness || 'complete'
    if (comp !== 'complete') {
      extractionIssues.push(`${item.ref}:${comp}`)
    }
    const hash = item.provenance?.contentSha256
    if (hash && priorHashes.has(hash)) identicalHashCount += 1

    const txt = String(item.provenance?.evidenceSnapshot ?? item.framedText ?? '')
    if (RESTATEMENT_DOC_RE.test(txt)) explicitRestatementSupport = true
    for (const p of RISK_COMMITMENT_PATTERNS) {
      if (p.re.test(txt)) currentSignals.add(p.key)
    }
  }

  for (const pe of priorEvidence) {
    const txt = String(pe.summary || pe.excerpt || pe.provenance?.evidenceExcerpt || '')
    for (const p of RISK_COMMITMENT_PATTERNS) {
      if (p.re.test(txt)) priorSignals.add(p.key)
    }
  }

  const newDisclosureSignals = [...currentSignals].filter(s => !priorSignals.has(s))

  const metricComparisons = []
  for (const curr of incomingMetrics) {
    // Match exact period first (restatement/unchanged), else comparablePriorPeriod or latest same metricKey
    const samePeriod = priorMetrics.find(p => p.metricKey === curr.metricKey && p.fiscalPeriod === curr.fiscalPeriod && (p.accountingBasis || 'gaap') === (curr.accountingBasis || 'gaap'))
    const compPeriod = !samePeriod && curr.comparablePriorPeriod
      ? priorMetrics.find(p => p.metricKey === curr.metricKey && p.fiscalPeriod === curr.comparablePriorPeriod)
      : null
    const sameKeyFallback = !samePeriod && !compPeriod
      ? priorMetrics.findLast(p => p.metricKey === curr.metricKey && (p.periodType || 'quarter') === (curr.periodType || 'quarter'))
      : null
    const target = samePeriod || compPeriod || sameKeyFallback
    if (target) {
      const cmp = compareMetricPair(target, curr, { explicitRestatementSupport })
      if (cmp) metricComparisons.push(cmp)
    } else {
      metricComparisons.push({
        metricKey: curr.metricKey,
        fiscalPeriod: curr.fiscalPeriod,
        classification: 'new_metric',
        currentValue: curr.value,
        currentUnit: curr.unit
      })
    }
  }

  const identicalContent = evidenceItems.length > 0 && identicalHashCount === evidenceItems.length
  const restatements = metricComparisons.filter(c => c.classification === 'formal_restatement')
  const discrepancies = metricComparisons.filter(c => c.classification === 'same_period_discrepancy')
  const materialChanges = metricComparisons.filter(c => c.classification === 'material_change')
  const newMetrics = metricComparisons.filter(c => c.classification === 'new_metric')
  const contradictory = metricComparisons.filter(c => c.classification === 'contradictory_same_period')
  const unchangedOnly = metricComparisons.length > 0 && metricComparisons.every(c => ['unchanged', 'rounding_only', 'unit_conversion_equivalent'].includes(c.classification))

  const hasSubstantiveChange = !identicalContent && (
    restatements.length > 0 ||
    discrepancies.length > 0 ||
    materialChanges.length > 0 ||
    contradictory.length > 0 ||
    newMetrics.length > 0 ||
    newDisclosureSignals.length > 0 ||
    (metricComparisons.length === 0 && currentSignals.size > 0)
  ) && !unchangedOnly

  const recommendedRelationship = restatements.length > 0 || discrepancies.length > 0 || contradictory.length > 0
    ? 'supersedes'
    : 'supplemental'

  return {
    identicalContent,
    extractionIssues,
    newDisclosureSignals,
    metricComparisons,
    restatements,
    discrepancies,
    materialChanges,
    contradictory,
    unchangedOnly,
    hasSubstantiveChange,
    recommendedRelationship
  }
}

export function formatDeterministicDeltaBlock(deltaReport) {
  if (!deltaReport) return ''
  const lines = ['=== DETERMINISTIC CROSS-FILING CHANGE ANALYSIS ===']
  if (deltaReport.identicalContent) lines.push('- [NO_CHANGE] Evidence hash matches previously recorded filing.')
  if (deltaReport.extractionIssues?.length) lines.push(`- [EXTRACTION_NOTE] Incomplete slices: ${deltaReport.extractionIssues.join(', ')}`)
  if (deltaReport.newDisclosureSignals?.length) lines.push(`- [NEW_RISK_OR_COMMITMENT_SIGNALS] ${deltaReport.newDisclosureSignals.join(', ')}`)
  for (const c of deltaReport.metricComparisons ?? []) {
    lines.push(`- [METRIC_${c.classification.toUpperCase()}] ${c.metricKey}: ${JSON.stringify(c)}`)
  }
  lines.push(`- [RECOMMENDED_RELATIONSHIP] ${deltaReport.recommendedRelationship}`)
  return lines.join('\n')
}
