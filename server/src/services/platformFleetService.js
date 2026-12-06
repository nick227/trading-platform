/**
 * TradeLoom's own paper bot fleet: one platform-owned instance per rule-based strategy.
 *
 * Each strategy gets its own locked system user and simulated portfolio. Positions, exposure
 * and risk limits are scoped per user throughout the engine and risk checks, so a shared owner
 * would let one strategy's holdings block or skew another's. With one owner per strategy, every
 * fill, position and P&L figure is attributable to exactly one published strategy.
 *
 * Bots run the template's published config and rules unchanged, so their recorded history is
 * evidence for the strategy as listed in the catalog.
 */
import prisma from '../loaders/prisma.js'
import { assertValidConfig } from './botConfigService.js'
import { calculateFifoAccounting, loadBotFills } from './botAccountingService.js'
import { PLATFORM_USER_ID, PLATFORM_BOT_ID as PLATFORM_AI_BOT_ID } from './ai/aiBotService.js'
import {
  AI_STOCK_TRADER_DEFAULTS,
  AI_STOCK_TRADER_STRATEGY_ID,
  createAiStockTraderAgentConfig
} from './ai/strategies/aiStockTraderStrategy.js'
import { STRATEGY_ID as CATALYST_STRATEGY_ID } from './ai/strategies/catalystMomentumStrategy.js'
import { AI_PERSONALITY_ROSTER } from './community/personalityRoster.js'
import { ensureStandingObjectives } from './researchLedger/outlook.js'
import { formatRiskFailureSummary } from './fleet/botEvaluationService.js'
import { internalBookCash } from './internalPortfolioCash.js'
import { recordPortfolioCashFlow } from './portfolioAccountingService.js'
import { ACTIVE_EXECUTION_STATUSES } from '../../../worker/src/queues/executionStatus.js'
import { DEFAULT_RISK_SETTINGS, orderNotionalLimit } from '../../../worker/src/risk/riskCore.js'

let cachedDescribeRuntimeSchedule = null
async function describeScheduleFor(bot) {
  if (!cachedDescribeRuntimeSchedule) {
    const mod = await import('./community/personalitySchedule.js')
    cachedDescribeRuntimeSchedule = mod.describeRuntimeSchedule
  }
  return cachedDescribeRuntimeSchedule([bot])
}
import { readEmergencyStop, activateEmergencyStop, clearEmergencyStop } from './emergencyStopService.js'

export const PLATFORM_OPENING_CAPITAL = 100_000

export const PLATFORM_FLEET_TEMPLATE_IDS = [
  'tmpl_momentum_buy',
  'tmpl_dca_accumulator',
  'tmpl_momentum_sell',
  'tmpl_loss_guard',
  'tmpl_spy_trend_filter',
  'tmpl_alpha_research',
  'tmpl_take_profit_rebuy'
]

export const RULE_UNIVERSE_DEFAULTS = Object.freeze({
  tmpl_momentum_buy: ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA'],
  tmpl_dca_accumulator: ['SPY', 'QQQ', 'MSFT', 'AAPL'],
  tmpl_momentum_sell: ['QQQ', 'NVDA', 'META', 'AMZN', 'AAPL'],
  tmpl_loss_guard: ['SPY', 'AAPL', 'MSFT', 'JPM', 'XOM'],
  tmpl_spy_trend_filter: ['SPY', 'QQQ', 'MSFT', 'JPM'],
  tmpl_alpha_research: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'JPM', 'XOM'],
  tmpl_take_profit_rebuy: ['QQQ', 'AAPL', 'MSFT', 'GOOGL', 'META']
})

/**
 * Derives a risk-aligned per-order notional cap for a platform rule template without weakening
 * DEFAULT_RISK_SETTINGS (maxPositionSize = 10%, maxRiskPerTrade = 2%). Unhedged templates without
 * an enabled stop_loss exit rule are capped at 2% of starting capital ($2,000 on $100k).
 */
export function safeFleetMaxOrderNotional(template, startingCash = DEFAULT_STARTING_CASH) {
  const stopRule = Array.isArray(template?.config?.exit?.rules)
    ? template.config.exit.rules.find((r) => r && r.enabled !== false && r.type === 'stop_loss' && Number(r.config?.pct) > 0)
    : null
  const stopPct = stopRule ? Math.min(1, Number(stopRule.config.pct) / 100) : 1
  // The same rule order sizing uses at run time (riskCore.orderNotionalLimit).
  const riskPerTradeCap = Math.floor(orderNotionalLimit({ equity: startingCash, settings: DEFAULT_RISK_SETTINGS, stopLossPct: stopPct }).notional)
  const rawMaxNotional = Number(template?.config?.maxOrderNotional)
  return Number.isFinite(rawMaxNotional) && rawMaxNotional > 0
    ? Math.min(rawMaxNotional, riskPerTradeCap)
    : riskPerTradeCap
}

