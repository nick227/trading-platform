import { randomUUID } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { decisionInputs, regimeSnapshotAsOf } from '../evidence/evidenceProvenance.js'

export const EVALUATION_KINDS = Object.freeze({
  SCHEDULED_RULE: 'scheduled_rule',
  SCHEDULED_AI_CLOSE: 'scheduled_ai_close',
  SCHEDULED_AI_OPEN: 'scheduled_ai_open',
})

export const EVALUATION_OUTCOMES = Object.freeze({
  ORDER_ADMITTED: 'order_admitted',
  HOLD: 'hold',
  RULE_NOT_MET: 'rule_not_met',
  BLOCKED_BY_RISK: 'blocked_by_risk',
  NO_SIGNAL: 'no_signal',
  RESEARCH_UNAVAILABLE: 'research_unavailable',
  NO_QUALIFIED_SIGNAL: 'no_qualified_signal',
  SKIPPED_STALE_DATA: 'skipped_stale_data',
  PAUSED: 'paused',
  PROVIDER_DISABLED: 'provider_disabled',
  BUDGET_CAPPED: 'budget_capped',
  ERROR: 'error',
})

const money2 = (n) => Number(n ?? 0).toFixed(2)
const pct2 = (n) => (Number(n ?? 0) * 100).toFixed(2)

/**
 * Formats one legacyRiskChecks item with accurate dollar vs. percentage units.
 */
export function formatRiskCheckDetail(check, settings = {}) {
  if (!check || typeof check !== 'object') return 'Risk policy limit exceeded'
  const cur = Number(check.current)
  const lim = Number(check.limit)
  switch (check.type) {
    case 'position_size': {
      const pctCap = Number(settings?.maxPositionSize)
      const pctLabel = Number.isFinite(pctCap) && pctCap > 0 ? `${Math.round(pctCap * 100)}% cap ` : ''
      return `Position size $${money2(cur)} exceeds ${pctLabel}($${money2(lim)})`
    }
    case 'risk_per_trade':
      return `Risk per trade ${pct2(cur)}% exceeds ${pct2(lim)}% limit`
    case 'daily_loss':
      return `Daily loss $${money2(cur)} exceeds $${money2(lim)} limit`
    case 'drawdown':
      return `Drawdown ${pct2(cur)}% exceeds ${pct2(lim)}% limit`
    case 'leverage_ratio':
      return `Leverage ${cur.toFixed(2)}x exceeds ${lim.toFixed(2)}x limit`
    case 'account_balance':
      return `Account balance $${money2(cur)} below $${money2(lim)} minimum`
    case 'concurrent_trades':
      return `Concurrent trades (${cur}) reached limit (${lim})`
    default:
      return `${check.type || 'risk_check'} failed`
  }
}

/**
 * Builds an accurate, unit-correct plain-language summary of why risk rejected/restricted an order.
 */
export function formatRiskFailureSummary(riskEvaluation, settings = null) {
  const failed = Array.isArray(riskEvaluation?.failedChecks) ? riskEvaluation.failedChecks : []
  const effectiveSettings = settings ?? riskEvaluation?.settings ?? {}
  if (failed.length > 0) {
    return failed.map((c) => formatRiskCheckDetail(c, effectiveSettings)).join('; ')
  }
  const reason = riskEvaluation?.reason
  if (reason === 'execution_moderate' || reason === 'execution_weak') {
    const rawExec = riskEvaluation?.scores?.execution
    const execScore = typeof rawExec === 'object' ? rawExec?.score : rawExec
    const scoreText = Number.isFinite(Number(execScore)) ? ` (${Math.round(Number(execScore))}/100)` : ''
    return `Execution confidence${scoreText} below 75 approval threshold`
  }
  if (reason) return `Blocked by risk policy: ${reason}`
  return 'Blocked by risk policy'
}

function normalizeScope(symbolScope) {
  const s = String(symbolScope ?? 'UNIVERSE').trim().toUpperCase()
  return (s || 'UNIVERSE').slice(0, 64)
}

