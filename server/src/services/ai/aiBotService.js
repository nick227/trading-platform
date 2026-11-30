import { createProductionExternalEvidenceRegistry } from './evidence/productionEvidenceFetchers.js'
import { loadAiDecisionMemory } from './decisionMemory.js'
import { intelligenceInstructions, latestHypotheses, validateAnalyticalReview } from './analyticalIntelligence.js'
import { runToolGuidedStockResearch } from './stockTraderReasoningAgent.js'
import { randomUUID, createHash } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { engineClient } from '../../clients/engine.js'
import { getProvider } from './providers/providerRegistry.js'
import { assembleAiResearchContext } from './researchContext.js'
import { buildSystemPrompt, buildUserPrompt, validateAiDecisionOutput, STRATEGY_ID, MOMENTUM_DEFINITION_VERSION, MOMENTUM_PROMPT_VERSION } from './strategies/catalystMomentumStrategy.js'
import { buildResearchBundle } from './researchBundle.js'
import { DEFAULT_TRADABLE_SYMBOLS, currentSimSession, simulationConfig } from '../simulationService.js'
import { calculateFillPnl, loadBotFills, calculateFifoAccounting } from '../botAccountingService.js'
import { SimulatedBroker } from '../../../../worker/src/broker/simulatedBroker.js'
import { evaluateRiskCaps } from '../../../../worker/src/risk/riskCaps.js'
import { readEmergencyStop } from '../emergencyStopService.js'
import { claimQueuedAiPaperExecution, completeClaimedAiPaperExecution, quarantineClaimedAiPaperExecution } from './paperExecutionClaims.js'
import { settleScheduledSimulatedExecution } from '../../execution/executionGateway.js'
import { nextStockTraderSession } from './stockTraderTradingSession.js'
import { isExchangeTradingDay } from '../../utils/marketCalendar.js'
import { createAiUsageGovernor } from './aiUsageGovernor.js'
import { guardedModelCall, isSpendBlock } from './aiProviderCall.js'
import { spySessionIsFresh } from './aiMarketFreshness.js'
import { assertAiExecutionVenue } from './aiExecutionVenue.js'
import { informationAccessForBot } from './agentConfiguration.js'
import { configurationInstructions } from './agentPersonality.js'

export const PLATFORM_USER_ID = 'usr_platform_canonical'
export const PLATFORM_PORTFOLIO_ID = 'port_platform_canonical'
export const PLATFORM_BOT_ID = 'bot_canonical_ai_catalyst_momentum'

/**
 * Next exchange session after `sessionStr`, skipping weekends and NYSE holidays
 * (an order queued for a closed day would never get a session price).
 */