const LOCKED_PASSWORD = '$platform_system_locked_account$'
const DEFAULT_STARTING_CASH = PLATFORM_OPENING_CAPITAL

const slugOf = (templateId) => String(templateId).replace(/^tmpl_/, '')

/** Names copied onto fleet rows before the catalog rename. A user-edited name is not in this list. */
const LEGACY_FLEET_NAMES = Object.freeze({
  tmpl_momentum_buy: 'Momentum Buy',
  tmpl_dca_accumulator: 'DCA Accumulator',
  tmpl_momentum_sell: 'Momentum Exit',
  tmpl_loss_guard: 'Loss Guard',
  tmpl_spy_trend_filter: 'SPY Trend Filter',
})

/** Deterministic ids, so provisioning is idempotent and the bots are addressable by strategy. */
export function platformFleetIds(templateId) {
  const slug = slugOf(templateId)
  return {
    userId: `usr_platform_${slug}`,
    portfolioId: `port_platform_${slug}`,
    botId: `bot_platform_${slug}`,
    email: `fleet-${slug.replace(/_/g, '-')}@tradeloom.internal`
  }
}

/** True for every TradeLoom-owned account (the AI canonical user and the rule-strategy fleet). */
export function isPlatformUserId(userId) {
  return typeof userId === 'string' && (userId === PLATFORM_USER_ID || userId.startsWith('usr_platform_'))
}

/** Every platform-owned account that exists: AI personalities plus the rule-strategy fleet. */
export async function listPlatformUsers({ prismaClient = prisma } = {}) {
  return prismaClient.user.findMany({
    where: { id: { startsWith: 'usr_platform_' } },
    select: { id: true, riskSettings: true }
  })
}

/** Fleet-wide emergency stop state: active when any platform account is stopped. */
export async function getPlatformEmergencyStop({ prismaClient = prisma } = {}) {
  const users = await listPlatformUsers({ prismaClient })
  const states = users.map((u) => ({ userId: u.id, ...readEmergencyStop(u.riskSettings) }))
  const active = states.filter((s) => s.active)
  const first = active.sort((a, b) => String(a.activatedAt).localeCompare(String(b.activatedAt)))[0]
  return {
    active: active.length > 0,
    activatedAt: first?.activatedAt ?? null,
    reason: first?.reason ?? null,
    scope: 'platform',
    accounts: states.length,
    accountsStopped: active.length,
    partial: active.length > 0 && active.length < states.length
  }
}

/**
 * Activates or clears the emergency stop on every platform account at once. Activation pauses
 * every platform bot and requests cancellation of its active orders; clearing never resumes bots.
 */
export async function setPlatformEmergencyStop(active, reason, { prismaClient = prisma, now = new Date() } = {}) {
  const users = await listPlatformUsers({ prismaClient })
  const perAccount = []
  for (const u of users) {
    const r = active
      ? await activateEmergencyStop(u.id, reason, { prismaClient, now })
      : await clearEmergencyStop(u.id, { prismaClient, now })
    perAccount.push({ userId: u.id, ...r })
  }
  return {
    active,
    scope: 'platform',
    accounts: perAccount.length,
    activatedAt: active ? (perAccount.map((r) => r.activatedAt).filter(Boolean).sort()[0] ?? now.toISOString()) : null,
    botsPaused: perAccount.reduce((n, r) => n + (r.botsPaused ?? 0), 0),
    cancellationsRequested: perAccount.reduce((n, r) => n + (r.cancellationsRequested ?? 0), 0),
    botsResumed: 0,
    perAccount
  }
}

/**
 * Provisions independent system users, $100k internal_sim portfolios, and bots for all
 * eight AI personalities. Never overwrites existing bots, fills, balances, or pause states.
 */
