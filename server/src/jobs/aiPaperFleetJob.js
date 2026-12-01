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

const AI_TEMPLATES = [MOMENTUM_TEMPLATE_ID, AI_STOCK_TRADER_STRATEGY_ID]

export function researchKind(bot) {
  if (bot?.templateId === MOMENTUM_TEMPLATE_ID) return 'momentum'
  if (bot?.id === AI_STOCK_TRADER_PLATFORM_BOT_ID) return 'flagship'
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
  const [paperOrders, syncs] = await Promise.all([
    settleWaiting(session).catch(error => ({ ok: false, error: error.message })),
    simulateSources(session).catch(error => ({ ok: false, error: error.message }))
  ])
  if (pass === 'open' && !isExchangeTradingDay(session)) {
    return { ok: true, pass, skipped: true, reason: 'market_closed', session, bots: [], paperOrders, syncs }
  }
  const bots = byResearchOrder((await listBots()).filter(isSchedulableAiBot))
  const results = []
  for (const bot of bots) {
    const outcome = { botId: bot.id, kind: researchKind(bot), settled: false, researched: false }
    try {
      const block = portfolioBlocked(bot)
      if (block) {
        results.push({ ...outcome, skipped: true, reason: block })
        continue
      }
      await settle(bot.id, { currentSession: session, prismaClient, engine })
      outcome.settled = true
      if (pass === 'close' && bot.enabled === true && outcome.kind) {
        const research = await (outcome.kind === 'momentum' ? researchMomentum
          : outcome.kind === 'flagship' ? researchFlagship
            : researchPersonal)(bot, { env, now, prismaClient, engine })
        outcome.researched = researchRan(research)
        outcome.reason = research?.reason || research?.skipReason || null
      } else if (pass === 'close' && bot.enabled !== true) {
        outcome.reason = 'paused'
      }
      results.push(outcome)
    } catch (error) {
      results.push({ ...outcome, ok: false, error: error.message })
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
  return { ok: results.every(row => row.ok !== false) && paperOrders?.ok !== false && syncs?.ok !== false, pass, session, bots: results, scheduled, paperOrders, syncs }
}