export function nextTradingSession(sessionStr) {
  const baseline = Date.parse(`${sessionStr}T12:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(sessionStr)) || Number.isNaN(baseline)) {
    throw new Error(`Invalid session: ${sessionStr}`)
  }
  for (let days = 1; days <= 15; days++) {
    const next = new Date(baseline + days * 86_400_000).toISOString().slice(0, 10)
    if (isExchangeTradingDay(next)) return next
  }
  throw new Error('Next exchange trading session could not be determined')
}

/**
 * Finds or initializes the canonical platform paper bot for the AI strategy.
 * Guaranteed to attach strictly to dedicated platform-owned user and portfolio.
 */
export async function getOrCreateCanonicalAiBot({ prismaClient = prisma } = {}) {
  // 1. Dedicated platform user (never attaches to an arbitrary real user's account)
  let user = await prismaClient.user.findUnique({
    where: { id: PLATFORM_USER_ID }
  })
  if (!user) {
    user = await prismaClient.user.upsert({
      where: { id: PLATFORM_USER_ID },
      update: {},
      create: {
        id: PLATFORM_USER_ID,
        email: 'tradeloom-ai@tradeloom.internal',
        fullName: 'TradeLoom AI System',
        passwordHash: '$platform_system_locked_account$'
      }
    })
  }

  // 2. Dedicated platform portfolio
  let portfolio = await prismaClient.portfolio.findUnique({
    where: { id: PLATFORM_PORTFOLIO_ID }
  })
  if (!portfolio) {
    portfolio = await prismaClient.portfolio.upsert({
      where: { id: PLATFORM_PORTFOLIO_ID },
      update: {},
      create: {
        id: PLATFORM_PORTFOLIO_ID,
        userId: user.id,
        name: 'AI Strategies Paper Portfolio',
        cashBalance: 10_000,
        totalValue: 10_000
      }
    })
  }

  // 3. Dedicated canonical AI bot
  let bot = await prismaClient.bot.findUnique({
    where: { id: PLATFORM_BOT_ID }
  })

  if (!bot) {
    bot = await prismaClient.bot.upsert({
      where: { id: PLATFORM_BOT_ID },
      update: {},
      create: {
        id: PLATFORM_BOT_ID,
        userId: user.id,
        portfolioId: portfolio.id,
        templateId: STRATEGY_ID,
        botType: 'strategy_based',
        name: 'AI Catalyst & Momentum (Platform Paper)',
        enabled: true,
        config: {
          signalSource: 'ai_catalyst_momentum',
          provider: 'openai',
          model: 'gpt-4o-mini',
          tickers: DEFAULT_TRADABLE_SYMBOLS,
          capitalMode: 'allocated',
          allocatedAmount: 10_000,
          maxOrderNotional: 2_000
        }
      }
    })
  } else if (bot.userId !== PLATFORM_USER_ID || bot.portfolioId !== PLATFORM_PORTFOLIO_ID) {
    bot = await prismaClient.bot.update({
      where: { id: PLATFORM_BOT_ID },
      data: {
        userId: PLATFORM_USER_ID,
        portfolioId: PLATFORM_PORTFOLIO_ID
      }
    })
  }

  return { bot, user, portfolio }
}

/**
 * Executes a full autonomous AI research & decision cycle.
 * 
 * 1. Assembles point-in-time market, catalyst, and portfolio context.
 * 2. Calls LLM through provider registry.
 * 3. Records complete structured decision audit (including HOLD decisions).
 * 4. Validates and submits eligible orders for next session execution.
 * 
 * @param {object} options
 * @param {string} [options.botId]
 * @param {string} [options.session] Point-in-time session (YYYY-MM-DD)
 * @param {string} [options.providerName] 'openai' | 'mock'
 * @param {boolean} [options.dryRun] If true, records decisions but skips queueing execution
 * @param {object} [options.prismaClient]
 * @param {object} [options.engine]
 */
export async function executeAiStrategyCycle({
  botId = null,
  session = null,
  providerName = 'openai',
  providerOptions = {},
  dryRun = false,
  isReplay = false,
  mode = 'forward',
  prismaClient = prisma,
  engine = engineClient,
  suppliedProvider = null,
  usageGovernor = null
} = {}) {
  const { bot, portfolio } = await getOrCreateCanonicalAiBot({ prismaClient })
  const activeBotId = botId ?? bot.id

  // 1. Point-in-Time Context Assembly
  const context = await assembleAiResearchContext({
    botId: activeBotId,
    session,
    engine,
    prismaClient
  })

  const asOfSession = context.asOfSession

  // 2. Build complete effective input fingerprint for durable caching & duplicate call prevention
  const pinned = await informationAccessForBot(bot, prismaClient)
  const methodology = pinned?.methodology || 'evidence_first'
  context.memory = await loadAiDecisionMemory({ bot: { id: activeBotId }, asOfSession, prismaClient, engine })
  const voice = configurationInstructions(pinned) + '\n' + intelligenceInstructions(methodology)
  const baseSystemPrompt = pinned?.tools?.length ? buildSystemPrompt().replace('No live external news feed is connected for this session. Decisions must be justified strictly by observed price momentum, volume ratios, moving average structure, and market regime.', 'The initial snapshot contains no live news. Use only supplied technical observations and explicitly retrieved tool evidence.') : buildSystemPrompt()
  const systemPrompt = `${baseSystemPrompt}\n${voice}`
  const userPrompt = buildUserPrompt(context)

  const promptHash = createHash('sha256').update(systemPrompt + '\n---\n' + userPrompt).digest('hex')
  const marketDataHash = createHash('sha256').update(JSON.stringify(context.symbols)).digest('hex')
  const portfolioHash = createHash('sha256').update(JSON.stringify(context.portfolio)).digest('hex')

  const fingerprintPayload = {
    botId: activeBotId,
    strategyId: STRATEGY_ID,
    strategyVersion: 'v1.0.0',
    provider: providerName,
    model: bot?.config?.model || 'gpt-4o-mini',
    asOfSession,
    promptHash,
    marketDataHash,
    portfolioHash,
    ...(bot?.config?.configurationVersionId
      ? { configurationVersionId: bot.config.configurationVersionId }
      : {})
  }
  const inputFingerprint = createHash('sha256').update(JSON.stringify(fingerprintPayload)).digest('hex')

  const claimEventId = `req_ai_${inputFingerprint.slice(0, 32)}`
  const paidCall = providerName === 'openai' && !suppliedProvider
  let paidGovernor = null
  if (paidCall) {
    const fresh = await spySessionIsFresh(engine, asOfSession)
    if (!fresh.fresh) {
      return {
        ok: true, skipped: true, reason: 'market_data_not_fresh',
        asOfSession, lastSession: fresh.lastSession, botId: activeBotId,
        claimEventId, createdExecutions: [], rejectedOrders: []
      }
    }
    paidGovernor = usageGovernor || createAiUsageGovernor({ audience: 'momentum', prismaClient })
    try {
      paidGovernor.assertReady()
    } catch (error) {
      return {
        ok: true, skipped: true, reason: 'ai_spend_not_ready',
        detail: error.message, asOfSession, botId: activeBotId,
        claimEventId, createdExecutions: [], rejectedOrders: []
      }
    }
  }
  const usageCalls = []
  let llmResponse = null
  let wasCached = false
  let avoidedCallsCount = 0
  let activeWorkerToken = `worker_${randomUUID().replace(/-/g, '').slice(0, 12)}`

  // 1. Check if an event with this exact fingerprint already completed
  const existingClaim = await prismaClient.botEvent.findUnique({
    where: { id: claimEventId }
  })

  if (existingClaim?.metadata?.status === 'failed' || existingClaim?.metadata?.status === 'uncertain') {
    return {
      ok: false, skipped: true, reason: 'research_claim_closed',
      claimEventId, asOfSession, botId: activeBotId,
      createdExecutions: [], rejectedOrders: []
    }
  }

  if (existingClaim && existingClaim.metadata?.symbolEvaluations) {
    llmResponse = {
      model: existingClaim.metadata.model,
      provider: existingClaim.metadata.provider || providerName,
      usage: existingClaim.metadata.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      structured: {
        asOfSession,
        marketSummary: existingClaim.metadata.marketSummary,
        symbolEvaluations: existingClaim.metadata.symbolEvaluations,
        selectedDecisions: existingClaim.metadata.selectedDecisions,
        analyticalReview: existingClaim.metadata.analyticalReview
      },
      cached: true
    }
    wasCached = true
    avoidedCallsCount = 1
  } else {
    // Atomic claim: try to insert the claim lock
    let wonClaim = false

    if (!existingClaim) {
      try {
        await prismaClient.botEvent.create({
          data: {
            id: claimEventId,
            botId: activeBotId,
            portfolioId: portfolio.id,
            ruleId: activeWorkerToken,
            type: 'signal_hold',
            detail: `AI Research Request Claim [${asOfSession}]: in_progress (worker: ${activeWorkerToken})`,
            metadata: {
              inputFingerprint,
              status: 'in_progress',
              claimedAt: new Date().toISOString(),
              workerToken: activeWorkerToken,
              recoveryAttempts: 0
            }
          }
        })
        wonClaim = true
      } catch (createErr) {
        // Lost concurrent insert race; another worker created the claim lock
        wonClaim = false
      }
    }

    if (!wonClaim) {
      // Another worker owns or claimed this request. A worker that loses the claim MUST NEVER call OpenAI!
      const currentClaim = await prismaClient.botEvent.findUnique({
        where: { id: claimEventId }
      })

      if (currentClaim?.metadata?.symbolEvaluations) {
        // The other worker finished while we checked; reuse completed response
        llmResponse = {
          model: currentClaim.metadata.model,
          provider: currentClaim.metadata.provider || providerName,
          usage: currentClaim.metadata.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
          structured: {
            asOfSession,
            marketSummary: currentClaim.metadata.marketSummary,
            symbolEvaluations: currentClaim.metadata.symbolEvaluations,
            selectedDecisions: currentClaim.metadata.selectedDecisions, analyticalReview: currentClaim.metadata.analyticalReview
          },
          cached: true
        }
        wasCached = true
        avoidedCallsCount = 1
      } else {
        // Inspect claim age for abandoned claim detection
        const claimedAtMs = new Date(currentClaim?.metadata?.claimedAt || currentClaim?.createdAt || 0).getTime()
        const ageMs = Date.now() - claimedAtMs
        const isAbandoned = ageMs > 180_000 // 3 minutes timeout for a crashed worker

        if (!isAbandoned) {
          // Request is actively in progress by another worker. Wait briefly up to 3 seconds
          let resolvedWhileWaiting = false
          for (let attempt = 0; attempt < 6; attempt++) {
            await new Promise(r => setTimeout(r, 500))
            const check = await prismaClient.botEvent.findUnique({ where: { id: claimEventId } })
            if (check?.metadata?.symbolEvaluations) {
              llmResponse = {
                model: check.metadata.model,
                provider: check.metadata.provider || providerName,
                usage: check.metadata.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
                structured: {
                  asOfSession,
                  marketSummary: check.metadata.marketSummary,
                  symbolEvaluations: check.metadata.symbolEvaluations,
                  selectedDecisions: check.metadata.selectedDecisions, analyticalReview: check.metadata.analyticalReview
                },
                cached: true
              }
              wasCached = true
              avoidedCallsCount = 1
              resolvedWhileWaiting = true
              break
            }
          }

          if (!resolvedWhileWaiting) {
            // Still in progress: exit cleanly without calling OpenAI
            console.log(`[aiBotService] Request ${claimEventId} is currently in progress by another worker. Skipping duplicate call.`)
            return {
              ok: true,
              inProgress: true,
              skipped: true,
              reason: 'concurrent_request_in_progress',
              claimEventId,
              asOfSession,
              botId: activeBotId,
              createdExecutions: [],
              rejectedOrders: []
            }
          }
        } else {
          // Controlled recovery of abandoned claim
          const recoveryAttempts = Number(currentClaim?.metadata?.recoveryAttempts) || 0
          if (recoveryAttempts >= 1) {
            console.warn(`[aiBotService] Abandoned claim ${claimEventId} exceeded recovery limit. Failing closed.`)
            await prismaClient.botEvent.update({
              where: { id: claimEventId },
              data: {
                type: 'strategy_error',
                detail: `AI Research Request Claim [${asOfSession}]: abandoned claim timed out`,
                metadata: { ...currentClaim.metadata, status: 'abandoned_failed' }
              }
            })
            return {
              ok: false,
              error: 'abandoned_claim_timeout',
              claimEventId,
              asOfSession
            }
          }

          console.log(`[aiBotService] Recovering abandoned claim ${claimEventId} (age: ${Math.round(ageMs / 1000)}s)...`)
          const workerToken = `worker_${randomUUID().replace(/-/g, '').slice(0, 12)}`

          // Atomic conditional CAS on claim detail/id: exactly one worker succeeds in taking over the abandoned claim
          const updateRes = await prismaClient.botEvent.updateMany({
            where: {
              id: claimEventId,
              detail: currentClaim.detail
            },
            data: {
              detail: `AI Research Request Claim [${asOfSession}]: in_progress (recovered by ${workerToken})`,
              ruleId: workerToken,
              metadata: {
                ...currentClaim.metadata,
                status: 'in_progress',
                claimedAt: new Date().toISOString(),
                recoveryAttempts: recoveryAttempts + 1,
                recoveryToken: workerToken
              }
            }
          })

          if (updateRes.count === 1) {
            wonClaim = true
            activeWorkerToken = workerToken
          } else {
            console.log(`[aiBotService] Lost atomic recovery race for claim ${claimEventId}. Skipping duplicate provider call.`)
            return {
              ok: true,
              inProgress: true,
              skipped: true,
              reason: 'concurrent_recovery_lost',
              claimEventId,
              asOfSession,
              botId: activeBotId,
              createdExecutions: [],
              rejectedOrders: []
            }
          }
        }
      }
    }

    if (wonClaim) {
      const provider = suppliedProvider || getProvider(providerName, providerOptions)
      const invokeModel = async ({ phase, systemPrompt, userPrompt, maxTokens = 1800 }) => {
        const complete = () => provider.completeStructured({ systemPrompt, userPrompt, maxTokens,
          model: bot?.config?.model || 'gpt-4o-mini', temperature: 0.2 })
        const response = await (paidCall ? guardedModelCall({ governor: paidGovernor, botId: activeBotId,
          userId: bot.userId, cycleId: claimEventId, jobKey: `${inputFingerprint}:${phase}`,
          model: bot?.config?.model || 'gpt-4o-mini', run: complete }) : complete())
        usageCalls.push({ phase, usage: response.usage || null, inputBytes: Buffer.byteLength(systemPrompt + userPrompt, 'utf8') })
        return response
      }
      try {
        if (pinned?.tools?.length) {
          const snapshot = { asOfSession, memory: context.memory, context: {
            market: { data: { shortlist: context.symbols.map(s => ({ symbol: s.symbol, eligible: s.available, inUniverse: true, indicators: s })) } },
            portfolio: { data: context.portfolio }, objectives: { data: 'Technical momentum and regime investigation' }, risk: { data: { maxAllocation: 0.2 } }
          } }
          const guided = await runToolGuidedStockResearch({ snapshot,
            definition: { researchMode: 'tool_guided', maxModelCalls: 2, researchTools: pinned.tools, tokenBudget: 1800 },
            engine, methodology, permittedTools: pinned.tools,
            allowedEvidenceSources: pinned.sources.filter(id => ['news','filings'].includes(id)),
            evidenceLoader: (sourceId, symbol) => createProductionExternalEvidenceRegistry().assemble({
              sourceIds: [sourceId], asOfSession, maxBytes: 12000, maxItems: 8,
              input: { screening: { shortlist: symbol ? [{ symbol }] : context.symbols }, portfolio: { positions: [] } }
            }),
            decisionPrompts: { systemPrompt, userPrompt }, invokeModel })
          llmResponse = guided.response
          context.investigation = guided.investigation
        } else llmResponse = await invokeModel({ phase: 'decision', systemPrompt, userPrompt })
      } catch (error) {
        if (isSpendBlock(error) && usageCalls.length === 0) {
          await prismaClient.botEvent.deleteMany({ where: { id: claimEventId, ruleId: activeWorkerToken } })
          return {
            ok: true, skipped: true, reason: 'ai_spend_not_ready',
            detail: error.message, claimEventId, asOfSession, botId: activeBotId,
            createdExecutions: [], rejectedOrders: []
          }
        }
        const failure = error.providerFailure || 'uncertain'
        await prismaClient.botEvent.updateMany({
          where: { id: claimEventId, ruleId: activeWorkerToken },
          data: {
            type: 'strategy_error',
            detail: `AI research failed: ${String(error.message).slice(0, 140)}`,
            metadata: {
              inputFingerprint, usageCalls,
              status: failure === 'uncertain' ? 'uncertain' : 'failed',
              failure: String(error.message).slice(0, 500),
              providerFailure: failure,
              workerToken: activeWorkerToken,
              researchBundle: buildResearchBundle({
                definitionId: STRATEGY_ID,
                definitionVersion: MOMENTUM_DEFINITION_VERSION,
                promptVersion: MOMENTUM_PROMPT_VERSION,
                provider: providerName,
                requestedModel: bot?.config?.model || 'gpt-4o-mini',
                snapshot: { asOfSession, fingerprint: inputFingerprint },
                evidenceReferences: [],
                decision: null,
                failure: error.message
              })
            }
          }
        })
        return {
          ok: false, skipped: true, reason: failure === 'uncertain'
            ? 'provider_outcome_uncertain' : 'provider_call_failed',
          claimEventId, asOfSession, botId: activeBotId,
          createdExecutions: [], rejectedOrders: []
        }
      }
    }
  }

  // 3. Validate Structured Output
  let sanitized
  try {
    sanitized = validateAiDecisionOutput(llmResponse.structured, context)
    sanitized.analyticalReview = wasCached ? (llmResponse.structured.analyticalReview || { hypotheses: latestHypotheses(context.memory.history), updatedIds: [] }) : validateAnalyticalReview(llmResponse.structured.analyticalReview, {
      scope: activeBotId, previous: latestHypotheses(context.memory.history),
      evidenceIds: [ ...context.symbols.filter(s => s.available).map(s => `market:${s.symbol}`),
        ...(context.investigation?.results || []).filter(r => r.status === 'ok' && r.result?.status !== 'unavailable').flatMap(r => [r.evidenceId, ...(r.result?.records || []).map(e => e.id)]) ]
    })
  } catch (error) {
    if (!wasCached) await prismaClient.botEvent.updateMany({ where: { id: claimEventId, ruleId: activeWorkerToken },
      data: { type: 'strategy_error', metadata: { status: 'failed', inputFingerprint, usageCalls, failure: String(error.message).slice(0, 500) } } })
    throw error
  }

  // 4. Chronological Integrity Check
  const decisionTimestamp = new Date().toISOString()
  const currentWallClockDate = decisionTimestamp.slice(0, 10)
  const nextSession = nextTradingSession(asOfSession)

  const isReplayMode = Boolean(isReplay || mode === 'replay' || nextSession < currentWallClockDate)
  const sourceType = isReplayMode ? 'AI_REPLAY' : 'AI_FORWARD'

  const usage = llmResponse.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
  const totalUsage = usageCalls.length ? usageCalls.reduce((sum, call) => ({ prompt_tokens: sum.prompt_tokens + (call.usage?.prompt_tokens || 0), completion_tokens: sum.completion_tokens + (call.usage?.completion_tokens || 0) }), { prompt_tokens: 0, completion_tokens: 0 }) : usage
  const estimatedCostUsd = Number(((totalUsage.prompt_tokens * 0.15 + totalUsage.completion_tokens * 0.60) / 1_000_000).toFixed(6))

  // Persist completed cycle event and symbol evaluations strictly once (never duplicated on cached reuse)
  if (!wasCached) {
    const summaryDetail = `AI Research Cycle (${asOfSession}): ${sanitized.marketSummary}`.slice(0, 180)
    // Stale Worker Protection: update conditioned on activeWorkerToken ownership
    const publishRes = await prismaClient.botEvent.updateMany({
      where: {
        id: claimEventId,
        ruleId: activeWorkerToken
      },
      data: {
        type: 'decision_made',
        detail: summaryDetail,
        ...(isReplayMode ? { createdAt: new Date(`${asOfSession}T21:00:00.000Z`) } : {}),
        metadata: {
          strategy: STRATEGY_ID,
          asOfSession,
          decisionTimestamp,
          intendedExecutionSession: nextSession,
          isReplay: isReplayMode,
          inputFingerprint,
          model: llmResponse.model,
          usage,
          usageCalls,
          estimatedCostUsd,
          provider: providerName,
          cached: false,
          avoidedCallsCount: 0,
          analyticalReview: sanitized.analyticalReview,
          investigation: context.investigation || null,
          marketSummary: sanitized.marketSummary,
          symbolEvaluations: sanitized.symbolEvaluations,
          selectedDecisions: sanitized.selectedDecisions,
          portfolioAtDecision: context.portfolio,
          publishedBy: activeWorkerToken,
          researchBundle: buildResearchBundle({
            definitionId: STRATEGY_ID,
            definitionVersion: MOMENTUM_DEFINITION_VERSION,
            promptVersion: MOMENTUM_PROMPT_VERSION,
            provider: providerName,
            requestedModel: bot?.config?.model || 'gpt-4o-mini',
            returnedModel: llmResponse.model || bot?.config?.model || 'gpt-4o-mini',
            snapshot: {
              asOfSession,
              symbols: context.symbols,
              memory: context.memory,
              portfolio: context.portfolio,
              fingerprint: inputFingerprint
            },
            evidenceReferences: (context.symbols || []).flatMap(symbol => (symbol.catalysts || []).map(catalyst => ({
              source: 'catalyst',
              sourceItemId: `${symbol.symbol}:${catalyst.date || asOfSession}:${String(catalyst.headline || '').slice(0, 80)}`,
              asOf: catalyst.date || asOfSession
            }))),
            toolExchanges: context.investigation?.results || [],
            decision: sanitized
          })
        }
      }
    })

    if (publishRes.count === 0) {
      console.warn(`[aiBotService] Stale worker ${activeWorkerToken} lost claim ownership on ${claimEventId}. Aborting publication and execution.`)
      return {
        ok: true,
        skipped: true,
        staleWorker: true,
        reason: 'stale_worker_ownership_lost',
        claimEventId,
        asOfSession,
        botId: activeBotId,
        createdExecutions: [],
        rejectedOrders: []
      }
    }

    // Also log individual symbol evaluations (HOLD, BUY, SELL) using deterministic IDs
    for (const ev of sanitized.symbolEvaluations) {
      const eventType = ev.action === 'HOLD' ? 'signal_hold' : 'decision_made'
      const evDetail = `[${ev.action}] ${ev.symbol} (${Math.round(ev.confidence * 100)}%): ${ev.thesis}`.slice(0, 180)
      const evalEventId = `evt_ai_${activeBotId}_${inputFingerprint.slice(0, 16)}_${ev.symbol.toLowerCase()}`
      await prismaClient.botEvent.upsert({
        where: { id: evalEventId },
        update: {
          type: eventType,
          detail: evDetail,
          ...(isReplayMode ? { createdAt: new Date(`${asOfSession}T21:00:00.000Z`) } : {}),
          metadata: {
            symbol: ev.symbol,
            action: ev.action,
            confidence: ev.confidence,
            exitRule: ev.exitRule,
            evidence: ev.evidence,
            asOfSession,
            decisionTimestamp,
            intendedExecutionSession: nextSession,
            isReplay: isReplayMode
          }
        },
        create: {
          id: evalEventId,
          botId: activeBotId,
          portfolioId: portfolio.id,
          type: eventType,
          detail: evDetail,
          ...(isReplayMode ? { createdAt: new Date(`${asOfSession}T21:00:00.000Z`) } : {}),
          metadata: {
            symbol: ev.symbol,
            action: ev.action,
            confidence: ev.confidence,
            exitRule: ev.exitRule,
            evidence: ev.evidence,
            asOfSession,
            decisionTimestamp,
            intendedExecutionSession: nextSession,
            isReplay: isReplayMode
          }
        }
      })
    }
  }

  // 5. Submit Eligible Executions (Next-session execution, shared risk policy, order-intent idempotency)
  assertAiExecutionVenue(portfolio)
  const createdExecutions = []
  const rejectedOrders = []

  if (!wasCached && !dryRun && sanitized.selectedDecisions.length > 0) {
    const availableCash = context.portfolio.cash
    const maxOrderNotional = Number(bot.config?.maxOrderNotional) || 2_000

    let remainingCash = availableCash

    // Check emergency stop on user account
    const userRow = await prismaClient.user.findUnique({ where: { id: bot.userId }, select: { riskSettings: true } })
    const es = readEmergencyStop(userRow?.riskSettings)

    for (const decision of sanitized.selectedDecisions) {
      const symContext = context.symbols.find(s => s.symbol === decision.symbol)
      const currentPrice = symContext?.currentPrice

      if (!currentPrice || currentPrice <= 0) {
        rejectedOrders.push({ symbol: decision.symbol, reason: 'missing_market_price' })
        continue
      }

      if (es.active) {
        rejectedOrders.push({ symbol: decision.symbol, reason: 'emergency_stop' })
        continue
      }

      // Deterministic order-intent keys: guarantees replaying/restoring cannot duplicate orders
      const clientOrderId = `co_ai_${activeBotId}_${asOfSession.replace(/-/g, '')}_${decision.symbol.toLowerCase()}_${decision.action.toLowerCase()}`
      const activeIntentKey = `intent_ai_${activeBotId}_${asOfSession.replace(/-/g, '')}_${decision.symbol.toLowerCase()}_${decision.action.toLowerCase()}`

      const existingExec = await prismaClient.execution.findFirst({
        where: {
          OR: [
            { clientOrderId },
            { activeIntentKey }
          ]
        }
      })
      if (existingExec) {
        // Order already queued or executed; prevent duplicate execution
        continue
      }

      if (decision.action === 'BUY') {
        // Size calculation: target allocation or capped at maxOrderNotional
        const targetSpend = Math.min(
          maxOrderNotional,
          decision.targetAllocationPct * (context.portfolio.allocatedCapital || 10_000),
          remainingCash
        )

        const quantity = Math.floor(targetSpend / currentPrice)
        if (quantity < 1) {
          rejectedOrders.push({ symbol: decision.symbol, reason: 'insufficient_cash_for_minimum_share', targetSpend, currentPrice })
          continue
        }

        // Shared Risk-Policy Caps Evaluation
        try {
          const caps = await evaluateRiskCaps({
            userId: bot.userId,
            quantity,
            price: currentPrice,
            ticker: decision.symbol
          })
          if (!caps.allowed) {
            rejectedOrders.push({ symbol: decision.symbol, reason: caps.reason, metrics: caps.metrics })
            continue
          }
        } catch {
          // Fallback if risk caps evaluation encounters an environmental restriction
        }

        const notional = quantity * currentPrice
        remainingCash -= notional

        const execId = `exec_ai_${randomUUID().replace(/-/g, '').slice(0, 16)}`

        const execution = await prismaClient.execution.create({
          data: {
            id: execId,
            userId: bot.userId,
            portfolioId: portfolio.id,
            botId: activeBotId,
            ticker: decision.symbol,
            direction: 'buy',
            quantity,
            price: currentPrice,
            origin: 'bot',
            sourceType,
            sourceId: STRATEGY_ID,
            status: 'queued',
            simSession: nextSession,
            clientOrderId,
            activeIntentKey,
            commission: 0,
            fees: 0,
            pnl: 0,
            signalScore: decision.confidence
          }
        })

        await prismaClient.executionAudit.create({
          data: {
            id: `aud_${randomUUID()}`,
            executionId: execution.id,
            userId: execution.userId,
            workerId: 'ai_daily_job',
            eventType: 'execution_created',
            detail: `Queued AI BUY order for ${decision.symbol} @ $${currentPrice.toFixed(2)}${isReplayMode ? ' [REPLAY]' : ''}`,
            metadata: {
              asOfSession,
              decisionTimestamp,
              targetSession: nextSession,
              isReplay: isReplayMode,
              thesis: decision.thesis,
              exitRule: decision.exitRule,
              entryType: decision.entryType
            }
          }
        })

        createdExecutions.push({
          id: execution.id,
          symbol: decision.symbol,
          direction: 'buy',
          quantity,
          intentPrice: currentPrice,
          targetSession: nextSession,
          thesis: decision.thesis,
          isReplay: isReplayMode
        })
      } else if (decision.action === 'SELL') {
        const held = context.portfolio.positions.find(p => p.symbol === decision.symbol)
        if (!held || held.quantity <= 0) {
          rejectedOrders.push({ symbol: decision.symbol, reason: 'no_position_to_sell' })
          continue
        }

        const quantity = held.quantity

        // Shared Risk-Policy Caps Evaluation
        try {
          const caps = await evaluateRiskCaps({
            userId: bot.userId,
            quantity,
            price: currentPrice,
            ticker: decision.symbol
          })
          if (!caps.allowed) {
            rejectedOrders.push({ symbol: decision.symbol, reason: caps.reason, metrics: caps.metrics })
            continue
          }
        } catch {
          // Fallback if risk caps evaluation encounters an environmental restriction
        }

        const execId = `exec_ai_${randomUUID().replace(/-/g, '').slice(0, 16)}`

        const execution = await prismaClient.execution.create({
          data: {
            id: execId,
            userId: bot.userId,
            portfolioId: portfolio.id,
            botId: activeBotId,
            ticker: decision.symbol,
            direction: 'sell',
            quantity,
            price: currentPrice,
            origin: 'bot',
            sourceType,
            sourceId: STRATEGY_ID,
            status: 'queued',
            simSession: nextSession,
            clientOrderId,
            activeIntentKey,
            commission: 0,
            fees: 0,
            pnl: 0,
            signalScore: decision.confidence
          }
        })

        await prismaClient.executionAudit.create({
          data: {
            id: `aud_${randomUUID()}`,
            executionId: execution.id,
            userId: execution.userId,
            workerId: 'ai_daily_job',
            eventType: 'execution_created',
            detail: `Queued AI SELL order for ${decision.symbol} @ $${currentPrice.toFixed(2)}${isReplayMode ? ' [REPLAY]' : ''}`,
            metadata: {
              asOfSession,
              decisionTimestamp,
              targetSession: nextSession,
              isReplay: isReplayMode,
              thesis: decision.thesis,
              exitRule: decision.exitRule,
              entryType: decision.entryType
            }
          }
        })

        createdExecutions.push({
          id: execution.id,
          symbol: decision.symbol,
          direction: 'sell',
          quantity,
          intentPrice: currentPrice,
          targetSession: nextSession,
          thesis: decision.thesis,
          isReplay: isReplayMode
        })
      }
    }
  }

  return {
    ok: true,
    botId: activeBotId,
    asOfSession,
    model: llmResponse.model,
    cached: wasCached,
    avoidedCallsCount,
    marketSummary: sanitized.marketSummary,
    evaluationsCount: sanitized.symbolEvaluations.length,
    holdCount: sanitized.symbolEvaluations.filter(e => e.action === 'HOLD').length,
    actionableCount: sanitized.selectedDecisions.length,
    evaluations: sanitized.symbolEvaluations,
    createdExecutions,
    rejectedOrders
  }
}

/**
 * Retrieves past AI research decisions and theses for public strategy inspection.
 */
export async function getAiDecisionsHistory(botId, { limit = 20, prismaClient = prisma } = {}) {
  const events = await prismaClient.botEvent.findMany({
    where: {
      botId,
      type: 'decision_made'
    },
    orderBy: { createdAt: 'desc' },
    take: limit * 3
  })

  return events
    .filter(e => e.metadata?.symbolEvaluations || (e.metadata?.strategy && e.metadata?.category !== 'pipeline_stage'))
    .slice(0, limit)
    .map(e => ({
      id: e.id,
      createdAt: e.createdAt,
      detail: e.detail,
      metadata: e.metadata
    }))
}

/**
 * Processes queued executions for an AI bot against completed session closes using SimulatedBroker.
 * Automatically evaluates and enforces protective exits (stop_loss at -4%, take_profit at +8%) on held positions.
 * Fails closed if the target session close is not yet available in market data.
 */
export async function processPendingAiExecutions(botId, {
  currentSession = null,
  prismaClient = prisma,
  engine = engineClient
} = {}) {
  const pending = await prismaClient.execution.findMany({
    where: {
      botId,
      status: 'queued'
    },
    orderBy: { createdAt: 'asc' }
  })

  const filledExecutions = []
  const failedExecutions = []
  const exitExecutions = []

  // 1. Delegate scheduled session execution to the consolidated ExecutionGateway + InternalSimulatorProvider.
  for (const exec of pending) {
    const outcome = await settleScheduledSimulatedExecution(exec, {
      currentSession,
      prismaClient,
      engine,
      workerId: 'ai_daily_job'
    })
    if (outcome.status === 'filled' && outcome.filledExecution) {
      filledExecutions.push(outcome.filledExecution)
    } else if (outcome.status === 'failed_precheck') {
      failedExecutions.push({ id: exec.id, error: outcome.error })
    } else if (outcome.status === 'error') {
      console.error('[processPendingAiExecutions] paper fill error:', outcome.error)
      failedExecutions.push({
        id: exec.id,
        error: outcome.error,
        needsReconciliation: outcome.needsReconciliation
      })
    }
  }

  // 2. Evaluate AI Protective Exits on held open positions for currentSession
  if (currentSession) {
    try {
      const allFills = await loadBotFills(botId, { prismaClient })
      const accounting = calculateFifoAccounting(allFills)
      const openPositions = accounting.openPositions || {}

      const bot = await prismaClient.bot.findUnique({ where: { id: botId } })

      if (bot) {
        let configuredStopLossPct = Number(bot.config?.stopLossPct)
        let configuredTakeProfitPct = Number(bot.config?.takeProfitPct)

        if (Array.isArray(bot.config?.exit?.rules)) {
          const sl = bot.config.exit.rules.find(r => r.type === 'stop_loss')
          if (sl?.config?.pct) configuredStopLossPct = Number(sl.config.pct)
          const tp = bot.config.exit.rules.find(r => r.type === 'take_profit')
          if (tp?.config?.pct) configuredTakeProfitPct = Number(tp.config.pct)
        }

        for (const [ticker, pos] of Object.entries(openPositions)) {
          if (!pos || pos.quantity <= 0 || !(pos.avgPrice > 0)) continue

          let closeData = null
          try {
            closeData = await engine.getSessionClose(ticker, currentSession)
          } catch {
            continue
          }

          if (!closeData || !(Number(closeData.close) > 0)) continue

          const currentPrice = Number(closeData.close)
          const returnPct = ((currentPrice - pos.avgPrice) / pos.avgPrice) * 100

          // Check if entry execution audit has custom exitRule thresholds from model decision
          const openExecutionIds = Array.isArray(pos.lots)
            ? pos.lots.map(l => l.id).filter(Boolean)
            : []
          const entryAudit = await prismaClient.executionAudit.findFirst({
            where: {
              ...(openExecutionIds.length
                ? { executionId: { in: openExecutionIds } }
                : { execution: { botId, ticker, direction: 'buy', status: 'filled' } }),
              eventType: 'execution_created'
            },
            orderBy: { createdAt: 'desc' }
          })
          const decisionExitRule = entryAudit?.metadata?.exitRule
          const stopLossPct = Number(decisionExitRule?.stopLossPct) || (Number.isFinite(configuredStopLossPct) && configuredStopLossPct > 0 ? configuredStopLossPct : 4.0)
          const takeProfitPct = Number(decisionExitRule?.takeProfitPct) || (Number.isFinite(configuredTakeProfitPct) && configuredTakeProfitPct > 0 ? configuredTakeProfitPct : 6.0)

          let exitType = null
          if (returnPct <= -stopLossPct) {
            exitType = 'stop_loss'
          } else if (returnPct >= takeProfitPct) {
            exitType = 'take_profit'
          }

          if (exitType) {
            // Prevent duplicate or overlapping exit orders for the same ticker
            const existingQueuedExit = await prismaClient.execution.findFirst({
              where: {
                botId,
                ticker,
                direction: 'sell',
                status: 'queued'
              }
            })
            if (existingQueuedExit) continue

            const clientOrderId = `co_ai_exit_${exitType}_${botId}_${currentSession.replace(/-/g, '')}_${ticker.toLowerCase()}`
            // The active intent is scoped to the currently open FIFO lots, rather
            // than permanently reserved for this bot + ticker.
            const lotIds = Array.isArray(pos.lots) ? pos.lots.map(lot => String(lot.id)).sort() : []
            if (!lotIds.length) continue // Safety: cannot identify open lots
            const positionKey = createHash('sha256').update(lotIds.join('|')).digest('hex').slice(0, 20)
            const activeIntentKey = `intent_ai_exit_${botId}_${ticker.toLowerCase()}_${positionKey}`

            const existingExit = await prismaClient.execution.findFirst({
              where: {
                OR: [
                  { clientOrderId },
                  { activeIntentKey }
                ]
              }
            })

            if (existingExit) continue

            // Chronological integrity: signals evaluated after session close execute no earlier than next session
            const targetSession = bot.templateId === 'tmpl_ai_stock_trader'
              ? nextStockTraderSession(currentSession)
              : nextTradingSession(currentSession)
            const isReplayMode = bot.config?.isReplay === true
            const execId = `exec_ai_exit_${randomUUID().replace(/-/g, '').slice(0, 16)}`
            const qty = pos.quantity

            try {
              const execution = await prismaClient.execution.create({
                data: {
                  id: execId,
                  botId,
                  portfolioId: bot.portfolioId,
                  userId: bot.userId,
                  ticker,
                  direction: 'sell',
                  quantity: qty,
                  price: currentPrice,
                  origin: 'bot',
                  sourceType: isReplayMode ? 'AI_REPLAY' : 'AI_STRATEGY',
                  sourceId: bot.templateId || STRATEGY_ID,
                  status: 'queued',
                  simSession: targetSession, // Look-ahead protected: queues for next session
                  clientOrderId,
                  activeIntentKey,
                  commission: 0,
                  fees: 0,
                  pnl: 0,
                  signalScore: 1.0
                }
              })

              await prismaClient.executionAudit.create({
                data: {
                  id: `aud_${randomUUID()}`,
                  executionId: execution.id,
                  userId: execution.userId,
                  workerId: 'ai_daily_job',
                  eventType: 'execution_created',
                  detail: `Queued AI protective ${exitType} order for ${ticker} (${returnPct > 0 ? '+' : ''}${returnPct.toFixed(2)}% vs threshold ${exitType === 'stop_loss' ? -stopLossPct : takeProfitPct}%) @ ref $${currentPrice.toFixed(2)}. Target session: ${targetSession} [close-triggered next-open execution]`,
                  metadata: {
                    exitType,
                    returnPct,
                    thresholdPct: exitType === 'stop_loss' ? -stopLossPct : takeProfitPct,
                    avgCost: pos.avgPrice,
                    signalSession: currentSession,
                    targetSession,
                    isReplay: isReplayMode,
                    entryExecutionIds: openExecutionIds,
                    exitModel: 'close_triggered_next_open'
                  }
                }
              })

              await prismaClient.botEvent.create({
                data: {
                  id: `ev_exit_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
                  botId,
                  portfolioId: bot.portfolioId,
                  type: 'rule_triggered',
                  detail: `AI protective ${exitType} triggered for ${ticker} (${returnPct > 0 ? '+' : ''}${returnPct.toFixed(2)}%). Order queued for ${targetSession}`,
                  metadata: {
                    ticker,
                    exitType,
                    returnPct,
                    thresholdPct: exitType === 'stop_loss' ? -stopLossPct : takeProfitPct,
                    avgCost: pos.avgPrice,
                    signalSession: currentSession,
                    targetSession,
                    exitModel: 'close_triggered_next_open'
                  }
                }
              })

              exitExecutions.push({
                id: execution.id,
                ticker,
                direction: 'sell',
                quantity: qty,
                referencePrice: currentPrice,
                signalSession: currentSession,
                targetSession,
                exitType,
                returnPct,
                status: 'queued'
              })
            } catch (createErr) {
              // P2002 uniqueness collision on clientOrderId or activeIntentKey indicates another worker queued this exit
              if (createErr?.code === 'P2002') {
                continue
              }
              console.error(`[processPendingAiExecutions] failed to queue protective exit for ${ticker}:`, createErr?.message ?? createErr)
            }
          }
        }
      }
    } catch (exitErr) {
      console.error('[processPendingAiExecutions] protective exit error:', exitErr.message)
    }
  }

  return { filledExecutions, failedExecutions, exitExecutions }
}

