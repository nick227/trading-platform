/**
 * One weekday clock for every internal simulated AI bot.
 * 9:50 a.m. ET settles orders already accepted. 6:30 p.m. ET researches enabled bots, with a retry at 8:30 p.m. ET.
 * A failure on one bot is recorded there and does not stop the next bot.
 */
import prisma from '../loaders/prisma.js'
import { engineClient } from '../clients/engine.js'
import { isExchangeTradingDay, getExpectedCompletedExchangeSession } from '../utils/marketCalendar.js'
import { normalizePortfolioEnvironment, PORTFOLIO_ENVIRONMENTS } from '../services/accountDomainService.js'
import { STRATEGY_ID as MOMENTUM_TEMPLATE_ID } from '../services/ai/strategies/catalystMomentumStrategy.js'
import {
  AI_STOCK_TRADER_PLATFORM_BOT_ID,
  AI_STOCK_TRADER_STRATEGY_ID
} from '../services/ai/strategies/aiStockTraderStrategy.js'
import { getOrCreateCanonicalAiBot, PLATFORM_BOT_ID, processPendingAiExecutions } from '../services/ai/aiBotService.js'
import { runAiStrategyDailyJob } from './aiStrategyDailyJob.js'
import { runStockTraderDailyJob } from './aiStockTraderDailyJob.js'
import { runPersonalAiTraderCycle } from '../services/ai/personalAiTraderService.js'
import { recordPipelineStage } from '../services/ai/aiPipelineTracker.js'
import { settleDuePaperOrders } from '../services/paperOrder.js'
import { simulateSyncedPersonalities } from '../services/community/personalitySyncSimulation.js'
import { ensurePlatformAiPersonalities } from '../services/platformFleetService.js'
import {
  EVALUATION_KINDS,
  EVALUATION_OUTCOMES,
  hasRecordedEvaluation,
  recordBotEvaluation
} from '../services/fleet/botEvaluationService.js'

const AI_TEMPLATES = [MOMENTUM_TEMPLATE_ID, AI_STOCK_TRADER_STRATEGY_ID]

export function researchKind(bot) {
  if (bot?.id === PLATFORM_BOT_ID || (bot?.templateId === MOMENTUM_TEMPLATE_ID && bot?.id === PLATFORM_BOT_ID)) return 'momentum'
  if (bot?.id === AI_STOCK_TRADER_PLATFORM_BOT_ID || (typeof bot?.id === 'string' && bot.id.startsWith('bot_platform_ai_'))) return 'flagship'
  if (typeof bot?.id === 'string' && bot.id.startsWith('bot_personal_ai_')) return 'personal'
  return null
}

