/**
 * Classifies each analyst's nightly result (P4), so the execution history tells apart:
 *   executed     the analyst ran and published or recorded research
 *   abstained    the analyst reviewed new material and intentionally declined to publish (verifier rejection,
 *                insufficient evidence, not material, no substantive change)
 *   no_new_evidence  nothing new arrived from the analyst's sources since its last run
 *   paused       the discipline is paused or disabled by configuration (e.g. AD1 roster: legacy loops paused)
 *   not_scheduled    not the analyst's day and nothing due
 *   blocked      a guard stopped it before any work: budget, missing provider
 *   failed       an actual execution error
 *   unknown      a status this table doesn't know yet (reported, never counted as success or failure)
 * Status strings come from researchWorkflows/runner.js, researchWorkflowJob.js and researchSources/*.
 */
export const OUTCOME_OF_STATUS = Object.freeze({
  completed: 'executed', published: 'executed', ran: 'executed',
  rejected: 'abstained', insufficient_evidence: 'abstained', not_published_not_material: 'abstained',
  not_published_no_substantive_change: 'abstained', no_finding: 'abstained', no_substantive_change: 'abstained',
  skipped_no_new_evidence: 'no_new_evidence', no_new_event: 'no_new_evidence', no_new_filing: 'no_new_evidence',
  no_new_macro_releases: 'no_new_evidence', no_new_peer_disclosures: 'no_new_evidence',
  no_new_quant_events: 'no_new_evidence', no_new_evidence: 'no_new_evidence',
  paused_discipline_redesign: 'paused', disabled: 'paused',
  skipped: 'not_scheduled',
  budget_blocked: 'blocked', skipped_no_provider: 'blocked', no_provider: 'blocked',
  error: 'failed', failed: 'failed'
})

export const OUTCOMES = ['executed', 'abstained', 'no_new_evidence', 'paused', 'not_scheduled', 'blocked', 'failed', 'unknown']

export function outcomeOf(status) {
  return OUTCOME_OF_STATUS[status] ?? 'unknown'
}

/** Per-handle outcome from a list of runs ({handle, status, reason?, symbol?}); per-symbol runs roll up per handle. */
export function classifyRuns(runs = []) {
  const byHandle = new Map()
  for (const run of runs ?? []) {
    if (!run?.handle) continue
    const entry = byHandle.get(run.handle) ?? { handle: run.handle, outcomes: {}, statuses: {}, reasons: [] }
    const outcome = outcomeOf(run.status)
    entry.outcomes[outcome] = (entry.outcomes[outcome] ?? 0) + 1
    entry.statuses[run.status] = (entry.statuses[run.status] ?? 0) + 1
    if ((outcome === 'failed' || outcome === 'blocked' || outcome === 'unknown') && run.reason && entry.reasons.length < 3) {
      entry.reasons.push(String(run.reason).slice(0, 160))
    }
    byHandle.set(run.handle, entry)
  }
  // A handle's headline: any failure first, then executed work, then the most informative non-execution.
  const rank = ['failed', 'unknown', 'blocked', 'executed', 'abstained', 'no_new_evidence', 'not_scheduled', 'paused']
  const handles = [...byHandle.values()].map(e => ({ ...e, outcome: rank.find(o => e.outcomes[o]) }))
  const totals = Object.fromEntries(OUTCOMES.map(o => [o, handles.filter(h => h.outcome === o).length]).filter(([, n]) => n))
  return { totals, handles }
}