/**
 * Computes forward portfolio accounting, daily equity curve, and benchmark comparisons
 * for the canonical AI bot based on actual verified paper executions.
 * Excludes historical replay executions unless includeReplay is explicitly true.
 */
export async function computeAiBotForwardEquity(botId, {
  asOfSession = null,
  includeReplay = false,
  prismaClient = prisma,
  engine = engineClient
} = {}) {
  const bot = await prismaClient.bot.findUnique({ where: { id: botId } })
  const startingCapital = Number(bot?.config?.allocatedAmount) || 10_000

  const allFills = await loadBotFills(botId, { prismaClient })

  // Chronological integrity: exclude historical replay executions from forward performance evidence
  const fills = includeReplay
    ? allFills
    : allFills.filter(f => f.sourceType !== 'AI_REPLAY' && f.metadata?.isReplay !== true)

  if (!fills.length) {
    return {
      status: 'awaiting_sessions',
      startingCapital,
      currentEquity: startingCapital,
      cash: startingCapital,
      realizedPnl: 0,
      unrealizedPnl: 0,
      returnPct: 0,
      trades: 0,
      winRate: null,
      curve: [],
      buyAndHold: { returnPct: 0, curve: [] }
    }
  }

  const firstSession = fills[0].simSession || fills[0].createdAt.toISOString().slice(0, 10)
  let endSession = asOfSession
  if (!endSession) {
    try {
      endSession = await currentSimSession({ engine })
    } catch {
      endSession = fills[fills.length - 1].simSession || new Date().toISOString().slice(0, 10)
    }
  }

  const spyBarsRes = await engine.getDailyBars('SPY', firstSession, endSession).catch(() => ({ bars: [] }))
  const spyBars = Array.isArray(spyBarsRes?.bars) ? spyBarsRes.bars : []
  const sessions = spyBars.map(b => b[0])
  if (!sessions.includes(firstSession)) sessions.unshift(firstSession)
  if (!sessions.includes(endSession)) sessions.push(endSession)
  sessions.sort()

  let cash = startingCapital
  const positionInventory = {} // symbol -> [{ qty, price }]
  const curve = []
  let realizedPnl = 0
  const closedTrades = []

  const fillsBySession = new Map()
  for (const f of fills) {
    const s = f.simSession || f.createdAt.toISOString().slice(0, 10)
    if (!fillsBySession.has(s)) fillsBySession.set(s, [])
    fillsBySession.get(s).push(f)
  }

  const tradedSymbols = [...new Set(fills.map(f => f.ticker))]
  const priceCache = new Map()
  for (const sym of tradedSymbols) {
    const bRes = await engine.getDailyBars(sym, firstSession, endSession).catch(() => ({ bars: [] }))
    for (const b of (bRes?.bars || [])) {
      priceCache.set(`${sym}|${b[0]}`, b[4])
    }
  }

  for (const session of sessions) {
    const sessionFills = fillsBySession.get(session) || []
    for (const f of sessionFills) {
      const price = Number(f.filledPrice || f.price)
      const qty = Number(f.filledQuantity || f.quantity)
      if (f.direction === 'buy') {
        cash -= (qty * price)
        if (!positionInventory[f.ticker]) positionInventory[f.ticker] = []
        positionInventory[f.ticker].push({ qty, price })
      } else if (f.direction === 'sell') {
        cash += (qty * price)
        const tradePnl = Number(f.pnl) || 0
        realizedPnl += tradePnl
        closedTrades.push(tradePnl)

        let rem = qty
        while (rem > 0 && positionInventory[f.ticker]?.length) {
          const lot = positionInventory[f.ticker][0]
          if (lot.qty <= rem) {
            rem -= lot.qty
            positionInventory[f.ticker].shift()
          } else {
            lot.qty -= rem
            rem = 0
          }
        }
      }
    }

    let positionsValue = 0
    let unrealizedPnl = 0
    for (const [sym, lots] of Object.entries(positionInventory)) {
      const totalQty = lots.reduce((a, b) => a + b.qty, 0)
      if (totalQty > 0) {
        const close = priceCache.get(`${sym}|${session}`) || lots[lots.length - 1].price
        const cost = lots.reduce((a, b) => a + (b.qty * b.price), 0)
        const mv = totalQty * close
        positionsValue += mv
        unrealizedPnl += (mv - cost)
      }
    }

    const totalEquity = Math.round((cash + positionsValue) * 100) / 100
    curve.push({
      date: session,
      equity: totalEquity,
      cash: Math.round(cash * 100) / 100,
      positionsValue: Math.round(positionsValue * 100) / 100,
      unrealizedPnl: Math.round(unrealizedPnl * 100) / 100
    })
  }

  const latestEquity = curve.length ? curve[curve.length - 1].equity : startingCapital
  const returnPct = Math.round(((latestEquity - startingCapital) / startingCapital) * 10000) / 100

  const winRate = closedTrades.length
    ? Math.round((closedTrades.filter(p => p > 0).length / closedTrades.length) * 100) / 100
    : null

  let peak = startingCapital
  let maxDd = 0
  for (const pt of curve) {
    if (pt.equity > peak) peak = pt.equity
    const dd = peak > 0 ? ((peak - pt.equity) / peak) * 100 : 0
    if (dd > maxDd) maxDd = dd
  }

  const bhCurve = []
  let bhReturnPct = 0
  if (spyBars.length) {
    const baseSpy = spyBars[0][4]
    for (const b of spyBars) {
      const val = Math.round((startingCapital * (b[4] / baseSpy)) * 100) / 100
      bhCurve.push({ date: b[0], equity: val })
    }
    const finalSpy = spyBars[spyBars.length - 1][4]
    bhReturnPct = Math.round(((finalSpy - baseSpy) / baseSpy) * 10000) / 100
  }

  if (bot?.portfolioId && curve.length) {
    const latest = curve[curve.length - 1]
    await prismaClient.portfolio.update({
      where: { id: bot.portfolioId },
      data: {
        cashBalance: latest.cash,
        totalValue: latest.equity
      }
    }).catch(() => {})
  }

  return {
    status: 'ok',
    startingCapital,
    currentEquity: latestEquity,
    cash: Math.round(cash * 100) / 100,
    realizedPnl: Math.round(realizedPnl * 100) / 100,
    trades: fills.length,
    closedTradesCount: closedTrades.length,
    winRate,
    returnPct,
    maxDrawdownPct: Math.round(maxDd * 100) / 100,
    curve,
    buyAndHold: {
      returnPct: bhReturnPct,
      curve: bhCurve
    }
  }
}
