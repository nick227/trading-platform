/**
 * At-most-one provider call per unique research input.
 * No order creation: execution is an independent explicit lifecycle stage.
 */
import { createHash, randomUUID } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { getProvider } from './providers/providerRegistry.js'
import { defaultAiBotDefinitionRegistry } from './botDefinitions.js'
import { runToolGuidedStockResearch } from './stockTraderReasoningAgent.js'
import { loadAiDecisionMemory } from './decisionMemory.js'
import { createDefaultStockTraderContextRegistry } from './stockTraderContext.js'
import { createProductionExternalEvidenceRegistry } from './evidence/productionEvidenceFetchers.js'
import { STOCK_TRADER_PROMPT_VERSION, buildStockTraderPrompts, validateStockTraderDecision } from './strategies/stockTraderDecision.js'
import { guardedModelCall, isSpendBlock } from './aiProviderCall.js'
import { spySessionIsFresh } from './aiMarketFreshness.js'
import { buildResearchBundle, storedDecision, storedSnapshot, toolExchangesFromInvestigation } from './researchBundle.js'
import { informationAccessForBot } from './agentConfiguration.js'
import { intelligenceInstructions, latestHypotheses, validateAnalyticalReview } from './analyticalIntelligence.js'
import { configurationInstructions } from './agentPersonality.js'
import { applyConfigurationBehavior } from './agentConfigurationBehavior.js'

