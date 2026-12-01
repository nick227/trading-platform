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
import { ACTIVE_EXECUTION_STATUSES } from '../../../worker/src/queues/executionStatus.js'
import { readEmergencyStop, activateEmergencyStop, clearEmergencyStop } from './emergencyStopService.js'

export const PLATFORM_FLEET_TEMPLATE_IDS = [
  'tmpl_momentum_buy',
  'tmpl_dca_accumulator',
  'tmpl_momentum_sell',
  'tmpl_loss_guard',
  'tmpl_spy_trend_filter',
  'tmpl_alpha_research'
]

const LOCKED_PASSWORD = '$platform_system_locked_account$'
const DEFAULT_STARTING_CASH = 10_000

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

/** Every platform-owned account that exists: the AI canonical user plus the fleet users. */
export async function listPlatformUsers({ prismaClient = prisma } = {}) {
  const ids = [PLATFORM_USER_ID, ...PLATFORM_FLEET_TEMPLATE_IDS.flatMap((t) => [platformFleetIds(t).userId,
    platformRiskVariantIds(t).userId])]
  return prismaClient.user.findMany({ where: { id: { in: ids } }, select: { id: true, riskSettings: true } })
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
 * Creates any missing fleet member. Never modifies an existing one: a bot an operator paused
 * stays paused, and an existing portfolio's cash is never reset.
 */
export async function ensurePlatformFleet({ prismaClient = prisma, log = console } = {}) {
  const results = []
  // While the platform is emergency-stopped, new members start stopped and paused too.
  const platformStop = await getPlatformEmergencyStop({ prismaClient })
  for (const templateId of PLATFORM_FLEET_TEMPLATE_IDS) {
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
        results.push({ templateId, botId: ids.botId, status: 'exists', enabled: existing.enabled })
        continue
      }

      const config = { ...(template.config ?? {}) }
      assertValidConfig(config)
      const startingCash = Number(config.allocatedAmount) > 0 ? Number(config.allocatedAmount) : DEFAULT_STARTING_CASH
      const rules = Array.isArray(template.rules) ? template.rules : []

      await createFleetMember(prismaClient, { template, ids, config, rules, startingCash, platformStop,
        botName: `${template.name} (TradeLoom paper)`, portfolioName: `${template.name} · TradeLoom paper`,
        userName: `TradeLoom Strategy · ${template.name}`, slug: slugOf(templateId),
        startDetail: `TradeLoom paper bot started for ${template.name}`, metadata: { platformFleet: true, templateId } })
      results.push({ templateId, botId: ids.botId, status: 'created', startingCash, enabled: !platformStop.active })
    } catch (err) {
      log.error?.(`[platform_fleet] ${templateId} provisioning failed: ${err?.message ?? err}`)
      results.push({ templateId, botId: ids.botId, status: 'error', error: err?.message ?? String(err) })
    }
  }
  return results
}

