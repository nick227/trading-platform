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
import { PLATFORM_USER_ID } from './ai/aiBotService.js'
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
  const ids = [PLATFORM_USER_ID, ...PLATFORM_FLEET_TEMPLATE_IDS.map((t) => platformFleetIds(t).userId)]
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
        results.push({ templateId, botId: ids.botId, status: 'exists', enabled: existing.enabled })
        continue
      }

      const config = { ...(template.config ?? {}) }
      assertValidConfig(config)
      const startingCash = Number(config.allocatedAmount) > 0 ? Number(config.allocatedAmount) : DEFAULT_STARTING_CASH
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
  return results
}

const ERROR_EVENT_TYPES = ['error_occurred', 'strategy_error']

/**
 * Operational health of every platform paper bot: whether it is enabled, evaluating, filling,
 * and what last went wrong. Positions are shown at cost; marking to market belongs to the
 * public performance read.
 */
export async function getPlatformFleetHealth({ prismaClient = prisma } = {}) {
  const bots = await prismaClient.bot.findMany({
    where: { userId: { startsWith: 'usr_platform_' }, deletedAt: null },
    orderBy: { createdAt: 'asc' }
  })
  return Promise.all(bots.map(async (bot) => {
    const [portfolio, lastEvaluation, lastError, lastFill, pending, statusCounts, fills] = await Promise.all([
      prismaClient.portfolio.findUnique({ where: { id: bot.portfolioId } }),
      prismaClient.botEvent.findFirst({
        where: { botId: bot.id, type: { notIn: ['bot_paused', 'bot_resumed', 'bot_stopped', ...ERROR_EVENT_TYPES] } },
        orderBy: { createdAt: 'desc' },
        select: { type: true, detail: true, createdAt: true }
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
      loadBotFills(bot.id, { prismaClient })
    ])
    const accounting = calculateFifoAccounting(fills)
    const sessions = new Set(fills.map((f) => f.simSession).filter(Boolean))
    return {
      botId: bot.id,
      templateId: bot.templateId,
      botType: bot.botType,
      name: bot.name,
      userId: bot.userId,
      enabled: bot.enabled,
      startedAt: bot.createdAt,
      portfolio: portfolio && { id: portfolio.id, cash: Number(portfolio.cashBalance), environment: portfolio.environment, status: portfolio.status },
      lastEvaluation,
      lastError,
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
