import { randomUUID } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { calculateFifoAccounting, loadBotFills } from '../botAccountingService.js'
import { readEmergencyStop } from '../emergencyStopService.js'
import { normalizePortfolioEnvironment, PORTFOLIO_ENVIRONMENTS } from '../accountDomainService.js'
import {
  isPlatformUserId,
  PLATFORM_OPENING_CAPITAL,
  safeFleetMaxOrderNotional,
  fleetBookCash,
} from '../platformFleetService.js'
import { formatRiskCheckDetail, formatRiskFailureSummary } from './botEvaluationService.js'
import { runFleetHistoricalValidation } from '../../testing/fleetBenchmarkRunner.js'
import { DEFAULT_RISK_SETTINGS, legacyRiskChecks, orderNotionalLimit } from '../../../../worker/src/risk/riskCore.js'

const TICKER_PATTERN = /^[A-Z][A-Z0-9.-]{0,9}$/
const VALID_CADENCES = new Set(['daily', 'weekly'])

function fleetError(message, code = 'FLEET_ADMIN_VALIDATION', statusCode = 400) {
  return Object.assign(new Error(message), { code, statusCode })
}

function extractSymbols(config) {
  if (Array.isArray(config?.universe?.symbols)) return [...config.universe.symbols]
  if (Array.isArray(config?.tickers)) return [...config.tickers]
  return []
}

function normalizeSymbols(rawSymbols) {
  if (!Array.isArray(rawSymbols) || rawSymbols.length === 0 || rawSymbols.length > 15) {
    throw fleetError('symbols must be an array of 1 to 15 ticker symbols', 'INVALID_UNIVERSE')
  }
  const clean = []
  const seen = new Set()
  for (const item of rawSymbols) {
    const sym = String(item ?? '').trim().toUpperCase()
    if (!TICKER_PATTERN.test(sym)) {
      throw fleetError(`Invalid ticker symbol: ${item}`, 'INVALID_UNIVERSE')
    }
    if (!seen.has(sym)) {
      seen.add(sym)
      clean.push(sym)
    }
  }
  return clean
}

function stopLossFraction(bot) {
  const rules = Array.isArray(bot?.config?.exit?.rules) ? bot.config.exit.rules : []
  const stopRule = rules.find((r) => r && r.enabled !== false && r.type === 'stop_loss' && Number(r.config?.pct) > 0)
  return stopRule ? Math.min(1, Number(stopRule.config.pct) / 100) : 1
}

/**
 * Updates curated symbols, cadence, or bounded maxOrderNotional for a platform bot
 * while strictly preserving risk caps and platform ownership boundaries.
 */
