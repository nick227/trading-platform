/**
 * Two-pass AI research: model chooses questions, deterministic tools answer,
 * model makes final portfolio judgment. Never grants trade authority.
 *
 * Every provider call is separately reserved and settled by the caller.
 */
import { createDefaultAiResearchTools, AiResearchToolError } from './researchToolGateway.js'
import { toolInstructionLines } from './agentInformationCatalog.js'
import { evidenceManifest, selectivePlanInstructions, validateSelectivePlan } from './analyticalIntelligence.js'
import { buildStockTraderPrompts } from './strategies/stockTraderDecision.js'
import { applyConfigurationBehavior } from './agentConfigurationBehavior.js'

export const STOCK_TRADER_AGENT_REASONING_VERSION = '2.0.0'
export const MAX_AGENT_TOOL_REQUESTS = 3

export function validateResearchPlan(output, allowedTools) {
  const requests = output?.requests
  if (!Array.isArray(requests) || requests.length > MAX_AGENT_TOOL_REQUESTS) {
    throw new Error('Invalid AI research plan or too many tool requests')
  }
  const allowed = new Set(allowedTools)
  const checked = []
  for (const req of requests) {
    if (!req || typeof req !== 'object' || Array.isArray(req) ||
        !allowed.has(req.toolId) || !req.args || typeof req.args !== 'object' ||
        Array.isArray(req.args) || Object.keys(req.args).length > 8) {
      throw new Error('AI research plan includes an unauthorized or malformed tool request')
    }
    checked.push({ toolId: req.toolId, args: req.args })
  }
  return {
    focus: String(output.focus || '').slice(0, 500),
    requests: checked
  }
}

function promptToolResults(results) {
  return results.map(row => {
    if (row.status !== 'ok') return row
    const reference = row.toolId === 'get_stock_metrics' ? [`market:${row.args.symbol}`]
      : row.toolId === 'compare_candidates' ? row.args.symbols.map(s => `market:${s}`)
        : row.toolId === 'get_portfolio_state' ? ['paperPortfolio'] : null
    if (!reference) return row
    const { result, ...trace } = row
    return { ...trace, snapshotReferences: reference }
  })
}

function promptPayload(text) {
  try { return JSON.parse(text) } catch { return { researchContext: text } }
}

function withVoice(prompt, configurationNote) {
  return configurationNote ? `${prompt}\n${configurationNote}` : prompt
}

export function buildAgentResearchPlanPrompts({ snapshot, definition, permittedTools = null, configurationNote = '', methodology = 'evidence_first' }) {
  const tools = permittedTools ?? definition.researchTools
  if (!Array.isArray(tools) || tools.length === 0) throw new Error('AI research tools are unavailable')
  const systemPrompt = selectivePlanInstructions(tools, methodology) + '\nTool arguments:\n' + toolInstructionLines(tools)
  const voiced = withVoice(systemPrompt, configurationNote)
  const userPrompt = JSON.stringify({
    asOfSession: snapshot.asOfSession,
    objective: snapshot.context.objectives?.data,
    market: { shortlist: (snapshot.context.market?.data?.shortlist || []).map(r => ({ symbol: r.symbol, eligible: r.eligible, inUniverse: r.inUniverse })) },
    portfolio: snapshot.context.portfolio?.data,
    risk: snapshot.context.risk?.data,
    ...(snapshot.evidence ? { researchEvidence: evidenceManifest(snapshot.evidence) } : {}),
    ...(snapshot.memory ? { decisionMemory: snapshot.memory } : {})
  })
  return { systemPrompt: voiced, userPrompt }
}

