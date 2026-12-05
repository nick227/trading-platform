/**
 * Per-agent research budgets inside the existing aggregate monthly AI ceiling.
 *
 *   AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS  aggregate ceiling shared by every paid AI call (unchanged)
 *   RESEARCH_AGENT_BUDGET_CENTS           default monthly research cap per agent (default 25)
 *   RESEARCH_AGENT_BUDGETS                optional JSON overrides, e.g. {"victor": 40, "marcus": 15}
 *
 * The research caps together may not exceed the aggregate ceiling; a configuration that does is
 * refused (no research runs) rather than silently trimmed. The ceiling itself is still enforced
 * on every call by the usage governor, together with the agent's own cap.
 */
import prisma from '../../loaders/prisma.js'

const DEFAULT_CENTS = 25

const positiveInt = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0)

export class ResearchBudgetConfigError extends Error {
  constructor(message) { super(message); this.name = 'ResearchBudgetConfigError'; this.code = 'RESEARCH_BUDGET_CONFIG' }
}

export function researchBudgets(handles, env = process.env) {
  const ceiling = positiveInt(env.AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS)
  const fallback = env.RESEARCH_AGENT_BUDGET_CENTS == null ? DEFAULT_CENTS : positiveInt(env.RESEARCH_AGENT_BUDGET_CENTS)
  let overrides = {}
  if (env.RESEARCH_AGENT_BUDGETS) {
    try { overrides = JSON.parse(env.RESEARCH_AGENT_BUDGETS) } catch { throw new ResearchBudgetConfigError('RESEARCH_AGENT_BUDGETS is not valid JSON') }
    if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) throw new ResearchBudgetConfigError('RESEARCH_AGENT_BUDGETS must be an object')
  }
  const perAgent = Object.fromEntries(handles.map(h => [h, h in overrides ? positiveInt(overrides[h]) : fallback]))
  const total = Object.values(perAgent).reduce((a, b) => a + b, 0)
  if (!ceiling) throw new ResearchBudgetConfigError('Aggregate AI budget (AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS) is not set')
  if (total > ceiling) throw new ResearchBudgetConfigError(`Research budgets total ${total}¢, above the ${ceiling}¢ monthly ceiling`)
  return { ceilingCents: ceiling, perAgent, totalCents: total }
}

/** Transparent usage for the month: per-agent cap, spent, reserved, sessions, plus the shared ceiling. */
export async function researchUsage(handles, { period = new Date().toISOString().slice(0, 7), env = process.env, prismaClient = prisma } = {}) {
  let budgets = null
  let configError = null
  try { budgets = researchBudgets(handles, env) } catch (e) { configError = e.message }
  const ids = [`platform:${period}`, ...handles.map(h => `research:${h}:${period}`)]
  const buckets = await prismaClient.aiUsageBucket.findMany({ where: { id: { in: ids } } })
  const byId = Object.fromEntries(buckets.map(b => [b.id, b]))
  const calls = await prismaClient.aiUsageCall.findMany({
    where: { period, botId: { in: handles }, jobKey: { startsWith: 'research:' } },
    select: { botId: true, status: true, actualCents: true }
  })
  const agents = Object.fromEntries(handles.map(h => {
    const b = byId[`research:${h}:${period}`]
    const mine = calls.filter(c => c.botId === h)
    return [h, {
      budgetCents: budgets?.perAgent[h] ?? null,
      spentCents: b?.spentCents ?? 0,
      reservedCents: b?.reservedCents ?? 0,
      sessions: mine.filter(c => c.status === 'completed' || c.status === 'uncertain').length,
      failedCalls: mine.filter(c => c.status === 'released').length
    }]
  }))
  const platform = byId[`platform:${period}`]
  return {
    period,
    ceilingCents: (budgets?.ceilingCents ?? positiveInt(env.AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS)) || null,
    platformSpentCents: platform?.spentCents ?? 0,
    researchAllocatedCents: budgets?.totalCents ?? null,
    configError,
    enabled: env.ENABLE_RESEARCH_WORKFLOWS === 'true' && env.ENABLE_AI_PAID_CALLS === 'true',
    agents
  }
}