export async function ensurePlatformAiPersonalities({ prismaClient = prisma, log = console, platformStop = null } = {}) {
  const stop = platformStop ?? (await getPlatformEmergencyStop({ prismaClient }))
  const results = []

  if (typeof prismaClient.botTemplate?.upsert === 'function') {
    await prismaClient.botTemplate.upsert({
      where: { id: AI_STOCK_TRADER_STRATEGY_ID },
      update: {},
      create: {
        id: AI_STOCK_TRADER_STRATEGY_ID,
        name: 'AI Stock Trader',
        description: 'AI-powered stock discovery and autonomous simulated portfolio decisions.',
        botType: 'strategy_based',
        config: createAiStockTraderAgentConfig({ allocatedAmount: PLATFORM_OPENING_CAPITAL }),
        rules: [],
        tags: ['ai', 'stock-trader', 'paper']
      }
    })
    await prismaClient.botTemplate.upsert({
      where: { id: CATALYST_STRATEGY_ID },
      update: {},
      create: {
        id: CATALYST_STRATEGY_ID,
        name: 'AI Momentum & Technical Breakout',
        description: 'Autonomous AI research across catalyst momentum and technical breakouts.',
        botType: 'strategy_based',
        config: {
          signalSource: 'ai_catalyst_momentum',
          provider: 'openai',
          model: 'gpt-4o-mini',
          tickers: [...AI_STOCK_TRADER_DEFAULTS.universe.symbols],
          capitalMode: 'allocated',
          allocatedAmount: PLATFORM_OPENING_CAPITAL,
          maxOrderNotional: 2_000
        },
        rules: [{ name: 'Market Hours', type: 'market_hours', config: { allowPremarket: false, allowAfterHours: false } }],
        tags: ['ai', 'momentum', 'paper']
      }
    })
  }

  for (const p of AI_PERSONALITY_ROSTER) {
    try {
      const existing = await prismaClient.bot.findUnique({ where: { id: p.botId } })
      if (existing) {
        results.push({
          handle: p.handle,
          botId: p.botId,
          userId: existing.userId,
          portfolioId: existing.portfolioId,
          status: 'exists',
          enabled: existing.enabled
        })
        continue
      }

      const personalityMeta = {
        handle: p.handle,
        name: p.name,
        mandate: p.mandate,
        methodology: p.methodologyKey,
        aggressiveness: p.aggressiveness,
        riskTolerance: p.riskTolerance,
        cadence: p.cadence
      }

      const config = p.botId === PLATFORM_AI_BOT_ID
        ? {
            signalSource: 'ai_catalyst_momentum',
            provider: 'openai',
            model: 'gpt-4o-mini',
            tickers: [...p.symbols],
            capitalMode: 'allocated',
            allocatedAmount: PLATFORM_OPENING_CAPITAL,
            maxOrderNotional: 2_000,
            personality: personalityMeta
          }
        : createAiStockTraderAgentConfig({
            objective: p.objective,
            universe: { type: 'curated', symbols: [...p.symbols] },
            research: { cadence: p.cadence },
            allocatedAmount: PLATFORM_OPENING_CAPITAL,
            personality: personalityMeta
          })

      const botName = p.botId === PLATFORM_AI_BOT_ID
        ? 'AI Catalyst & Momentum (Platform Paper)'
        : p.botId === 'bot_platform_ai_stock_trader_v1'
          ? 'AI Stock Trader (Platform Paper)'
          : `${p.name} · AI Paper`

      const portfolioName = p.botId === PLATFORM_AI_BOT_ID
        ? 'AI Strategies Paper Portfolio'
        : p.botId === 'bot_platform_ai_stock_trader_v1'
          ? 'AI Stock Trader (Platform Paper)'
          : `${p.name} · TradeLoom AI paper`

      await prismaClient.$transaction(async (tx) => {
        await tx.user.upsert({
          where: { id: p.userId },
          update: {},
          create: {
            id: p.userId,
            email: `ai-${p.handle}@tradeloom.internal`,
            fullName: `TradeLoom AI · ${p.name}`,
            passwordHash: LOCKED_PASSWORD,
            ...(stop.active
              ? { riskSettings: { emergencyStop: { active: true, activatedAt: stop.activatedAt, reason: stop.reason } } }
              : {})
          }
        })
        await tx.portfolio.upsert({
          where: { id: p.portfolioId },
          update: {},
          create: {
            id: p.portfolioId,
            userId: p.userId,
            name: portfolioName,
            accountKind: 'platform_strategy',
            environment: 'internal_sim',
            status: 'active',
            cashBalance: PLATFORM_OPENING_CAPITAL,
            totalValue: PLATFORM_OPENING_CAPITAL
          }
        })
        await tx.bot.create({
          data: {
            id: p.botId,
            userId: p.userId,
            portfolioId: p.portfolioId,
            templateId: p.templateId,
            botType: 'strategy_based',
            name: botName,
            enabled: !stop.active,
            config
          }
        })
        await tx.botEvent.create({
          data: {
            id: `evt_platform_ai_start_${p.handle}`,
            botId: p.botId,
            portfolioId: p.portfolioId,
            type: stop.active ? 'bot_paused' : 'bot_resumed',
            detail: stop.active
              ? `TradeLoom AI personality ${p.name} created paused (platform emergency stop)`
              : `TradeLoom AI personality ${p.name} provisioned`,
            metadata: { platformFleet: true, handle: p.handle, startingCash: PLATFORM_OPENING_CAPITAL, symbols: p.symbols }
          }
        })
      })

      results.push({
        handle: p.handle,
        botId: p.botId,
        userId: p.userId,
        portfolioId: p.portfolioId,
        status: 'created',
        startingCash: PLATFORM_OPENING_CAPITAL,
        enabled: !stop.active
      })
    } catch (err) {
      log.error?.(`[platform_fleet] AI personality ${p.handle} provisioning failed: ${err?.message ?? err}`)
      results.push({ handle: p.handle, botId: p.botId, status: 'error', error: err?.message ?? String(err) })
    }
  }
  // Standing research objectives from each published methodology (idempotent, research-only).
  if (typeof prismaClient.researchLedgerEntry?.findUnique === 'function') {
    try {
      await ensureStandingObjectives({ prismaClient, log })
    } catch (err) {
      log.error?.(`[platform_fleet] standing research objectives failed: ${err?.message ?? err}`)
    }
  }
  return results
}

