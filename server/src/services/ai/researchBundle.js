export const RESEARCH_BUNDLE_VERSION = '1.0.0'

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value))
}

export function evidenceReferencesFromSnapshot(snapshot) {
  const records = snapshot?.evidence?.records
  if (!Array.isArray(records)) return []
  return records.map(record => ({
    source: record.sourceId,
    sourceItemId: record.id,
    asOf: record.availableAt || record.publishedAt || snapshot.asOfSession
  }))
}

export function toolExchangesFromInvestigation(investigation) {
  if (!Array.isArray(investigation?.results)) return []
  return investigation.results.map(row => ({
    toolId: row.toolId,
    request: row.args ?? null,
    response: row.status === 'ok' ? row.result : { status: row.status, reason: row.reason || null }
  }))
}

export function buildResearchBundle({
  definitionId, definitionVersion, promptVersion, provider, requestedModel,
  returnedModel = null, snapshot, evidenceReferences = null, toolExchanges = [], decision = null,
  failure = null
}) {
  return {
    bundleVersion: RESEARCH_BUNDLE_VERSION,
    definitionId,
    definitionVersion,
    promptVersion,
    provider,
    requestedModel,
    returnedModel,
    snapshot: clone(snapshot),
    snapshotFingerprint: snapshot?.fingerprint || null,
    evidenceReferences: clone(evidenceReferences || evidenceReferencesFromSnapshot(snapshot)),
    toolExchanges: clone(toolExchanges),
    decision: clone(decision),
    failure: failure == null ? null : String(failure).slice(0, 500)
  }
}

export function storedDecision(event) {
  return event?.metadata?.researchBundle?.decision || event?.metadata?.decision || null
}

export function storedSnapshot(event) {
  return event?.metadata?.researchBundle?.snapshot || event?.metadata?.snapshot || null
}

export function replayStoredResearchCycle(event, registry) {
  const bundle = event?.metadata?.researchBundle
  if (!bundle || typeof bundle.definitionId !== 'string' || typeof bundle.definitionVersion !== 'string') {
    throw new Error('Stored research bundle is missing a definition version')
  }
  const definition = registry?.get?.(bundle.definitionId, bundle.definitionVersion) ?? null
  if (definition && definition.version !== bundle.definitionVersion) {
    throw new Error('Registry returned a different definition version')
  }
  return {
    eventId: event.id,
    bundle,
    definition,
    definitionVersion: bundle.definitionVersion,
    promptVersion: bundle.promptVersion,
    snapshot: bundle.snapshot,
    evidenceReferences: bundle.evidenceReferences || [],
    toolExchanges: bundle.toolExchanges || [],
    decision: bundle.decision ?? null,
    failure: bundle.failure ?? null
  }
}