export async function updatePlatformBotConfig(botId, patch = {}, { prismaClient = prisma, actorUserId = null } = {}) {
  const bot = await prismaClient.bot.findUnique({ where: { id: String(botId ?? '') } })
  if (!bot || bot.deletedAt || !isPlatformUserId(bot.userId)) {
    throw fleetError('Platform bot not found', 'PLATFORM_BOT_NOT_FOUND', 404)
  }

  const template = bot.templateId && typeof prismaClient.botTemplate?.findUnique === 'function'
    ? await prismaClient.botTemplate.findUnique({ where: { id: bot.templateId } })
    : null

  const currentConfig = bot.config && typeof bot.config === 'object' ? structuredClone(bot.config) : {}
  const nextConfig = structuredClone(currentConfig)
  const before = {
    symbols: extractSymbols(currentConfig),
    cadence: currentConfig.research?.cadence ?? currentConfig.personality?.cadence ?? 'daily',
    maxOrderNotional: Number(currentConfig.execution?.maxOrderNotional ?? currentConfig.maxOrderNotional ?? 0) || null,
  }

  if (patch.symbols !== undefined) {
    const symbols = normalizeSymbols(patch.symbols)
    if (nextConfig.universe && typeof nextConfig.universe === 'object') {
      nextConfig.universe = { ...nextConfig.universe, symbols }
    } else {
      nextConfig.tickers = symbols
    }
  }

  if (patch.cadence !== undefined) {
    const cadence = String(patch.cadence).trim().toLowerCase()
    if (!VALID_CADENCES.has(cadence)) {
      throw fleetError('cadence must be daily or weekly', 'INVALID_CADENCE')
    }
    if (nextConfig.research && typeof nextConfig.research === 'object') {
      nextConfig.research = { ...nextConfig.research, cadence }
    }
    if (nextConfig.personality && typeof nextConfig.personality === 'object') {
      nextConfig.personality = { ...nextConfig.personality, cadence }
    }
    if (!nextConfig.research && !nextConfig.personality) {
      nextConfig.cadence = cadence
    }
  }

  if (patch.maxOrderNotional !== undefined) {
    const requested = Number(patch.maxOrderNotional)
    if (!Number.isFinite(requested) || requested <= 0) {
      throw fleetError('maxOrderNotional must be a positive number', 'INVALID_MAX_NOTIONAL')
    }
    const startingCash = Number(currentConfig.allocatedAmount) > 0
      ? Number(currentConfig.allocatedAmount)
      : PLATFORM_OPENING_CAPITAL
    const riskAlignedCeiling = safeFleetMaxOrderNotional(
      { config: { ...(template?.config ?? currentConfig), maxOrderNotional: requested } },
      startingCash
    )
    const bounded = Math.min(requested, riskAlignedCeiling)
    if (nextConfig.execution && typeof nextConfig.execution === 'object') {
      nextConfig.execution = { ...nextConfig.execution, maxOrderNotional: bounded }
    }
    if ('maxOrderNotional' in nextConfig || !nextConfig.execution) {
      nextConfig.maxOrderNotional = bounded
    }
  }

  const updated = await prismaClient.bot.update({
    where: { id: bot.id },
    data: { config: nextConfig },
  })

  const after = {
    symbols: extractSymbols(nextConfig),
    cadence: nextConfig.research?.cadence ?? nextConfig.personality?.cadence ?? nextConfig.cadence ?? 'daily',
    maxOrderNotional: Number(nextConfig.execution?.maxOrderNotional ?? nextConfig.maxOrderNotional ?? 0) || null,
  }

  if (typeof prismaClient.botEvent?.create === 'function') {
    await prismaClient.botEvent.create({
      data: {
        id: `evt_fleet_cfg_${randomUUID()}`,
        botId: bot.id,
        portfolioId: bot.portfolioId,
        type: 'config_updated',
        detail: `Updated platform fleet configuration (${after.symbols.length} symbols, $${after.maxOrderNotional ?? '—'} cap)`,
        metadata: { platformFleet: true, actorUserId, before, after },
      },
    })
  }

  return { botId: updated.id, config: updated.config, before, after }
}

/**
 * Enables or pauses public profile broadcasting for a platform bot while bumping revision
 * so operator pause overrides are preserved across future provisioning syncs.
 */