function normalizeSession(session) {
  return String(session ?? '').trim().slice(0, 10)
}

/**
 * Persists or updates one canonical BotEvaluation record per (botId, evaluationKind, session, symbolScope).
 * Safe no-op when a minimal unit-test prismaClient mock does not define `botEvaluation`.
 */
export async function recordBotEvaluation({
  prismaClient = prisma,
  botId,
  portfolioId,
  session,
  evaluationKind,
  symbolScope = 'UNIVERSE',
  symbolsEvaluated = [],
  outcome,
  reasonCode = null,
  humanSummary,
  details = null,
  executionId = null,
  evaluatedAt = new Date(),
}) {
  if (!prismaClient?.botEvaluation || typeof prismaClient.botEvaluation.upsert !== 'function') {
    return null
  }
  const normSession = normalizeSession(session)
  const normScope = normalizeScope(symbolScope)
  if (!botId || !portfolioId || !normSession || !evaluationKind || !outcome) {
    throw new Error('recordBotEvaluation requires botId, portfolioId, session, evaluationKind, and outcome')
  }
  const symbols = Array.isArray(symbolsEvaluated)
    ? [...new Set(symbolsEvaluated.map((s) => String(s).trim().toUpperCase()).filter(Boolean))]
    : []
  const summary = String(humanSummary || outcome).slice(0, 255)
  const code = reasonCode ? String(reasonCode).slice(0, 96) : null
  // Provenance (P3, additive): the Alpha Engine outputs this kind of evaluation reads, with the as-of in force.
  // Recorded beside the caller's details; it never changes the evaluation.
  let record = details
  const declared = decisionInputs(evaluationKind, {
    session: normSession, regimeAsOf: await regimeSnapshotAsOf(prismaClient).catch(() => null)
  })
  if (declared && (details == null || (typeof details === 'object' && !Array.isArray(details) && !('inputs' in details)))) {
    record = { ...(details ?? {}), inputs: declared }
  }

  return prismaClient.botEvaluation.upsert({
    where: {
      botId_evaluationKind_session_symbolScope: {
        botId,
        evaluationKind,
        session: normSession,
        symbolScope: normScope,
      },
    },
    create: {
      id: `eval_${randomUUID()}`,
      botId,
      portfolioId,
      session: normSession,
      evaluationKind,
      symbolScope: normScope,
      symbolsEvaluated: symbols,
      outcome,
      reasonCode: code,
      humanSummary: summary,
      details: record ?? undefined,
      executionId: executionId ?? null,
      evaluatedAt,
    },
    update: {
      portfolioId,
      symbolsEvaluated: symbols,
      outcome,
      reasonCode: code,
      humanSummary: summary,
      details: record ?? undefined,
      executionId: executionId ?? null,
      evaluatedAt,
    },
  })
}

/**
 * Checks whether a canonical evaluation has already been recorded for (botId, evaluationKind, session, symbolScope).
 */
export async function hasRecordedEvaluation({
  prismaClient = prisma,
  botId,
  evaluationKind,
  session,
  symbolScope = 'UNIVERSE',
  terminalOnly = false,
}) {
  if (!prismaClient?.botEvaluation || typeof prismaClient.botEvaluation.findUnique !== 'function') {
    return false
  }
  const normSession = normalizeSession(session)
  if (!botId || !evaluationKind || !normSession) return false
  const row = await prismaClient.botEvaluation.findUnique({
    where: {
      botId_evaluationKind_session_symbolScope: {
        botId,
        evaluationKind,
        session: normSession,
        symbolScope: normalizeScope(symbolScope),
      },
    },
    select: { id: true, outcome: true },
  })
  return Boolean(row) && (!terminalOnly || ![
    EVALUATION_OUTCOMES.RESEARCH_UNAVAILABLE, EVALUATION_OUTCOMES.SKIPPED_STALE_DATA,
    EVALUATION_OUTCOMES.PROVIDER_DISABLED, EVALUATION_OUTCOMES.ERROR
  ].includes(row.outcome))
}