/** One fleet member (locked system user, internal_sim portfolio, bot, rules, start event) in one transaction. */
async function createFleetMember(prismaClient, { template, ids, config, rules, startingCash, platformStop, botName,
  portfolioName, userName, slug, startDetail, metadata }) {
  await prismaClient.$transaction(async (tx) => {
    await tx.user.upsert({
      where: { id: ids.userId },
      update: {},
      create: {
        id: ids.userId,
        email: ids.email,
        fullName: userName,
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
        name: portfolioName,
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
        name: botName,
        enabled: !platformStop.active,
        config
      }
    })
    for (const [i, r] of rules.entries()) {
      await tx.botRule.create({
        data: {
          id: `rule_platform_${slug}_${i}`,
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
        id: `evt_platform_start_${slug}`,
        botId: ids.botId,
        portfolioId: ids.portfolioId,
        type: platformStop.active ? 'bot_paused' : 'bot_resumed',
        detail: platformStop.active ? `${startDetail.replace(' started', ' created paused (platform emergency stop)')}` : startDetail,
        metadata: { ...metadata, startingCash, rules: rules.length }
      }
    })
  })
}

// ── risk-sized paper variants ────────────────────────────────────────────────────────────────────────
// One paired variant per fleet strategy: the same template rules, but each buy is sized from Alpha Engine's LIVE
// normal-week range for SPY, fetched for the current session (POST /api/portfolio/risk, method C-sym):
// notional = baseNotional x clamp(reference / today's half-width, 0.25, 2). The reference is only the budget anchor
// (the range at which the variant buys exactly what the fixed bot buys); the size moves daily with the live range. baseNotional is the fixed bot's order size, and the reference is SPY's normal week
// at VIX 18 (its long-run median), so at typical volatility both bots buy the same amount and the comparison
// isolates sizing. Paper only (internal_sim). Never listed publicly; compared on the admin fleet page.
export const RISK_VARIANT_SUFFIX = '_risk'
export const RISK_REFERENCE_HALF_WIDTH_PCT = 0.0263  // budget anchor only: SPY normal week at VIX 18 = q x 18/1587.45 x sqrt 5 (AE C-sym q 1.0377, as of 2026-05-20)
export const RISK_SCALE_BOUNDS = Object.freeze({ min: 0.25, max: 2 })

export function platformRiskVariantIds(templateId) {
  const slug = `${slugOf(templateId)}${RISK_VARIANT_SUFFIX}`
  return {
    userId: `usr_platform_${slug}`,
    portfolioId: `port_platform_${slug}`,
    botId: `bot_platform_${slug}`,
    email: `fleet-${slug.replace(/_/g, '-')}@tradeloom.internal`
  }
}

export const RISK_VARIANT_BOT_IDS = new Set(PLATFORM_FLEET_TEMPLATE_IDS.map((t) => platformRiskVariantIds(t).botId))

/** True for a risk-sized paper variant (kept off public surfaces). */
export function isRiskVariantBot(bot) {
  return RISK_VARIANT_BOT_IDS.has(bot?.id) || Boolean(bot?.config?.riskSizing)
}

/** The fixed bot's per-order notional, which the variant scales. */
export function fixedOrderNotional(config) {
  const allocated = Number(config?.allocatedAmount ?? 0)
  const exposure = Number(config?.riskOnExposure ?? 1)
  const cap = Number(config?.maxOrderNotional)
  const base = allocated * exposure
  return Number.isFinite(cap) && cap > 0 ? Math.min(base, cap) : base
}

export function riskVariantConfig(templateConfig, pairedBotId) {
  const config = { ...(templateConfig ?? {}) }
  const base = fixedOrderNotional(config)
  return {
    ...config,
    maxOrderNotional: Math.round(base * RISK_SCALE_BOUNDS.max),
    variant: 'risk_sized',
    pairedBotId,
    riskSizing: {
      source: 'alpha_engine_portfolio_risk',
      symbol: 'SPY',
      baseNotional: base,
      referenceHalfWidthPct: RISK_REFERENCE_HALF_WIDTH_PCT,
      minScale: RISK_SCALE_BOUNDS.min,
      maxScale: RISK_SCALE_BOUNDS.max
    }
  }
}

/** Creates any missing risk-sized variant (never modifies an existing one). Opt-in: ENABLE_PLATFORM_RISK_VARIANTS. */
export async function ensurePlatformRiskVariants({ prismaClient = prisma, log = console } = {}) {
  const results = []
  const platformStop = await getPlatformEmergencyStop({ prismaClient })
  for (const templateId of PLATFORM_FLEET_TEMPLATE_IDS) {
    const ids = platformRiskVariantIds(templateId)
    try {
      const template = await prismaClient.botTemplate.findUnique({ where: { id: templateId } })
      if (!template || template.botType !== 'rule_based') {
        results.push({ templateId, status: template ? 'not_rule_based' : 'template_missing' })
        continue
      }
      if (await prismaClient.bot.findUnique({ where: { id: ids.botId } })) {
        results.push({ templateId, botId: ids.botId, status: 'exists' })
        continue
      }
      const config = riskVariantConfig(template.config, platformFleetIds(templateId).botId)
      assertValidConfig(config)
      const startingCash = Number(config.allocatedAmount) > 0 ? Number(config.allocatedAmount) : DEFAULT_STARTING_CASH
      const rules = Array.isArray(template.rules) ? template.rules : []
      await createFleetMember(prismaClient, { template, ids, config, rules, startingCash, platformStop,
        botName: `${template.name} · risk-sized (TradeLoom paper)`,
        portfolioName: `${template.name} · risk-sized · TradeLoom paper`,
        userName: `TradeLoom Strategy · ${template.name} (risk-sized)`, slug: `${slugOf(templateId)}${RISK_VARIANT_SUFFIX}`,
        startDetail: `TradeLoom risk-sized paper bot started for ${template.name}`,
        metadata: { platformFleet: true, templateId, variant: 'risk_sized', pairedBotId: config.pairedBotId } })
      results.push({ templateId, botId: ids.botId, status: 'created', baseNotional: config.riskSizing.baseNotional })
    } catch (err) {
      log.error?.(`[platform_fleet] ${templateId} risk variant provisioning failed: ${err?.message ?? err}`)
      results.push({ templateId, botId: ids.botId, status: 'error', error: err?.message ?? String(err) })
    }
  }
  return results
}

const ERROR_EVENT_TYPES = ['error_occurred', 'strategy_error']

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
    const [portfolio, owner, lastEvaluation, lastError, lastFill, pending, statusCounts, fills, recentExecutions] = await Promise.all([
      prismaClient.portfolio.findUnique({ where: { id: bot.portfolioId } }),
      prismaClient.user.findUnique({ where: { id: bot.userId }, select: { riskSettings: true } }),
      prismaClient.botEvent.findFirst({
        where: { botId: bot.id, type: { notIn: ['bot_paused', 'bot_resumed', 'bot_stopped', ...ERROR_EVENT_TYPES] } },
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
      })
    ])
    const accounting = calculateFifoAccounting(fills)
    const stop = readEmergencyStop(owner?.riskSettings)
    const { state, reason } = fleetStateOf({ bot, stop, lastEvaluation, lastError })
    const sessions = new Set(fills.map((f) => f.simSession).filter(Boolean))
    return {
      botId: bot.id,
      templateId: bot.templateId,
      botType: bot.botType,
      name: bot.name,
      userId: bot.userId,
      enabled: bot.enabled,
      state,
      stateReason: reason,
      emergencyStop: stop.active ? stop : null,
      startedAt: bot.createdAt,
      portfolio: portfolio && { id: portfolio.id, cash: Number(portfolio.cashBalance), environment: portfolio.environment, status: portfolio.status },
      lastEvaluation: lastEvaluation && { type: lastEvaluation.type, detail: lastEvaluation.detail, createdAt: lastEvaluation.createdAt },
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
  return { total: bots.length, counts, emergencyStop, aiSpend, bots }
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