export async function setPlatformProfileBroadcasting(
  botId,
  broadcasting,
  { prismaClient = prisma, actorUserId = null, now = new Date() } = {}
) {
  if (typeof broadcasting !== 'boolean') {
    throw fleetError('broadcasting must be a boolean', 'INVALID_BROADCASTING')
  }
  const bot = await prismaClient.bot.findUnique({ where: { id: String(botId ?? '') } })
  if (!bot || bot.deletedAt || !isPlatformUserId(bot.userId)) {
    throw fleetError('Platform bot not found', 'PLATFORM_BOT_NOT_FOUND', 404)
  }

  const profile = await prismaClient.publicProfile.findFirst({
    where: { ownerUserId: bot.userId, featuredPortfolioId: bot.portfolioId },
  })
  if (!profile) {
    throw fleetError('No public profile linked to this platform bot', 'PROFILE_NOT_FOUND', 404)
  }

  const nextRevision = Number(profile.revision ?? 1) + 1
  const updated = await prismaClient.publicProfile.update({
    where: { id: profile.id },
    data: {
      broadcasting,
      ...(broadcasting ? { broadcastingSince: now } : {}),
      revision: nextRevision,
    },
  })

  if (typeof prismaClient.botEvent?.create === 'function') {
    await prismaClient.botEvent.create({
      data: {
        id: `evt_fleet_bcast_${randomUUID()}`,
        botId: bot.id,
        portfolioId: bot.portfolioId,
        type: broadcasting ? 'broadcasting_enabled' : 'broadcasting_paused',
        detail: broadcasting
          ? `Enabled broadcasting on @${profile.handle}`
          : `Paused broadcasting on @${profile.handle}`,
        metadata: {
          platformFleet: true,
          actorUserId,
          profileId: profile.id,
          handle: profile.handle,
          revision: nextRevision,
        },
      },
    })
  }

  return {
    botId: bot.id,
    profileId: updated.id,
    handle: updated.handle,
    broadcasting: Boolean(updated.broadcasting),
    broadcastingSince: updated.broadcastingSince ?? null,
    revision: updated.revision,
  }
}

/**
 * Strictly non-mutating diagnostic dry run against current bot configuration, risk policy,
 * emergency stop state, portfolio isolation, and dependency availability.
 */