export async function runToolGuidedStockResearch({
  snapshot, definition, invokeModel, engine = null,
  toolRegistry = createDefaultAiResearchTools(),
  permittedTools = null,
  configurationNote = '', methodology = 'evidence_first', evidenceLoader = null, allowedEvidenceSources = [], decisionPrompts = null,
  configuration = null
}) {
  if (definition.researchMode !== 'tool_guided' || definition.maxModelCalls < 2) {
    throw new Error('AI tool-guided research requires an authorized two-call definition')
  }
  const tools = permittedTools ?? definition.researchTools
  const { systemPrompt, userPrompt } = buildAgentResearchPlanPrompts({
    snapshot, definition, permittedTools: tools, configurationNote, methodology
  })
  const planResponse = await invokeModel({
    phase: 'plan', systemPrompt, userPrompt,
    maxTokens: 500
  })
  const plan = validateSelectivePlan(planResponse.structured, tools, methodology)
  plan.requests = applyConfigurationBehavior(configuration, { requests: plan.requests }).requests
  const session = toolRegistry.createSession({
    permittedTools: tools,
    maxCalls: MAX_AGENT_TOOL_REQUESTS,
    maxOutputBytes: 32_000,
    context: {
      asOfSession: snapshot.asOfSession,
      screening: snapshot.context.market.data,
      portfolio: snapshot.context.portfolio.data,
      engine,
      evidence: snapshot.evidence || null, evidenceLoader, allowedEvidenceSources
    }
  })

  const results = []
  for (const request of plan.requests) {
    try {
      const result = await session.execute(request.toolId, request.args)
      results.push({ evidenceId: `tool:${results.length}`, toolId: request.toolId, args: request.args, question: request.question, purpose: request.purpose, status: result?.status === 'unavailable' || result?.available === false ? 'unavailable' : 'ok', result })
    } catch (error) {
      // Model can still make a cautious HOLD after an unavailable read-only tool.
      // A permission or schema violation is never silently excused.
      if (error instanceof AiResearchToolError &&
          ['research_tool_unavailable', 'tool_output_budget_exceeded', 'evidence_source_unavailable'].includes(error.code)) {
        results.push({ toolId: request.toolId, args: request.args, status: 'unavailable', reason: error.code })
        continue
      }
      throw error
    }
  }

  let providerCalls = 1
  let finalDecisionOutput
  let followUpPlan = null
  const completePrompts = decisionPrompts || buildStockTraderPrompts({ ...snapshot, evidence: null }, definition)
  if (definition.maxModelCalls >= 3 && session.getUsage().calls < MAX_AGENT_TOOL_REQUESTS) {
    const evaluation = await invokeModel({ phase: 'follow_up_evaluation', maxTokens: definition.tokenBudget,
      systemPrompt: withVoice(completePrompts.systemPrompt + '\n' + selectivePlanInstructions(tools, methodology) +
        '\nEither return the complete final decision schema with action:"decision", or action:"follow_up" and ONE question-driven request. Tool arguments:\n' + toolInstructionLines(tools), configurationNote),
      userPrompt: JSON.stringify({ originalResearch: promptPayload(completePrompts.userPrompt), investigation: { plan, results: promptToolResults(results) } }) })
    providerCalls += 1
    if (evaluation.structured?.action === 'follow_up') {
      followUpPlan = validateSelectivePlan(evaluation.structured, tools, methodology, 1)
      for (const request of followUpPlan.requests) {
        try {
          const result = await session.execute(request.toolId, request.args)
          results.push({ ...request, evidenceId: `tool:${results.length}`, status: result?.status === 'unavailable' || result?.available === false ? 'unavailable' : 'ok', result, isFollowUp: true })
        } catch (error) {
          if (!(error instanceof AiResearchToolError) || !['research_tool_unavailable','tool_output_budget_exceeded','evidence_source_unavailable'].includes(error.code)) throw error
          results.push({ ...request, status: 'unavailable', reason: error.code, isFollowUp: true })
        }
      }
    } else if (Array.isArray(evaluation.structured?.decisions)) finalDecisionOutput = evaluation
    else throw new Error('Invalid follow-up assessment')
  }
  if (!finalDecisionOutput) {
    const finalPrompts = decisionPrompts || buildStockTraderPrompts({ ...snapshot, evidence: null }, definition)
    // Evidence bodies appear once, only in selected tool results.
    const finalSystemPrompt = finalPrompts.systemPrompt.replace(
      'You do not have live news, external tools, or access to data beyond this research snapshot.',
      'You have access only to this research snapshot and the read-only tool results supplied below.'
    ) + '\nEvaluate the significance of tool evidence. Do not recalculate metrics. Explain evidence conflicts, uncertainties, and why alternatives are rejected.'
    const voicedFinal = withVoice(finalSystemPrompt, configurationNote)
    const finalUserPrompt = JSON.stringify({
      originalResearch: promptPayload(finalPrompts.userPrompt),
      investigation: {
        focus: plan.focus,
        results: promptToolResults(results),
        methodology
      }
    })
    finalDecisionOutput = await invokeModel({
      phase: 'decision',
      systemPrompt: voicedFinal,
      userPrompt: finalUserPrompt,
      maxTokens: definition.tokenBudget
    })
    providerCalls += 1
  }

  return {
    response: finalDecisionOutput,
    investigation: {
      version: STOCK_TRADER_AGENT_REASONING_VERSION,
      plan,
      methodology,
      ...(followUpPlan ? { followUpPlan } : {}),
      results,
      toolTrace: session.getTrace(),
      toolUsage: session.getUsage(),
      providerCalls
    }
  }
}