/**
 * Creates any missing fleet member across every published rule-based strategy (and all 8 AI
 * personalities when includeAiPersonalities=true). Never modifies an existing bot or portfolio.
 */
/**
 * Fleet members created before platform opening capital and curated universes (Nov 29) kept their
 * first funding ($5k/$10k), SPY only and an order cap derived for $100k. A member that has never
 * traded is brought to what provisioning creates today, without rewriting anything recorded:
 * the top-up is an appended external_deposit cash entry (idempotent per portfolio), and the config
 * change is logged as a bot event. Risk settings are untouched; members with any order keep theirs.
 */
/** Cash of a fleet paper account: opening cash plus appended cash entries, less what its fills spent (cost basis). */
export async function fleetBookCash(portfolio, accounting, prismaClient = prisma) {
  const book = await internalBookCash(portfolio, prismaClient)
  if (!accounting?.hasFills) return book
  return Math.round((book + Number(accounting.realizedPnlNetOfFees ?? 0) - Number(accounting.capitalInUse ?? 0)) * 100) / 100
}

export const OPENING_CAPITAL_ALIGNMENT_ID = (portfolioId) => `platform_fleet_opening_capital_v1:${portfolioId}`

async function alignLegacyFleetMember({ prismaClient, template, bot, portfolioId }) {
  if (typeof prismaClient.portfolioCashEntry?.create !== 'function') return null
  const portfolio = await prismaClient.portfolio.findUnique({ where: { id: portfolioId } })
  if (!portfolio || portfolio.environment !== 'internal_sim') return null
  const orders = await prismaClient.execution.count({ where: { portfolioId } })
  if (orders > 0) return null
  const bookCash = await internalBookCash(portfolio, prismaClient)
  const topUp = Math.round((PLATFORM_OPENING_CAPITAL - bookCash) * 100) / 100
  const curated = RULE_UNIVERSE_DEFAULTS[template.id]
  const config = {
    ...(bot.config ?? {}),
    ...(curated ? { tickers: [...curated] } : {}),
    allocatedAmount: PLATFORM_OPENING_CAPITAL,
    maxOrderNotional: safeFleetMaxOrderNotional(template, PLATFORM_OPENING_CAPITAL)
  }
  const before = bot.config ?? {}
  const changed = topUp > 0 || ['tickers', 'allocatedAmount', 'maxOrderNotional'].some((k) => JSON.stringify(before[k]) !== JSON.stringify(config[k]))
  if (!changed) return null
  assertValidConfig(config)
  await prismaClient.$transaction(async (tx) => {
    if (topUp > 0) {
      await recordPortfolioCashFlow({
        prismaClient: tx, portfolioId, userId: portfolio.userId, entryType: 'external_deposit', amount: topUp,
        externalActivityId: OPENING_CAPITAL_ALIGNMENT_ID(portfolioId),
        metadata: { platformFleet: true, reason: 'align_opening_capital', fromCash: bookCash, toCash: PLATFORM_OPENING_CAPITAL }
      })
    }
    await tx.bot.update({ where: { id: bot.id }, data: { config } })
    await tx.botEvent.create({
      data: {
        id: `evt_platform_align_${slugOf(template.id)}`,
        botId: bot.id,
        portfolioId,
        type: 'config_updated',
        detail: `Paper account aligned with platform opening capital: $${bookCash.toFixed(0)} to $${PLATFORM_OPENING_CAPITAL.toFixed(0)} before its first trade`,
        metadata: { platformFleet: true, reason: 'align_opening_capital', topUp,
          before: { tickers: before.tickers ?? null, allocatedAmount: before.allocatedAmount ?? null, maxOrderNotional: before.maxOrderNotional ?? null },
          after: { tickers: config.tickers ?? null, allocatedAmount: config.allocatedAmount, maxOrderNotional: config.maxOrderNotional } }
      }
    })
  })
  return { topUp, tickers: config.tickers ?? null, maxOrderNotional: config.maxOrderNotional }
}

