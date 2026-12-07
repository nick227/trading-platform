/**
 * The scheduled nightly research (P4), with explicit dependencies (jobs/jobGraph.js):
 *   1. original_source_research runs at once for the exchange session. Its sources (SEC filings) are fetched at run
 *      time with their own freshness; it does not wait for Alpha Engine.
 *   2. research_workflows (the Alpha Engine analysts) waits for its declared Alpha Engine requirements with bounded
 *      retries, then runs once for the session Alpha Engine reports, or gives up with the outputs still missing.
 *   3. regime_timing_shadow, once Alpha Engine is ready: records the regime an after-engine snapshot would read beside
 *      the snapshot the risk gate used. Observational only.
 * Every attempt is recorded in ScheduledJobRun. Analyst behaviour, budgets and idempotency are unchanged.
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
      () => runOriginalSource({ session: expected, handles, provider: provider ?? getProvider('openai'), prismaClient, engine, env, log }))
      .catch(error => ({ status: 'error', reason: error?.message ?? String(error) }))

  const analysts = await runWhenReady({
    prismaClient, engine, jobId: 'research_workflows', expectedSession: expected, now, log, ...(sleep ? { sleep } : {}),
    run: readiness => runAnalysts({ session: readiness.session, handles, engine, env, prismaClient, provider, log, includeOriginalSource: false, now })
  }).catch(error => ({ status: 'error', reason: error?.message ?? String(error) }))

  const regimeShadow = analysts.status === 'ran'
    ? await trackJob(prismaClient, { jobId: 'regime_timing_shadow', session: analysts.readiness.session, now, log },
      () => compareRegime({ prismaClient, session: analysts.readiness.session }))
      .catch(error => ({ status: 'error', reason: error?.message ?? String(error) }))
    : { status: 'skipped', reason: 'Alpha Engine not ready' }

  return {
    status: 'ran', expectedSession: expected,
    originalSource: { status: originalSource?.status ?? null },
    analysts: { status: analysts.status, attempt: analysts.attempt ?? null, missing: analysts.readiness?.missing ?? [], reason: analysts.reason ?? null },
    regimeShadow: { status: regimeShadow?.status ?? null, sameRegime: regimeShadow?.sameRegime ?? null }
  }
}
