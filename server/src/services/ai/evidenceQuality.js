/**
 * Checks a stored research bundle. News and filings are the production sources.
 * Momentum stays technical and is not asked for filings.
 */
const PRODUCTION_SOURCES = new Set(['news', 'filings'])
const MOMENTUM_DEFINITION_ID = 'tmpl_ai_catalyst_momentum'

function day(value) {
  return String(value || '').slice(0, 10)
}

function snapshotRecords(bundle) {
  const records = bundle?.snapshot?.evidence?.records
  return Array.isArray(records) ? records : []
}

function decisionRows(bundle) {
  const decision = bundle?.decision
  if (Array.isArray(decision?.decisions)) return decision.decisions
  if (Array.isArray(decision?.actionable)) return decision.actionable
  return []
}

function matchingRecord(records, citation) {
  return records.find(record => record.id === citation || record.title === citation) || null
}

export function evaluateEvidenceQuality(bundle) {
  if (bundle?.definitionId === MOMENTUM_DEFINITION_ID) {
    return { passed: true, scope: 'technical', notes: [], failures: [] }
  }
  const session = bundle?.snapshot?.asOfSession || bundle?.decision?.asOfSession || ''
  const records = snapshotRecords(bundle)
  const failures = []
  const notes = []

  for (const reference of bundle?.evidenceReferences || []) {
    const asOf = day(reference.asOf)
    if (!reference.source || !reference.sourceItemId || !asOf) {
      failures.push({ code: 'incomplete_reference', sourceItemId: reference.sourceItemId || null })
      continue
    }
    if (!PRODUCTION_SOURCES.has(reference.source)) {
      failures.push({ code: 'source_not_in_production', source: reference.source })
    }
    if (asOf > session) {
      failures.push({ code: 'evidence_after_session', sourceItemId: reference.sourceItemId, asOf })
    }
    const present = records.some(record =>
      record.id === reference.sourceItemId && record.sourceId === reference.source)
    if (!present) failures.push({ code: 'reference_not_in_snapshot', sourceItemId: reference.sourceItemId })
  }

  for (const decision of decisionRows(bundle)) {
    if (decision.action === 'HOLD') continue
    const cited = Array.isArray(decision.evidence) ? decision.evidence.filter(Boolean) : []
    if (!cited.length) {
      notes.push({ code: 'support_missing', symbol: decision.symbol })
      failures.push({ code: 'support_missing', symbol: decision.symbol })
      continue
    }
    for (const citation of cited) {
      const match = matchingRecord(records, citation)
      if (!match) {
        failures.push({ code: 'invented_catalyst', symbol: decision.symbol, citation })
        continue
      }
      const asOf = day(match.availableAt || match.publishedAt)
      if (asOf > session) {
        failures.push({ code: 'evidence_after_session', symbol: decision.symbol, sourceItemId: match.id, asOf })
      }
    }
    const thesis = String(decision.thesis || '')
    const refersToSnapshot = records.some(record =>
      (record.title && thesis.includes(record.title)) || (record.id && thesis.includes(record.id)))
      || cited.some(citation => matchingRecord(records, citation))
    if (!refersToSnapshot) {
      failures.push({ code: 'reason_not_in_snapshot', symbol: decision.symbol })
    }
  }

  const stances = new Map()
  for (const record of records) {
    const asOf = day(record.availableAt || record.publishedAt)
    const stance = record.stance || record.content?.stance
    if (!record.symbol || !stance || asOf > session) continue
    const list = stances.get(record.symbol) || []
    list.push(stance)
    stances.set(record.symbol, list)
  }
  for (const [symbol, list] of stances) {
    if (list.includes('supports') && list.includes('challenges')) {
      notes.push({ code: 'evidence_conflict', symbol })
    }
  }

  return { passed: failures.length === 0, scope: 'stock_trader', notes, failures }
}