export async function runPlatformBotDiagnosticDryRun(
  botId,
  { prismaClient = prisma, env = process.env, now = new Date() } = {}
) {
  const bot = await prismaClient.bot.findUnique({ where: { id: String(botId ?? '') } })
  if (!bot || bot.deletedAt || !isPlatformUserId(bot.userId)) {
    throw fleetError('Platform bot not found', 'PLATFORM_BOT_NOT_FOUND', 404)
  }

  const [portfolio, owner, fills, profile] = await Promise.all([
    prismaClient.portfolio.findUnique({ where: { id: bot.portfolioId } }),
    prismaClient.user.findUnique({ where: { id: bot.userId }, select: { riskSettings: true } }),
    loadBotFills(bot.id, { prismaClient }),
    typeof prismaClient.publicProfile?.findFirst === 'function'
      ? prismaClient.publicProfile.findFirst({
          where: { ownerUserId: bot.userId, featuredPortfolioId: bot.portfolioId },
          select: { id: true, handle: true, broadcasting: true },
        }).catch(() => null)
      : null,
  ])

  const stop = readEmergencyStop(owner?.riskSettings)
  const symbols = extractSymbols(bot.config)
  const accounting = calculateFifoAccounting(fills)
  const effectiveMaxOrderNotional = Number(bot.config?.execution?.maxOrderNotional ?? bot.config?.maxOrderNotional ?? 2_000)
  const openMarketValue = Object.values(accounting.openPositions ?? {}).reduce(
    (sum, p) => sum + Number(p?.quantity ?? 0) * Number(p?.avgPrice ?? 0),
    0
  )
  const cashBalance = portfolio ? await fleetBookCash(portfolio, accounting, prismaClient) : PLATFORM_OPENING_CAPITAL
  const totalValue = cashBalance + openMarketValue

  const blockReasons = []
  if (stop.active) blockReasons.push(`Emergency stop active: ${stop.reason ?? 'operator stop'}`)
  if (!bot.enabled) blockReasons.push('Bot mandate is currently paused')
  if (!portfolio || normalizePortfolioEnvironment(portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) {
    blockReasons.push('Portfolio is missing or not an internal_sim book')
  } else if (portfolio.status !== 'active') {
    blockReasons.push(`Portfolio status is ${portfolio.status}`)
  }

  const isAiStockTrader = bot.templateId === 'tmpl_ai_stock_trader'
  const isAiMomentum = bot.templateId === 'tmpl_ai_catalyst_momentum'
  const isAlphaResearch = bot.templateId === 'tmpl_alpha_research' || bot.config?.signalSource === 'alpha_research'

  const dependencies = {
    internalSimOnly: normalizePortfolioEnvironment(portfolio) === PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM,
    universeConfigured: symbols.length > 0,
    aiProviderConfigured: typeof env.OPENAI_API_KEY === 'string' && env.OPENAI_API_KEY.trim().length > 0,
    paidCallsEnabled: env.ENABLE_AI_PAID_CALLS === 'true',
    flagshipEnabled: env.ENABLE_FLAGSHIP_STOCK_TRADER === 'true',
    alphaPipelineEnabled: env.ALPHA_PIPELINE_ENABLED === 'true',
  }

  if (isAiStockTrader && (!dependencies.flagshipEnabled || !dependencies.paidCallsEnabled || !dependencies.aiProviderConfigured)) {
    blockReasons.push('AI Stock Trader live LLM dependencies disabled (ENABLE_FLAGSHIP_STOCK_TRADER / ENABLE_AI_PAID_CALLS / OPENAI_API_KEY)')
  }
  if (isAiMomentum && !dependencies.aiProviderConfigured) {
    blockReasons.push('AI Catalyst & Momentum missing OPENAI_API_KEY')
  }
  if (isAlphaResearch && !dependencies.alphaPipelineEnabled) {
    blockReasons.push('Alpha Pipeline live ingestion disabled (ALPHA_PIPELINE_ENABLED != true)')
  }

  // Orders are sized within the account's own limits (riskCore.orderNotionalLimit), as the engine does.
  const limit = orderNotionalLimit({ equity: Math.max(totalValue, 1), settings: DEFAULT_RISK_SETTINGS, stopLossPct: stopLossFraction(bot) })
  const perOrderNotional = Math.floor(Math.min(effectiveMaxOrderNotional, limit.notional) * 100) / 100
  const bindingLimit = perOrderNotional >= effectiveMaxOrderNotional ? 'order_cap'
    : limit.risk < limit.position ? 'risk_per_trade' : 'position_size'
  const refPrice = 120
  const qty = Math.floor(perOrderNotional / refPrice)
  const positionValue = qty * refPrice
  const checks = legacyRiskChecks({
    positionValue,
    portfolioState: {
      cashBalance,
      totalValue: Math.max(totalValue, 1),
      totalExposure: openMarketValue,
      dailyLoss: 0,
      drawdown: 0,
    },
    settings: DEFAULT_RISK_SETTINGS,
    activeReservations: 0,
    stopLossPct: stopLossFraction(bot),
  })

  const failedChecks = checks.filter((c) => !c.passed)
  const riskCheckSummary = failedChecks.map((c) => formatRiskCheckDetail(c, DEFAULT_RISK_SETTINGS))
  for (const msg of riskCheckSummary) blockReasons.push(msg)

  const readiness = failedChecks.length > 0 || stop.active || !bot.enabled || !portfolio || portfolio.status !== 'active'
    ? 'blocked'
    : blockReasons.length > 0
      ? 'degraded_dependencies'
      : 'ready'

  const summary = blockReasons.length > 0
    ? (failedChecks.length > 0 ? formatRiskFailureSummary({ failedChecks }, DEFAULT_RISK_SETTINGS) : blockReasons[0])
    : `Ready across ${symbols.length} symbols (up to $${perOrderNotional.toFixed(0)} per order` +
      (bindingLimit === 'order_cap' ? ')' : `, set by its ${bindingLimit === 'risk_per_trade'
        ? `${DEFAULT_RISK_SETTINGS.maxRiskPerTrade * 100}% risk per trade${limit.stop < 1 ? '' : ' without a stop'}`
        : `${DEFAULT_RISK_SETTINGS.maxPositionSize * 100}% position cap`}; configured $${effectiveMaxOrderNotional.toFixed(0)})`)

  return {
    dryRun: true,
    mutatedOperationalState: false,
    evaluatedAt: now.toISOString(),
    botId: bot.id,
    name: bot.name,
    templateId: bot.templateId,
    readiness,
    symbols,
    effectiveMaxOrderNotional,
    perOrderNotional,
    bindingLimit,
    broadcasting: Boolean(profile?.broadcasting),
    dependencies,
    riskChecks: checks.map((c) => ({
      type: c.type,
      passed: c.passed,
      detail: formatRiskCheckDetail(c, DEFAULT_RISK_SETTINGS),
    })),
    blockReasons,
    summary,
  }
}

function summarizeExperimentRow(row) {
  const entries = Object.entries(row.rejectionReasons ?? {}).sort((a, b) => b[1] - a[1])
  return {
    sessions: row.scheduledEvaluations,
    completedEvaluations: row.completedEvaluations,
    orders: row.simulatedOrders,
    fills: row.fills,
    rejectedOrders: row.rejectedOrders,
    fillsPerSession: row.observedTransactionFrequency,
    topRejectionReason: entries[0] ? `${entries[0][0]} (${entries[0][1]})` : null,
    accountingPass: Boolean(row.accountingIntegrity?.pass),
    classification: row.inactivityClassification,
  }
}

/**
 * Compares isolated historical daily_session_v1 replay experiments without modifying
 * operational portfolios or production evaluation ledgers.
 */
export async function compareHistoricalFleetExperiments({
  sessionsCount = 30,
  baselineSessionsCount = 60,
  programIds = null,
} = {}) {
  const currentSessions = Number(sessionsCount)
  const baseSessions = baselineSessionsCount == null ? null : Number(baselineSessionsCount)
  if (!Number.isInteger(currentSessions) || currentSessions < 30 || currentSessions > 90) {
    throw fleetError('sessionsCount must be an integer between 30 and 90', 'INVALID_EXPERIMENT_WINDOW')
  }
  if (baseSessions !== null && (!Number.isInteger(baseSessions) || baseSessions < 30 || baseSessions > 90)) {
    throw fleetError('baselineSessionsCount must be an integer between 30 and 90', 'INVALID_EXPERIMENT_WINDOW')
  }

  const currentRun = await runFleetHistoricalValidation({ sessionsCount: currentSessions })
  const baselineRun = baseSessions !== null && baseSessions !== currentSessions
    ? await runFleetHistoricalValidation({ sessionsCount: baseSessions })
    : baseSessions === currentSessions
      ? currentRun
      : null

  const filterSet = Array.isArray(programIds) && programIds.length ? new Set(programIds) : null
  const currentPrograms = currentRun.programs.filter((p) => !filterSet || filterSet.has(p.programId))
  const baselineById = new Map((baselineRun?.programs ?? []).map((p) => [p.programId, p]))

  const comparisons = currentPrograms.map((p) => {
    const cur = summarizeExperimentRow(p)
    const baseRaw = baselineById.get(p.programId)
    const base = baseRaw ? summarizeExperimentRow(baseRaw) : null
    return {
      programId: p.programId,
      templateId: p.templateId,
      name: p.name,
      kind: p.kind,
      cadence: p.cadence,
      current: cur,
      baseline: base,
      deltaFillsPerSession: base ? Math.round((cur.fillsPerSession - base.fillsPerSession) * 1000) / 1000 : null,
    }
  })

  return {
    hypothetical: true,
    isolatedFromOperationalPortfolios: true,
    simulationModelVersion: 'daily_session_v1',
    currentWindow: currentRun.sessionWindow,
    baselineWindow: baselineRun?.sessionWindow ?? null,
    defectInactiveCount: comparisons.filter((c) => c.current.classification === 'suspected_implementation_defect').length,
    accountingFailuresCount: comparisons.filter((c) => !c.current.accountingPass).length,
    comparisons,
  }
}