export async function ensurePlatformFleet({ prismaClient = prisma, log = console, includeAiPersonalities = true } = {}) {
  const results = []
  // While the platform is emergency-stopped, new members start stopped and paused too.
  const platformStop = await getPlatformEmergencyStop({ prismaClient })
  const discoveredTemplates = typeof prismaClient.botTemplate?.findMany === 'function'
    ? await prismaClient.botTemplate.findMany({ where: { botType: 'rule_based' }, orderBy: { id: 'asc' }, select: { id: true } })
    : []
  const templateIds = [...new Set([...PLATFORM_FLEET_TEMPLATE_IDS, ...discoveredTemplates.map((t) => t.id)])]

  for (const templateId of templateIds) {
    const ids = platformFleetIds(templateId)
    try {
      const template = await prismaClient.botTemplate.findUnique({ where: { id: templateId } })
      if (!template) {
        results.push({ templateId, status: 'template_missing' })
        continue
      }
      if (template.botType !== 'rule_based') {
        results.push({ templateId, status: 'not_rule_based' })
        continue
      }
      const existing = await prismaClient.bot.findUnique({ where: { id: ids.botId } })
      if (existing) {
        const legacy = LEGACY_FLEET_NAMES[templateId]
        const legacyBotName = legacy ? `${legacy} (TradeLoom paper)` : null
        if (legacyBotName && existing.name === legacyBotName) {
          await prismaClient.bot.update({ where: { id: ids.botId }, data: { name: `${template.name} (TradeLoom paper)` } })
          await prismaClient.portfolio.update({
            where: { id: ids.portfolioId },
            data: { name: `${template.name} · TradeLoom paper` },
          })
        }
        const aligned = await alignLegacyFleetMember({ prismaClient, template, bot: existing, portfolioId: ids.portfolioId })
        results.push({ templateId, botId: ids.botId, status: 'exists', enabled: existing.enabled, ...(aligned ? { aligned } : {}) })
        continue
      }

      const curatedTickers = RULE_UNIVERSE_DEFAULTS[templateId]
      const config = {
        ...(template.config ?? {}),
        ...(curatedTickers ? { tickers: [...curatedTickers] } : {}),
        allocatedAmount: DEFAULT_STARTING_CASH,
        maxOrderNotional: safeFleetMaxOrderNotional(template, DEFAULT_STARTING_CASH)
      }
      assertValidConfig(config)
      const startingCash = DEFAULT_STARTING_CASH
      const rules = Array.isArray(template.rules) ? template.rules : []

      await prismaClient.$transaction(async (tx) => {
        await tx.user.upsert({
          where: { id: ids.userId },
          update: {},
          create: {
            id: ids.userId,
            email: ids.email,
            fullName: `TradeLoom Strategy · ${template.name}`,
            passwordHash: LOCKED_PASSWORD,
            ...(platformStop.active
              ? { riskSettings: { emergencyStop: { active: true, activatedAt: platformStop.activatedAt, reason: platformStop.reason } } }
              : {})
          }
        })
        await tx.portfolio.upsert({
          where: { id: ids.portfolioId },
          update: {},
          create: {
            id: ids.portfolioId,
            userId: ids.userId,
            name: `${template.name} · TradeLoom paper`,
            accountKind: 'platform_strategy',
            environment: 'internal_sim',
            status: 'active',
            cashBalance: startingCash,
            totalValue: startingCash
          }
        })
        await tx.bot.create({
          data: {
            id: ids.botId,
            userId: ids.userId,
            portfolioId: ids.portfolioId,
            templateId: template.id,
            botType: 'rule_based',
            name: `${template.name} (TradeLoom paper)`,
            enabled: !platformStop.active,
            config
          }
        })
        for (const [i, r] of rules.entries()) {
          await tx.botRule.create({
            data: {
              id: `rule_platform_${slugOf(templateId)}_${i}`,
              botId: ids.botId,
              name: r.name ?? r.type,
              type: r.type,
              config: r.config ?? {},
              enabled: r.enabled ?? true
            }
          })
        }
        await tx.botEvent.create({
          data: {
            id: `evt_platform_start_${slugOf(templateId)}`,
            botId: ids.botId,
            portfolioId: ids.portfolioId,
            type: platformStop.active ? 'bot_paused' : 'bot_resumed',
            detail: platformStop.active
              ? `TradeLoom paper bot created paused (platform emergency stop) for ${template.name}`
              : `TradeLoom paper bot started for ${template.name}`,
            metadata: { platformFleet: true, templateId, startingCash, rules: rules.length }
          }
        })
      })
      results.push({ templateId, botId: ids.botId, status: 'created', startingCash, enabled: !platformStop.active })
    } catch (err) {
      log.error?.(`[platform_fleet] ${templateId} provisioning failed: ${err?.message ?? err}`)
      results.push({ templateId, botId: ids.botId, status: 'error', error: err?.message ?? String(err) })
    }
  }
  if (includeAiPersonalities) {
    await ensurePlatformAiPersonalities({ prismaClient, log, platformStop })
  }
  return results
}