export function isSchedulableAiBot(bot) {
  if (!bot || bot.deletedAt || !AI_TEMPLATES.includes(bot.templateId)) return false
  if (normalizePortfolioEnvironment(bot.portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) return false
  if (bot.templateId === MOMENTUM_TEMPLATE_ID) return bot.id === PLATFORM_BOT_ID
  return bot.config?.mode === 'paper'
}

function portfolioBlocked(bot) {
  const status = bot.portfolio?.status
  if (!status || status === 'active') return null
  if (status === 'halted_credentials' || status === 'quarantined_drift') return 'halted'
  return 'portfolio_not_active'
}

function byResearchOrder(bots) {
  const rank = { momentum: 0, flagship: 1, personal: 2 }
  return [...bots].sort((a, b) =>
    (rank[researchKind(a)] ?? 9) - (rank[researchKind(b)] ?? 9) || a.id.localeCompare(b.id))
}

async function defaultListBots(prismaClient) {
  await getOrCreateCanonicalAiBot({ prismaClient })
  if (typeof prismaClient.user?.upsert === 'function') {
    await ensurePlatformAiPersonalities({ prismaClient })
  }
  const rows = await prismaClient.bot.findMany({
    where: { deletedAt: null, templateId: { in: AI_TEMPLATES } },
    include: { portfolio: true }
  })
  return rows.filter(isSchedulableAiBot)
}

function researchRan(result) {
  if (!result || result.ok === false || result.skipped === true || result.researchSkipped === true) return false
  return true
}

export async function runAiPaperFleet({
  pass,
  env = process.env,
  now = new Date(),
  prismaClient = prisma,
  engine = engineClient,
  listBots = () => defaultListBots(prismaClient),
  settle = (botId, ctx) => processPendingAiExecutions(botId, ctx),
  researchMomentum = (bot, ctx) => runAiStrategyDailyJob({
    existingBot: bot, now: ctx.now, prismaClient: ctx.prismaClient, engine: ctx.engine
  }),
  researchFlagship = (bot, ctx) => runStockTraderDailyJob({
    env: ctx.env, now: ctx.now, prismaClient: ctx.prismaClient, engine: ctx.engine,
    botLoader: async () => ({ bot, portfolio: bot.portfolio })
  }),
  researchPersonal = (bot, ctx) => runPersonalAiTraderCycle(bot.userId, {
    env: ctx.env, now: ctx.now, prismaClient: ctx.prismaClient, engine: ctx.engine
  }),
  recordFailure = (bot, ctx) => recordPipelineStage({
    botId: bot.id,
    portfolioId: bot.portfolioId,
    session: ctx.session,
    stage: ctx.pass === 'open' ? 'pending_order_execution' : 'ai_research_decision',
    status: 'failed',
    error: ctx.error.message,
    prismaClient: ctx.prismaClient
  }),
  runScheduledResearch = null,
  settlePaperOrders = null,
  simulateSyncs = null
} = {}) {
  if (pass !== 'open' && pass !== 'close') throw new Error('AI fleet pass must be open or close')
  const session = pass === 'open'
    ? now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
    : getExpectedCompletedExchangeSession(now)
  const settleWaiting = settlePaperOrders || (() => settleDuePaperOrders(null, { db: prismaClient, sessionClose: (ticker) => engine.getSessionClose(ticker) }))
  const simulateSources = simulateSyncs || (() => simulateSyncedPersonalities({ session, db: prismaClient, now }))
  const paperOrders = await settleWaiting(session).catch(error => ({ ok: false, error: error.message }))
  if (pass === 'open' && !isExchangeTradingDay(session)) {
    const syncs = await simulateSources(session).catch(error => ({ ok: false, error: error.message }))
    return { ok: true, pass, skipped: true, reason: 'market_closed', session, bots: [], paperOrders, syncs }
  }
  const bots = byResearchOrder((await listBots()).filter(isSchedulableAiBot))
  const results = []
  for (const bot of bots) {
    const outcome = { botId: bot.id, kind: researchKind(bot), settled: false, researched: false }
    const evalKind = pass === 'open' ? EVALUATION_KINDS.SCHEDULED_AI_OPEN : EVALUATION_KINDS.SCHEDULED_AI_CLOSE
    const evalSymbols = Array.isArray(bot.config?.tickers)
      ? bot.config.tickers
      : Array.isArray(bot.config?.universe?.symbols)
        ? bot.config.universe.symbols
        : []
    const recordFleetEval = (fields) => bot.portfolioId
      ? recordBotEvaluation({
          prismaClient,
          botId: bot.id,
          portfolioId: bot.portfolioId,
          session,
          evaluationKind: evalKind,
          symbolScope: 'UNIVERSE',
          symbolsEvaluated: evalSymbols,
          evaluatedAt: now,
          ...fields
        }).catch(() => {})
      : Promise.resolve(null)
    try {
      const block = portfolioBlocked(bot)
      if (block) {
        results.push({ ...outcome, skipped: true, reason: block })
        await recordFleetEval({
          outcome: EVALUATION_OUTCOMES.PAUSED,
          reasonCode: block,
          humanSummary: `Portfolio status is ${block}; scheduled ${pass} skipped`
        })
        continue
      }
      const settleResult = await settle(bot.id, { currentSession: session, prismaClient, engine })
      outcome.settled = true
      if (pass === 'open') {
        const filled = Array.isArray(settleResult?.filledExecutions) ? settleResult.filledExecutions : []
        await recordFleetEval({
          outcome: filled.length > 0 ? EVALUATION_OUTCOMES.ORDER_ADMITTED : EVALUATION_OUTCOMES.HOLD,
          reasonCode: filled.length > 0 ? 'open_orders_settled' : 'open_check_complete',
          humanSummary: filled.length > 0
            ? `Open settlement filled ${filled.length} order(s) for ${session}`
            : `Open settlement check for ${session}: no pending orders`,
          executionId: filled[0]?.id ?? null,
          details: { filledCount: filled.length }
        })
      }
      if (pass === 'close' && bot.enabled === true && outcome.kind) {
        const research = await (outcome.kind === 'momentum' ? researchMomentum
          : outcome.kind === 'flagship' ? researchFlagship
            : researchPersonal)(bot, { env, now, prismaClient, engine })
        outcome.researched = researchRan(research)
        outcome.reason = research?.reason || research?.skipReason || null
        if (research?.reason === 'flagship_not_enabled') {
          await recordFleetEval({
            outcome: EVALUATION_OUTCOMES.PROVIDER_DISABLED,
            reasonCode: 'flagship_not_enabled',
            humanSummary: 'AI Stock Trader requires ENABLE_FLAGSHIP_STOCK_TRADER and ENABLE_AI_PAID_CALLS'
          })
        } else if (bot.portfolioId && !(await hasRecordedEvaluation({
          prismaClient,
          botId: bot.id,
          evaluationKind: evalKind,
          session,
          symbolScope: 'UNIVERSE',
          terminalOnly: true
        }).catch(() => false))) {
          const queued = research?.orders?.queued ?? research?.cycle?.createdExecutions ?? []
          const reasonStr = String(outcome.reason ?? '')
          const detailSuffix = research?.detail ? ` (${research.detail})` : ''
          await recordFleetEval({
            outcome: queued.length > 0
              ? EVALUATION_OUTCOMES.ORDER_ADMITTED
              : research?.skipped
                ? (/budget|quota|limit/i.test(reasonStr)
                    ? EVALUATION_OUTCOMES.BUDGET_CAPPED
                    : /provider|disabled|key|not_enabled|spend_not_ready/i.test(reasonStr)
                      ? EVALUATION_OUTCOMES.PROVIDER_DISABLED
                      : /stale|fresh/i.test(reasonStr)
                        ? EVALUATION_OUTCOMES.SKIPPED_STALE_DATA
                        : /failed|error|in_progress/i.test(reasonStr)
                          ? EVALUATION_OUTCOMES.ERROR
                          : EVALUATION_OUTCOMES.HOLD)
                : EVALUATION_OUTCOMES.HOLD,
            reasonCode: outcome.reason ?? (queued.length > 0 ? 'orders_queued' : 'hold'),
            humanSummary: queued.length > 0
              ? `Close cycle queued ${queued.length} order(s) for ${session}`
              : outcome.reason
                ? `Close cycle (${session}): ${outcome.reason}${detailSuffix}`
                : `Close cycle reviewed universe for ${session}: no orders queued`,
            executionId: queued[0]?.id ?? null
          })
        }
      } else if (pass === 'close' && bot.enabled !== true) {
        outcome.reason = 'paused'
        await recordFleetEval({
          outcome: EVALUATION_OUTCOMES.PAUSED,
          reasonCode: 'bot_paused',
          humanSummary: 'Bot is paused'
        })
      }
      results.push(outcome)
    } catch (error) {
      results.push({ ...outcome, ok: false, error: error.message })
      await recordFleetEval({
        outcome: EVALUATION_OUTCOMES.ERROR,
        reasonCode: 'cycle_error',
        humanSummary: `Scheduled ${pass} pass failed: ${error.message}`,
        details: { error: error.message }
      })
      await recordFailure(bot, { session, pass, error, prismaClient }).catch(() => {})
    }
  }
  let scheduled = null
  if (pass === 'close') {
    const runDue = runScheduledResearch || (async () => {
      const { createScheduleAdmissionService } = await import('../services/community/scheduleAdmission.js')
      return createScheduleAdmissionService({ db: prismaClient, now }).admitDue({ sessionDate: session })
    })
    scheduled = await runDue().catch(error => ({ ok: false, error: error.message, admitted: [] }))
  }
  const syncs = await simulateSources(session).catch(error => ({ ok: false, error: error.message }))
  return { ok: results.every(row => row.ok !== false) && paperOrders?.ok !== false && syncs?.ok !== false, pass, session, bots: results, scheduled, paperOrders, syncs }
}
