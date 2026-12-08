/**
 * Nightly research workflows for the eight platform personalities.
 * Opt-in: ENABLE_RESEARCH_WORKFLOWS=true (and ENABLE_AI_PAID_CALLS=true for model calls).
 * Each agent runs at most once per Alpha Engine session; budgets come from researchBudgets().
 */
import prisma from '../loaders/prisma.js'
import { engineClient } from '../clients/engine.js'
import { getProvider } from '../services/ai/providers/providerRegistry.js'
import { createAiUsageGovernor } from '../services/ai/aiUsageGovernor.js'
import { PERSONALITY_METHODOLOGIES } from '../services/researchLedger/methodologies.js'
import { researchBudgets } from '../services/researchWorkflows/budgets.js'
import { runResearchSession, researchModel } from '../services/researchWorkflows/runner.js'
import { syncExpectationGrades } from '../services/researchWorkflows/gradeSync.js'
import { runOriginalSourceWorkflows } from '../services/researchSources/productionPipeline.js'
import { getExpectedCompletedExchangeSession } from '../utils/marketCalendar.js'

export const RESEARCH_WORKFLOW_CRON = '30 19 * * 1-5' // 7:30 PM ET, after Alpha Engine's nightly publish

export async function runResearchWorkflows({
  handles = Object.keys(PERSONALITY_METHODOLOGIES), engine = engineClient, provider = null, env = process.env,
  prismaClient = prisma, governorFor = null, session = null, force = false, log = console,
  // P4: the scheduled run starts original-source research separately (jobs/scheduledResearch.js), so it does not wait
  // for Alpha Engine readiness. Direct callers keep the combined run.
  includeOriginalSource = true, now = () => new Date()
} = {}) {
  if (env.ENABLE_RESEARCH_WORKFLOWS !== 'true') return { status: 'disabled', runs: [] }
  const budgets = researchBudgets(Object.keys(PERSONALITY_METHODOLOGIES), env) // throws on an over-ceiling configuration
  researchModel(env) // throws when a non-default model has no prices configured
  const at = session ?? (await engine.getResearchConsole('summary').catch(() => null))?.lifecycle?.market_session
  if (!at) {
    log.warn('[research_workflows] Alpha Engine session unavailable; skipping the Alpha Engine analysts tonight')
    // Original-source research does not depend on Alpha Engine: it still runs for the exchange session.
    if (!includeOriginalSource || env.ENABLE_ORIGINAL_SOURCE_RESEARCH === 'false') return { status: 'engine_unavailable', runs: [] }
    const originalSource = await runOriginalSourceWorkflows({
      session: getExpectedCompletedExchangeSession(now()), handles, provider: provider ?? getProvider('openai'), prismaClient, engine, env, log
    }).catch(error => ({ status: 'error', reason: error?.message ?? String(error), runs: [] }))
    return { status: 'engine_unavailable', runs: [], originalSource }
  }
  // Alpha Engine grades the expectations that came due before anyone writes, so each analyst
  // reads tonight's grades as evidence. Grading needs no model call and no budget.
  const grading = await syncExpectationGrades({ engine, session: at, prismaClient, log })
    .catch(error => ({ status: 'error', reason: error.message, graded: [] }))
  log.log(`[research_workflows] grades ${at}: ${grading.status}, ${grading.graded.length} recorded${grading.reason ? ` (${grading.reason})` : ''}`)
  const llm = provider ?? getProvider('openai')
  const runs = []
  const originalSourceEnabled = env.ENABLE_ORIGINAL_SOURCE_RESEARCH !== 'false'
  const originalHandles = new Set(originalSourceEnabled ? ['eleanor', 'maya', 'adrian', 'victor', 'claire', 'julian'] : [])
  const pausedLegacyHandles = new Set(originalSourceEnabled ? ['evelyn', 'marcus'] : [])
  // The skeptic runs last, so its challenges can target every thesis written this session.
  const ordered = [...handles].sort((a, b) => (PERSONALITY_METHODOLOGIES[a]?.mentality === 'skeptic') - (PERSONALITY_METHODOLOGIES[b]?.mentality === 'skeptic'))
  for (const handle of ordered) {
    if (originalHandles.has(handle)) continue
    if (pausedLegacyHandles.has(handle)) {
      runs.push({ handle, status: 'paused_discipline_redesign', reason: 'redundant legacy loop paused' })
      log.log(`[research_workflows] ${handle} ${at}: paused_discipline_redesign`)
      continue
    }
    const governor = governorFor ? governorFor(handle, budgets.perAgent[handle])
      : createAiUsageGovernor({ audience: 'research', researchBudgetCents: budgets.perAgent[handle], prismaClient, env })
    const run = await runResearchSession({ handle, session: at, engine, provider: llm, governor, prismaClient, force, env })
    runs.push({ handle, status: run.status, reason: run.reason })
    log.log(`[research_workflows] ${handle} ${at}: ${run.status}${run.reason ? ` (${run.reason})` : ''}`)
  }
  if (!includeOriginalSource) return { status: 'ran', session: at, grading, runs }
  const originalSource = await runOriginalSourceWorkflows({
    session: at,
    handles,
    provider: llm,
    prismaClient,
    engine,
    governorFor: governorFor ? (h) => governorFor(h, budgets.perAgent[h]) : null,
    env,
    log
  }).catch(error => ({ status: 'error', reason: error?.message ?? String(error), runs: [] }))
  for (const h of ordered.filter(x => originalHandles.has(x))) {
    const hRuns = (originalSource.runs ?? []).filter(r => r.handle === h)
    const status = hRuns.some(r => r.status === 'published') ? 'completed' : (hRuns[0]?.status ?? originalSource.status)
    runs.push({ handle: h, status, reason: `original_source (${hRuns.length} evaluated)` })
    log.log(`[research_workflows] ${h} ${at}: ${status} (original_source)`)
  }
  return { status: 'ran', session: at, grading, runs, originalSource }
}