// A risk check that could not run is an operational failure, not a risk decision.
const ERROR_EVENT_TYPES = ['error_occurred', 'strategy_error', 'risk_evaluation_failed']

/**
 * Operational health of every platform paper bot: whether it is enabled, evaluating, filling,
 * and what last went wrong. Positions are shown at cost; marking to market belongs to the
 * public performance read.
 */
/**
 * One operational state per bot, most severe first:
 * stopped (emergency stop) · paused · failed (an error newer than its last evaluation)
 * · blocked (last check held by risk) · waiting (last check: rules not met / no signal) · active.
 */
export function fleetStateOf({ bot, stop, lastEvaluation, lastError }) {
  if (stop?.active) return { state: 'stopped', reason: stop.reason ?? 'emergency_stop' }
  if (!bot.enabled) return { state: 'paused', reason: null }
  if (lastError && (!lastEvaluation || new Date(lastError.createdAt) > new Date(lastEvaluation.createdAt))) {
    return { state: 'failed', reason: lastError.detail ?? null }
  }
  const why = lastEvaluation?.metadata?.reason ?? lastEvaluation?.metadata?.riskDecision?.reason ?? null
  if (lastEvaluation?.type === 'execution_blocked_by_risk') return { state: 'blocked', reason: why }
  if (lastEvaluation?.type === 'execution_skipped' || lastEvaluation?.type === 'rule_triggered') return { state: 'waiting', reason: why ?? lastEvaluation.detail }
  return { state: 'active', reason: null }
}