export async function runStockTraderResearch({
  bot,
  portfolio,
  screening,
  portfolioSnapshot,
  prismaClient = prisma,
  provider = null,
  providerName = 'openai',
  registry = createDefaultStockTraderContextRegistry(),
  usageGovernor = null,
  engine = null,
  toolRegistry = null,
  memoryLoader = loadAiDecisionMemory,
  externalEvidenceRegistry = null
}) {
  if (!bot?.id || !bot?.portfolioId || !portfolio?.id || portfolio.id !== bot.portfolioId) {
    throw new Error('AI research bot/portfolio identity mismatch')
  }
  if (bot.enabled !== true || bot.config?.mode !== 'paper') {
    throw new Error('AI stock trader must be an enabled paper bot')
  }
  if (!screening?.asOfSession) throw new Error('Screening session missing')
  if (engine?.getDailyBars) {
    const fresh = await spySessionIsFresh(engine, screening.asOfSession)
    if (!fresh.fresh) {
      return { ok: false, skipped: true, reason: 'market_data_not_fresh', lastSession: fresh.lastSession }
    }
  }
  const config = bot.config
  const definition = defaultAiBotDefinitionRegistry.resolveInstance(bot)
  if (providerName !== definition.provider) throw new Error('AI research provider differs from pinned bot definition')
  const decisionMemory = await memoryLoader({ bot, asOfSession: screening.asOfSession, prismaClient, engine })
  const informationAccess = await informationAccessForBot(bot, prismaClient)
  const persona = config?.personality && typeof config.personality === 'object' ? config.personality : null
  const methodology = informationAccess?.methodology || persona?.methodology || 'evidence_first'
  const selectedSources = (informationAccess?.sources || definition.evidenceSources).filter(id => ['news','filings','alpha_engine_forecasts'].includes(id))
  const activeEvidenceRegistry = externalEvidenceRegistry || (selectedSources.length ? createProductionExternalEvidenceRegistry() : null)
  const snapshot = await registry.assemble({
    session: screening.asOfSession,
    input: { screening, portfolio: portfolioSnapshot, config },
    modules: config.research?.contextModules,
    maxBytes: definition.contextByteBudget,
    ...(decisionMemory ? { decisionMemory } : {}),
    ...(definition.researchMode !== 'tool_guided' && selectedSources.length ? {
      evidenceRegistry: activeEvidenceRegistry,
      evidenceSourceIds: selectedSources
    } : {})
  })
  const built = buildStockTraderPrompts(snapshot, definition)
  const model = definition.model
  const personaNote = persona
    ? `Personality: ${persona.name || persona.handle} (@${persona.handle || 'ai'}) — ${persona.mandate || ''}\nStance: aggressiveness ${persona.aggressiveness ?? 5}/10, risk tolerance ${persona.riskTolerance ?? 3}/10.`
    : ''
  const configurationNote = [configurationInstructions(informationAccess), intelligenceInstructions(methodology), personaNote]
    .filter(Boolean)
    .join('\n')
  const systemPrompt = configurationNote ? `${built.systemPrompt}\n${configurationNote}` : built.systemPrompt
  const userPrompt = built.userPrompt
  const fingerprint = createHash('sha256').update(JSON.stringify({
    botId: bot.id, portfolioId: portfolio.id, providerName, model,
    promptVersion: STOCK_TRADER_PROMPT_VERSION,
    definitionVersion: definition.version,
    snapshotFingerprint: snapshot.fingerprint,
    systemPrompt, userPrompt,
    ...(persona ? { personality: persona } : {}),
    ...(config?.configurationVersionId ? {
      configurationVersionId: config.configurationVersionId,
      informationTools: informationAccess.tools
    } : {})
  })).digest('hex')
  // One paid research claim per bot, strategy version and completed market session.
  // Data changes within a session must not create additional paid calls.
  const sessionClaim = createHash('sha256').update(`${bot.id}:${config.strategyVersion}:${screening.asOfSession}`).digest('hex')
  const eventId = `req_stock_${sessionClaim.slice(0, 32)}`
  const cached = await prismaClient.botEvent.findUnique({ where: { id: eventId } })
  if (cached) {
    if (cached.botId !== bot.id || cached.portfolioId !== portfolio.id) {
      throw new Error('AI research cache ownership mismatch')
    }
    if (cached.metadata?.status === 'completed' && cached.metadata?.decision) {
      if (cached.metadata?.fingerprint !== fingerprint) {
        return { ok: false, skipped: true, reason: 'session_already_researched', eventId }
      }
      return {
        ok: true, cached: true, eventId,
        snapshot: storedSnapshot(cached),
        decision: storedDecision(cached)
      }
    }
    return { ok: false, skipped: true,
      reason: cached.metadata?.status === 'failed' ? 'research_failed' : 'research_in_progress',
      // Preserve the original failure; retries must never hide it or spend twice.
      detail: cached.metadata?.status === 'failed' ? cached.metadata.failure : null, eventId }
  }

  if (!usageGovernor) throw new Error('AI usage governor is required before external research')
  if (typeof usageGovernor.assertReady === 'function') {
    try {
      usageGovernor.assertReady()
    } catch (error) {
      return { ok: false, skipped: true, reason: 'ai_spend_not_ready', detail: error.message }
    }
  }

  const token = randomUUID()
  try {
    await prismaClient.botEvent.create({
      data: {
        id: eventId, botId: bot.id, portfolioId: portfolio.id,
        type: 'signal_hold', ruleId: token,
        detail: `Stock trader research claim: ${screening.asOfSession}`,
        metadata: {
          status: 'in_progress', fingerprint, claimedAt: new Date().toISOString()
        }
      }
    })
  } catch {
    // Another caller won the unique claim. Never call the provider twice.
    return { ok: false, skipped: true, reason: 'concurrent_claim', eventId }
  }

  let investigation = null
  const usageCalls = []
  try {
    const client = provider || getProvider(providerName)
    const invokeModel = async ({ phase, systemPrompt: phaseSystemPrompt,
      userPrompt: phaseUserPrompt, maxTokens }) => {
      const jobKey = definition.researchMode === 'tool_guided'
        ? `${fingerprint}:${phase}`
        : fingerprint
      const result = await guardedModelCall({
        governor: usageGovernor,
        botId: bot.id,
        userId: bot.userId,
        cycleId: eventId,
        jobKey,
        model,
        run: () => client.completeStructured({
          systemPrompt: phaseSystemPrompt, userPrompt: phaseUserPrompt,
          model, temperature: 0.2, maxTokens
        })
      })
      usageCalls.push({ phase, model: result.model || model, usage: result.usage || null, inputBytes: Buffer.byteLength(phaseSystemPrompt + phaseUserPrompt, 'utf8') })
      return result
    }

    let response
    if (definition.researchMode === 'tool_guided') {
      const guided = await runToolGuidedStockResearch({
        snapshot, definition: { ...definition, maxModelCalls: Math.min(definition.maxModelCalls, config.research.maxCallsPerCycle) }, engine, methodology,
        allowedEvidenceSources: selectedSources,
        evidenceLoader: activeEvidenceRegistry ? (sourceId, symbol) => activeEvidenceRegistry.assemble({
          sourceIds: [sourceId], asOfSession: snapshot.asOfSession,
          input: { screening: symbol ? { shortlist: [{ symbol }] } : screening, portfolio: symbol ? { positions: [] } : portfolioSnapshot, config }, maxBytes: 12000, maxItems: 8
        }) : null,
        ...(toolRegistry ? { toolRegistry } : {}),
        ...(informationAccess ? { permittedTools: informationAccess.tools } : {}),
        ...(configurationNote ? { configurationNote } : {}),
        configuration: informationAccess,
        invokeModel
      })
      response = guided.response
      investigation = guided.investigation
    } else {
      response = await invokeModel({
        phase: 'decision', systemPrompt, userPrompt,
        maxTokens: definition.tokenBudget
      })
    }
    const decision = validateStockTraderDecision(response.structured, snapshot)
    const boundedDecisions = applyConfigurationBehavior(informationAccess, { decisions: decision.decisions })
    if (boundedDecisions.decisions) {
      decision.decisions = boundedDecisions.decisions
      decision.actionable = boundedDecisions.decisions
        .filter(row => row.action !== 'HOLD')
        .sort((a, b) => b.confidence - a.confidence || a.symbol.localeCompare(b.symbol))
    }
    decision.analyticalReview = validateAnalyticalReview(response.structured.analyticalReview, {
      scope: bot.id, previous: latestHypotheses(decisionMemory?.history),
      evidenceIds: [ ...screening.shortlist.map(r => `market:${r.symbol}`),
        ...(snapshot.evidence?.records || []).map(r => r.id),
        ...(investigation?.results || []).filter(r => r.status === 'ok' && r.result?.status !== 'unavailable').flatMap(r => [r.evidenceId, ...(r.result?.records || []).map(e => e.id)]) ]
    })
    const researchBundle = buildResearchBundle({
      definitionId: definition.id,
      definitionVersion: definition.version,
      promptVersion: STOCK_TRADER_PROMPT_VERSION,
      provider: providerName,
      requestedModel: model,
      returnedModel: response.model || model,
      snapshot,
      toolExchanges: toolExchangesFromInvestigation(investigation),
      decision
    })
    const publish = await prismaClient.botEvent.updateMany({
      where: { id: eventId, ruleId: token },
      data: {
        type: 'decision_made',
        detail: `AI Stock Trader [${snapshot.asOfSession}]: ${decision.actionable.length} proposed trades`,
        metadata: {
          status: 'completed',
          fingerprint,
          strategy: config.strategyId,
          strategyVersion: config.strategyVersion,
          promptVersion: STOCK_TRADER_PROMPT_VERSION,
          definitionVersion: definition.version,
          providerName,
          model: response.model || model,
          usage: response.usage || null,
          snapshot,
          decision,
          usageCalls,
          researchBundle,
          ...(investigation ? { investigation } : {})
        }
      }
    })
    if (publish.count !== 1) throw new Error('Lost AI research claim ownership')
    return { ok: true, cached: false, eventId, snapshot, decision,
      ...(investigation ? { investigation } : {}) }
  } catch (error) {
    if (isSpendBlock(error) && usageCalls.length === 0) {
      await prismaClient.botEvent.deleteMany({ where: { id: eventId, ruleId: token } })
      return { ok: false, skipped: true, reason: 'ai_spend_not_ready', detail: error.message }
    }
    await prismaClient.botEvent.updateMany({
      where: { id: eventId, ruleId: token },
      data: {
        type: 'strategy_error',
        detail: `AI Stock Trader research failed: ${String(error.message).slice(0, 140)}`,
        metadata: {
          status: 'failed', fingerprint, usageCalls,
          failure: String(error.message).slice(0, 500),
          researchBundle: buildResearchBundle({
            definitionId: definition.id,
            definitionVersion: definition.version,
            promptVersion: STOCK_TRADER_PROMPT_VERSION,
            provider: providerName,
            requestedModel: model,
            returnedModel: null,
            snapshot,
            toolExchanges: toolExchangesFromInvestigation(investigation),
            decision: null,
            failure: error.message
          })
        }
      }
    })
    throw error
  }
}
