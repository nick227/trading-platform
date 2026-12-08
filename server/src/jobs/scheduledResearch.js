/**
 * The scheduled nightly research (P4), with explicit dependencies (jobs/jobGraph.js):
 *   1. original_source_research runs at once for the exchange session. Its sources (SEC filings) are fetched at run
 *      time with their own freshness; it does not wait for Alpha Engine.
 *   2. research_workflows (the Alpha Engine analysts) waits for its declared Alpha Engine requirements with bounded
 *      retries, then runs once for the session Alpha Engine reports, or gives up with the outputs still missing.
 *   3. regime_timing_shadow, once Alpha Engine is ready: records the regime an after-engine snapshot would read beside
 *      the snapshot the trend_filter rule reads. Observational only.
 * Every attempt is recorded in ScheduledJobRun, with each analyst's outcome classified (jobs/researchOutcomes.js):
 * executed, abstained, no new evidence, paused, not scheduled, blocked or failed. Analyst behaviour, budgets and
 * idempotency are unchanged.
 */
import prisma from '../loaders/prisma.js'
import { engineClient } from '../clients/engine.js'
import { getProvider } from '../services/ai/providers/providerRegistry.js'
import { PERSONALITY_METHODOLOGIES } from '../services/researchLedger/methodologies.js'
import { runOriginalSourceWorkflows } from '../services/researchSources/productionPipeline.js'
import { getExpectedCompletedExchangeSession } from '../utils/marketCalendar.js'
import { runResearchWorkflows } from './researchWorkflowJob.js'
import { runWhenReady, trackJob } from './jobRuns.js'
import { compareRegimeTiming } from './regimeTimingShadow.js'
import { classifyRuns } from './researchOutcomes.js'

export async function runScheduledResearch({
  engine = engineClient, env = process.env, prismaClient = prisma, provider = null, log = console,
  now = () => new Date(), sleep, handles = Object.keys(PERSONALITY_METHODOLOGIES),
  runAnalysts = runResearchWorkflows, runOriginalSource = runOriginalSourceWorkflows, compareRegime = compareRegimeTiming
} = {}) {
  if (env.ENABLE_RESEARCH_WORKFLOWS !== 'true') return { status: 'disabled' }
  const expected = getExpectedCompletedExchangeSession(now())

  const originalSource = env.ENABLE_ORIGINAL_SOURCE_RESEARCH === 'false'
    ? { status: 'disabled' }
    : await trackJob(prismaClient, { jobId: 'original_source_research', session: expected, now, log },
      () => runOriginalSource({ session: expected, handles, provider: provider ?? getProvider('openai'), prismaClient, engine, env, log })
        .then(compact))
      .catch(error => ({ status: 'error', reason: error?.message ?? String(error) }))

  const analysts = await runWhenReady({
    prismaClient, engine, jobId: 'research_workflows', expectedSession: expected, now, log, ...(sleep ? { sleep } : {}),
    run: readiness => runAnalysts({ session: readiness.session, handles, engine, env, prismaClient, provider, log, includeOriginalSource: false, now })
      .then(compact)
  }).catch(error => ({ status: 'error', reason: error?.message ?? String(error) }))

  const regimeShadow = analysts.status === 'ran'
    ? await trackJob(prismaClient, { jobId: 'regime_timing_shadow', session: analysts.readiness.session, now, log },
      () => compareRegime({ prismaClient, session: analysts.readiness.session }))
      .catch(error => ({ status: 'error', reason: error?.message ?? String(error) }))
    : { status: 'skipped', reason: 'Alpha Engine not ready' }

  return {
    status: 'ran', expectedSession: expected,
    originalSource: { status: originalSource?.status ?? null, outcomes: originalSource?.outcomes ?? null },
    analysts: { status: analysts.status, outcomes: analysts.result?.outcomes ?? null, attempt: analysts.attempt ?? null, missing: analysts.readiness?.missing ?? [], reason: analysts.reason ?? null },
    regimeShadow: { status: regimeShadow?.status ?? null, sameRegime: regimeShadow?.sameRegime ?? null }
  }
}

/** The stored result: status, session, grading count and each analyst's classified outcome (not the full run log). */
function compact(result) {
  if (!result || typeof result !== 'object') return result
  const { totals, handles } = classifyRuns(result.runs)
  return {
    status: result.status, session: result.session ?? null, reason: result.reason ?? null,
    ...(result.grading ? { grading: { status: result.grading.status, recorded: result.grading.graded?.length ?? 0 } } : {}),
    outcomes: { totals, handles: handles.map(h => ({ handle: h.handle, outcome: h.outcome, statuses: h.statuses, ...(h.reasons.length ? { reasons: h.reasons } : {}) })) }
  }
}