export async function getPlatformFleetHealth({ prismaClient = prisma } = {}) {
  const bots = await prismaClient.bot.findMany({
    where: { userId: { startsWith: 'usr_platform_' }, deletedAt: null },
    orderBy: { createdAt: 'asc' }
  })
  return Promise.all(bots.map(async (bot) => {
    const [portfolio, owner, lastEvaluation, lastError, lastFill, pending, statusCounts, fills, recentExecutions, linkedProfile, recentEvaluations] = await Promise.all([
      prismaClient.portfolio.findUnique({ where: { id: bot.portfolioId } }),
      prismaClient.user.findUnique({ where: { id: bot.userId }, select: { riskSettings: true } }),
      prismaClient.botEvent.findFirst({
        where: { botId: bot.id, type: { notIn: ['bot_paused', 'bot_resumed', 'bot_stopped', 'config_updated', ...ERROR_EVENT_TYPES] } },
        orderBy: { createdAt: 'desc' },
        select: { type: true, detail: true, metadata: true, createdAt: true }
      }),
      prismaClient.botEvent.findFirst({
        where: { botId: bot.id, type: { in: ERROR_EVENT_TYPES } },
        orderBy: { createdAt: 'desc' },
        select: { type: true, detail: true, createdAt: true }
      }),
      prismaClient.execution.findFirst({
        where: { botId: bot.id, status: 'filled' },
        orderBy: { filledAt: 'desc' },
        select: { id: true, ticker: true, direction: true, filledQuantity: true, filledPrice: true, filledAt: true, simSession: true }
      }),
      prismaClient.execution.count({ where: { botId: bot.id, status: { in: ACTIVE_EXECUTION_STATUSES } } }),
      prismaClient.execution.findMany({ where: { botId: bot.id }, select: { status: true } }),
      loadBotFills(bot.id, { prismaClient }),
      prismaClient.execution.findMany({
        where: { botId: bot.id },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { id: true, ticker: true, direction: true, quantity: true, status: true, simSession: true, filledPrice: true,
          filledAt: true, createdAt: true, cancelReason: true, refusalReason: true }
      }),
      typeof prismaClient.publicProfile?.findFirst === 'function'
        ? prismaClient.publicProfile.findFirst({
            where: { ownerUserId: bot.userId, featuredPortfolioId: bot.portfolioId },
            select: { id: true, handle: true, displayName: true, visibility: true, broadcasting: true, broadcastingSince: true, revision: true }
          }).catch(() => null)
        : null,
      typeof prismaClient.botEvaluation?.findMany === 'function'
        ? prismaClient.botEvaluation.findMany({
            where: { botId: bot.id },
            orderBy: { evaluatedAt: 'desc' },
            take: 5,
            select: { id: true, session: true, evaluationKind: true, outcome: true, reasonCode: true, humanSummary: true, details: true, evaluatedAt: true }
          }).catch(() => [])
        : []
    ])
    const accounting = calculateFifoAccounting(fills)
    const stop = readEmergencyStop(owner?.riskSettings)
    const { state, reason } = fleetStateOf({ bot, stop, lastEvaluation, lastError })
    const sessions = new Set(fills.map((f) => f.simSession).filter(Boolean))
    const symbols = Array.isArray(bot.config?.universe?.symbols)
      ? bot.config.universe.symbols
      : Array.isArray(bot.config?.tickers)
        ? bot.config.tickers
        : []
    const maxOrderNotional = Number(bot.config?.execution?.maxOrderNotional ?? bot.config?.maxOrderNotional ?? 0) || null
    const cadence = bot.config?.research?.cadence ?? bot.config?.personality?.cadence ?? 'daily'
    const schedule = await describeScheduleFor(bot)
    const latestEvaluationRecord = Array.isArray(recentEvaluations) && recentEvaluations.length ? recentEvaluations[0] : null
    const riskMeta = lastEvaluation?.metadata?.riskDecision ?? latestEvaluationRecord?.details ?? null
    const blockDiagnostics = (state === 'blocked' || latestEvaluationRecord?.outcome === 'blocked_by_risk')
      ? (riskMeta?.failedChecks?.length
          ? formatRiskFailureSummary(riskMeta)
          : latestEvaluationRecord?.humanSummary || lastEvaluation?.detail || (reason ? formatRiskFailureSummary({ reason, scores: riskMeta?.scores }) : null))
      : null
    const profile = linkedProfile
      ? {
          id: linkedProfile.id,
          handle: linkedProfile.handle,
          displayName: linkedProfile.displayName,
          visibility: linkedProfile.visibility,
          broadcasting: Boolean(linkedProfile.broadcasting),
          broadcastingSince: linkedProfile.broadcastingSince ?? null,
          revision: linkedProfile.revision ?? 1,
        }
      : null

    return {
      botId: bot.id,
      templateId: bot.templateId,
      botType: bot.botType,
      name: bot.name,
      userId: bot.userId,
      enabled: bot.enabled,
      state,
      stateReason: reason,
      blockDiagnostics,
      emergencyStop: stop.active ? stop : null,
      startedAt: bot.createdAt,
      symbols,
      maxOrderNotional,
      cadence,
      schedule,
      profile,
      portfolio: portfolio && { id: portfolio.id, cash: await fleetBookCash(portfolio, accounting, prismaClient).catch(() => Number(portfolio.cashBalance)), environment: portfolio.environment, status: portfolio.status },
      lastEvaluation: lastEvaluation && { type: lastEvaluation.type, detail: lastEvaluation.detail, createdAt: lastEvaluation.createdAt },
      latestEvaluationRecord,
      recentEvaluations: Array.isArray(recentEvaluations) ? recentEvaluations : [],
      lastError,
      recentExecutions,
      lastFill,
      lastMarketSession: lastFill?.simSession ?? null,
      sessionsWithFills: sessions.size,
      pendingOrders: pending,
      executionsByStatus: statusCounts.reduce((acc, { status }) => ({ ...acc, [status]: (acc[status] ?? 0) + 1 }), {}),
      fillCount: accounting.fillCount ?? 0,
      realizedPnl: accounting.performance?.realizedPnl ?? 0,
      openPositions: Object.fromEntries(Object.entries(accounting.openPositions ?? {})
        .filter(([, p]) => p?.quantity > 0)
        .map(([t, p]) => [t, { quantity: p.quantity, avgPrice: p.avgPrice }]))
    }
  }))
}

const monthOf = (d) => d.toISOString().slice(0, 7)

/**
 * AI provider spend. The flagship records reserved/actual cents per call (AiUsageCall, governed
 * by AiUsageBucket budgets); AI Momentum records an estimate on each completed research cycle.
 */
