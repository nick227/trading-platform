/**
 * Published comparison for flagship, personal, and momentum.
 * One set of assumptions. Stored bundles only. No model call.
 */
import { EvaluationError, makePassiveBenchmark, runAiBotEvaluation } from './aiBotEvaluationLab.js'

export const SIMULATED_COMPARISON_ASSUMPTIONS = {
  initialCapital: 10000,
  feePerOrder: 0,
  slippageBps: 0,
  executionModel: 'next_session_open'
}

const AUDIENCES = new Set(['flagship', 'personal', 'momentum'])

function actionableRows(decision) {
  if (Array.isArray(decision?.actionable)) return decision.actionable
  if (Array.isArray(decision?.selectedDecisions)) return decision.selectedDecisions
  if (Array.isArray(decision?.decisions)) {
    return decision.decisions.filter(row => row.action === 'BUY' || row.action === 'SELL')
  }
  return []
}

function armFromStoredEvents({ id, type, events, sessions }) {
  const dates = new Set(sessions.map(row => row.date))
  const signals = []
  const definitionVersions = []
  for (const event of events || []) {
    const bundle = event?.metadata?.researchBundle
    const decision = bundle?.decision
    if (!decision?.asOfSession || !dates.has(decision.asOfSession)) continue
    if (typeof bundle.definitionVersion !== 'string' || !bundle.definitionVersion) {
      throw new EvaluationError('Stored research bundle is missing a definition version')
    }
    if (!definitionVersions.includes(bundle.definitionVersion)) definitionVersions.push(bundle.definitionVersion)
    const fingerprint = bundle.snapshotFingerprint || bundle.snapshot?.fingerprint
    for (const item of actionableRows(decision)) {
      if (item.action !== 'BUY' && item.action !== 'SELL') continue
      signals.push({
        session: decision.asOfSession,
        evidenceAsOf: decision.asOfSession,
        symbol: item.symbol,
        action: item.action,
        ...(item.action === 'BUY' ? { targetAllocationPct: Number(item.targetAllocationPct) } : {}),
        ...(type === 'ai' ? {
          researchEventId: event.id,
          snapshotFingerprint: fingerprint
        } : {})
      })
    }
  }
  return { id, type, signals, definitionVersions }
}

export function publishSimulatedComparison({
  audience,
  events,
  technicalEvents,
  sessions,
  holdoutStart,
  asOfSession
}) {
  if (!AUDIENCES.has(audience) || !Array.isArray(sessions) || typeof holdoutStart !== 'string' ||
      typeof asOfSession !== 'string') {
    throw new EvaluationError('Invalid simulated comparison')
  }
  if (sessions.some(row => row?.date > asOfSession)) {
    throw new EvaluationError('Future-dated bar')
  }
  const publishedSessions = sessions.filter(row => row.date >= holdoutStart && row.date <= asOfSession)
  const botArm = armFromStoredEvents({
    id: `${audience}_recorded`,
    type: 'ai',
    events,
    sessions: publishedSessions
  })
  const technicalArm = armFromStoredEvents({
    id: 'technical_baseline',
    type: 'deterministic',
    events: audience === 'momentum' ? events : technicalEvents,
    sessions: publishedSessions
  })
  const arms = [makePassiveBenchmark(publishedSessions), technicalArm, botArm]
  const evaluation = runAiBotEvaluation({
    sessions: publishedSessions,
    arms,
    initialCapital: SIMULATED_COMPARISON_ASSUMPTIONS.initialCapital,
    feePerOrder: SIMULATED_COMPARISON_ASSUMPTIONS.feePerOrder,
    slippageBps: SIMULATED_COMPARISON_ASSUMPTIONS.slippageBps,
    datasetLabel: 'simulated_validation'
  })
  const resultFor = id => evaluation.evaluatedArms.find(arm => arm.id === id).result.totalReturnPct
  return {
    label: 'simulated validation',
    audience,
    assumptions: evaluation.assumptions,
    window: {
      start: publishedSessions[0].date,
      end: publishedSessions.at(-1).date,
      sessions: publishedSessions.length
    },
    definitionVersions: botArm.definitionVersions,
    botReturnPct: resultFor(botArm.id),
    marketReturnPct: resultFor('passive_benchmark'),
    technicalReturnPct: resultFor('technical_baseline'),
    heldOutBefore: holdoutStart,
    sessions: publishedSessions,
    arms
  }
}

export function publicSimulatedValidation(comparison) {
  if (!comparison) return null
  return {
    label: comparison.label,
    audience: comparison.audience,
    assumptions: comparison.assumptions,
    window: comparison.window,
    definitionVersions: comparison.definitionVersions,
    botReturnPct: comparison.botReturnPct,
    marketReturnPct: comparison.marketReturnPct,
    technicalReturnPct: comparison.technicalReturnPct
  }
}