export async function getPlatformAiSpend({ prismaClient = prisma, now = new Date(), env = process.env } = {}) {
  const period = monthOf(now)
  const since30 = new Date(now.getTime() - 30 * 86_400_000)
  const [bucket, calls, momentumCycles] = await Promise.all([
    prismaClient.aiUsageBucket?.findFirst?.({ where: { period } }).catch(() => null) ?? null,
    prismaClient.aiUsageCall?.findMany?.({ where: { period }, select: { status: true, reservedCents: true, actualCents: true } }).catch(() => []) ?? [],
    prismaClient.botEvent.findMany({
      where: { botId: PLATFORM_AI_BOT_ID, type: 'decision_made', createdAt: { gte: since30 } },
      select: { detail: true, metadata: true, createdAt: true }
    })
  ])
  const momentum = momentumCycles.filter((e) => Number.isFinite(Number(e.metadata?.estimatedCostUsd)) && e.metadata?.cached === false)
  const callCents = (calls ?? []).reduce((n, c) => n + (Number(c.actualCents ?? c.reservedCents) || 0), 0)
  return {
    period,
    providerConfigured: typeof env.OPENAI_API_KEY === 'string' && env.OPENAI_API_KEY.trim().length > 0,
    paidCallsEnabled: env.ENABLE_AI_PAID_CALLS === 'true',
    flagshipEnabled: env.ENABLE_FLAGSHIP_STOCK_TRADER === 'true',
    flagship: {
      budgetCents: bucket?.budgetCents ?? null,
      spentCents: bucket?.spentCents ?? 0,
      reservedCents: bucket?.reservedCents ?? 0,
      calls: (calls ?? []).length,
      callCents
    },
    momentum: {
      cyclesLast30Days: momentum.length,
      estimatedUsdLast30Days: Math.round(momentum.reduce((n, e) => n + Number(e.metadata.estimatedCostUsd), 0) * 10000) / 10000,
      lastCycleAt: momentum.map((e) => e.createdAt).sort((a, b) => new Date(b) - new Date(a))[0] ?? null
    }
  }
}

/** Admin fleet view: every platform bot with its state, the fleet-wide stop and AI spend. */
export async function getPlatformFleetOverview({ prismaClient = prisma, now = new Date(), env = process.env } = {}) {
  const [bots, emergencyStop, aiSpend] = await Promise.all([
    getPlatformFleetHealth({ prismaClient }),
    getPlatformEmergencyStop({ prismaClient }),
    getPlatformAiSpend({ prismaClient, now, env })
  ])
  const counts = bots.reduce((acc, b) => ({ ...acc, [b.state]: (acc[b.state] ?? 0) + 1 }), {})
  const broadcastingCount = bots.filter((b) => b.profile?.broadcasting === true).length
  const dependencies = {
    aiProviderConfigured: aiSpend.providerConfigured,
    paidCallsEnabled: aiSpend.paidCallsEnabled,
    flagshipEnabled: aiSpend.flagshipEnabled,
    alphaPipelineEnabled: env.ALPHA_PIPELINE_ENABLED === 'true',
    userAiTradersEnabled: env.ENABLE_USER_AI_TRADERS === 'true',
    userAiBudgetConfigured: Number(env.AI_USER_TRADER_MONTHLY_BUDGET_CENTS) > 0,
  }
  return { total: bots.length, counts, broadcastingCount, dependencies, emergencyStop, aiSpend, bots }
}

/**
 * Pause or resume every platform bot (without touching the emergency stop). Resuming is refused
 * while any platform account is emergency-stopped: clear the stop first.
 */
export async function setPlatformFleetEnabled(enabled, { prismaClient = prisma, actorUserId = null } = {}) {
  if (enabled) {
    const stop = await getPlatformEmergencyStop({ prismaClient })
    if (stop.active) {
      throw Object.assign(new Error('Clear the platform emergency stop before resuming platform bots.'), { code: 'EMERGENCY_STOP_ACTIVE' })
    }
  }
  const bots = await prismaClient.bot.findMany({
    where: { userId: { startsWith: 'usr_platform_' }, deletedAt: null, enabled: !enabled },
    select: { id: true, portfolioId: true }
  })
  for (const b of bots) {
    await prismaClient.bot.update({ where: { id: b.id }, data: { enabled } })
    await prismaClient.botEvent.create({
      data: {
        id: `evt_fleet_${enabled ? 'resume' : 'pause'}_${b.id}_${Date.now()}`,
        botId: b.id,
        portfolioId: b.portfolioId,
        type: enabled ? 'bot_resumed' : 'bot_paused',
        detail: enabled ? 'Resumed with the platform fleet' : 'Paused with the platform fleet',
        metadata: { platformFleet: true, actorUserId }
      }
    })
  }
  return { enabled, changed: bots.length }
}
