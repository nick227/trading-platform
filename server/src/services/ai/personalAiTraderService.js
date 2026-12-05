/**
 * Personal AI Trader Service (MR 2).
 *
 * Strictly structured configuration (risk profile + GICS sectors + approval mode)
 * with zero freeform text inputs (eliminating prompt-injection surface), deterministic
 * risk caps, dedicated per-user monthly token budget governance, and explicit
 * user-facing lifecycle states explaining what happens next at every stage.
 */
import prisma from '../../loaders/prisma.js'
import { DEFAULT_TRADABLE_SYMBOLS } from '../simulationService.js'
import { ensureDefaultPaperPortfolio } from '../defaultPaperPortfolioService.js'
import { COMPANY_DIRECTORY } from './stockUniverseCatalog.js'
import {
  AI_STOCK_TRADER_STRATEGY_ID,
  AI_STOCK_TRADER_AGENT_VERSION,
  createAiStockTraderAgentConfig
} from './strategies/aiStockTraderStrategy.js'
import { createPersonalAiUsageGovernor } from './aiUsageGovernor.js'
import { assertAiBotCanBind } from './aiExecutionVenue.js'
import { STOCK_TRADER_ACTIVE_ORDER_STATUSES } from './stockTraderAccounting.js'
import { engineClient } from '../../clients/engine.js'
import { getExpectedCompletedExchangeSession, isExchangeTradingDay } from '../../utils/marketCalendar.js'
import { screenAiStockUniverse } from './stockScreener.js'
import { loadStockTraderPaperPortfolio } from './stockTraderPortfolio.js'
import { runStockTraderResearch } from './stockTraderResearchService.js'
import { queueStockTraderPaperOrders } from './stockTraderExecutionService.js'
import { processPendingAiExecutions } from './aiBotService.js'
import { calculateFifoAccounting, loadBotFills } from '../botAccountingService.js'
import { createCopilotProposal, reconcileDueCopilotProposals } from './copilotProposalService.js'
import { nextOpenLabel, nextResearchCycleSentence, researchClockOff } from './aiFleetClock.js'
import { readAiBotBrief } from './aiBotBrief.js'

export const PERSONAL_TRADER_RISK_PROFILES = Object.freeze({
  conservative: Object.freeze({
    id: 'conservative',
    label: 'Conservative',
    description: 'Smaller position sizes (up to 10% per stock, $1,000 max order) and tighter 3% stop-loss protection.',
    objective: 'capital_preservation',
    maxPositionPct: 0.10,
    maxOrderNotional: 1000,
    maxOrdersPerCycle: 1,
    defaultStopLossPct: 3.0
  }),
  balanced: Object.freeze({
    id: 'balanced',
    label: 'Balanced',
    description: 'Moderate position sizing (up to 15% per stock, $1,500 max order) and 4% protective stop-loss threshold.',
    objective: 'balanced_growth',
    maxPositionPct: 0.15,
    maxOrderNotional: 1500,
    maxOrdersPerCycle: 2,
    defaultStopLossPct: 4.0
  }),
  growth: Object.freeze({
    id: 'growth',
    label: 'Growth',
    description: 'Full paper flagship sizing (up to 20% per stock, $2,000 max order) and 5% protective stop-loss room.',
    objective: 'growth',
    maxPositionPct: 0.20,
    maxOrderNotional: 2000,
    maxOrdersPerCycle: 2,
    defaultStopLossPct: 5.0
  })
})

export const PERSONAL_TRADER_APPROVAL_MODES = Object.freeze({
  paper_veto_1s: Object.freeze({
    id: 'paper_veto_1s',
    label: 'Copilot · 1-session review window (Recommended)',
    description: 'AI posts simulated trade proposals with an exchange-calendar deadline; un-vetoed paper proposals queue automatically after 1 NYSE session if price drift stays within 3%.'
  }),
  require_approval: Object.freeze({
    id: 'require_approval',
    label: 'Manual approval required',
    description: 'AI posts trade proposals with thesis and risks, and never queues a paper order unless you click Approve before the exchange deadline.'
  }),
  autopilot: Object.freeze({
    id: 'autopilot',
    label: 'Full paper autopilot',
    description: 'AI queues simulated paper orders automatically within your deterministic risk limits after each market close.'
  })
})

export const ALLOWED_GICS_SECTORS = Object.freeze(
  [...new Set(Object.values(COMPANY_DIRECTORY).map(entry => entry.sector))].sort()
)
const SECTOR_SET = new Set(ALLOWED_GICS_SECTORS)
const TRADABLE_SET = new Set(DEFAULT_TRADABLE_SYMBOLS)

export class PersonalTraderConfigError extends Error {
  constructor(message, field = null) {
    super(message)
    this.name = 'PersonalTraderConfigError'
    this.code = 'INVALID_PERSONAL_TRADER_CONFIG'
    this.field = field
  }
}

export function personalAiBotIdForUser(userId) {
  const clean = String(userId ?? '').trim()
  if (!clean) throw new PersonalTraderConfigError('User ID required')
  return `bot_personal_ai_${clean}`.slice(0, 191)
}

/**
 * Validates strictly structured Personal AI Trader preferences.
 * Rejects any unexpected property or freeform text field.
 */
export function validatePersonalTraderInput(rawInput) {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    throw new PersonalTraderConfigError('Personal AI Trader configuration must be an object')
  }

  const allowedKeys = new Set(['riskProfile', 'sectors', 'approvalMode', 'enabled'])
  for (const key of Object.keys(rawInput)) {
    if (!allowedKeys.has(key)) {
      throw new PersonalTraderConfigError(`Unsupported or freeform field rejected: ${key}`, key)
    }
  }

  const riskProfileId = String(rawInput.riskProfile ?? '').trim()
  const riskSpec = PERSONAL_TRADER_RISK_PROFILES[riskProfileId]
  if (!riskSpec) {
    throw new PersonalTraderConfigError(
      'riskProfile must be one of: conservative, balanced, growth',
      'riskProfile'
    )
  }

  if (!Array.isArray(rawInput.sectors) || rawInput.sectors.length === 0 || rawInput.sectors.length > ALLOWED_GICS_SECTORS.length) {
    throw new PersonalTraderConfigError(
      'Select at least one GICS sector for your Personal AI Trader',
      'sectors'
    )
  }
  const sectors = []
  const seenSectors = new Set()
  for (const item of rawInput.sectors) {
    if (typeof item !== 'string') {
      throw new PersonalTraderConfigError('Sector selections must be canonical GICS sector strings', 'sectors')
    }
    const trimmed = item.trim()
    if (!SECTOR_SET.has(trimmed)) {
      throw new PersonalTraderConfigError(`Unsupported sector selection: ${trimmed}`, 'sectors')
    }
    if (!seenSectors.has(trimmed)) {
      seenSectors.add(trimmed)
      sectors.push(trimmed)
    }
  }

  const approvalModeId = String(rawInput.approvalMode ?? 'paper_veto_1s').trim()
  if (!PERSONAL_TRADER_APPROVAL_MODES[approvalModeId]) {
    throw new PersonalTraderConfigError(
      'approvalMode must be one of: paper_veto_1s, require_approval, autopilot',
      'approvalMode'
    )
  }

  const enabled = rawInput.enabled === undefined ? true : rawInput.enabled
  if (typeof enabled !== 'boolean') {
    throw new PersonalTraderConfigError('enabled must be a boolean', 'enabled')
  }

  return {
    riskProfile: riskProfileId,
    riskSpec,
    sectors,
    approvalMode: approvalModeId,
    enabled
  }
}

/**
 * Deterministically builds the symbol universe from the user's selected GICS sectors,
 * prioritizing execution-ready tradable symbols in those sectors plus top sector peers
 * (capped at 40 symbols). Always includes SPY only as benchmark reference inside research,
 * while universe symbols are strictly corporate equities from the chosen sectors.
 */
export function buildSectorUniverseSymbols(sectors) {
  const chosen = new Set(sectors)
  const tradableMatches = []
  const extendedMatches = []

  for (const [symbol, meta] of Object.entries(COMPANY_DIRECTORY)) {
    if (!chosen.has(meta.sector)) continue
    if (!/^[A-Z][A-Z0-9.]{0,9}$/.test(symbol)) continue
    if (TRADABLE_SET.has(symbol)) {
      tradableMatches.push(symbol)
    } else {
      extendedMatches.push(symbol)
    }
  }

  const combined = [...tradableMatches.sort(), ...extendedMatches.sort()].slice(0, 40)
  // Fallback safety if a sector has only non-watchlist equities: still valid 1-40 ticker array
  return combined.length > 0 ? combined : ['SPY']
}

/**
 * Deterministic lifecycle state resolver — every possible state explains clearly
 * what is happening now and what happens next.
 */
export function resolvePersonalTraderLifecycle({
  bot = null,
  pendingProposalsCount = 0,
  queuedOrdersCount = 0,
  openPositionsCount = 0,
  env = process.env
} = {}) {
  const spendingEnabled =
    env.ENABLE_USER_AI_TRADERS === 'true' &&
    env.ENABLE_AI_PAID_CALLS === 'true' &&
    Number(env.AI_USER_TRADER_MONTHLY_BUDGET_CENTS) > 0 &&
    Number(env.AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS) > 0

  const briefFor = () => readAiBotBrief({
    bot, queuedOrdersCount, openPositionsCount, env, spendingEnabled, accountKind: 'simulated'
  })

  if (!bot || bot.deletedAt) {
    const brief = briefFor()
    return {
      state: 'not_configured',
      badge: 'Not configured',
      headline: 'Your Personal AI Trader is not set up yet.',
      whatHappensNext: 'Complete the 3-step structured setup (risk comfort, sectors, and approval style) to run autonomous paper research on your $10,000 simulated portfolio.',
      brief,
      spendingGateActive: !spendingEnabled
    }
  }

  if (!bot.enabled) {
    const brief = briefFor()
    return {
      state: 'paused_by_user',
      badge: 'Paused',
      headline: brief.sentences.doing,
      whatHappensNext: brief.sentences.ifPaused,
      brief,
      spendingGateActive: !spendingEnabled
    }
  }

  if (pendingProposalsCount > 0) {
    return {
      state: 'proposal_pending_review',
      badge: `${pendingProposalsCount} proposal${pendingProposalsCount === 1 ? '' : 's'} to review`,
      headline: `You have ${pendingProposalsCount} simulated AI trade proposal${pendingProposalsCount === 1 ? '' : 's'} awaiting review.`,
      whatHappensNext: 'Review the plain-English thesis, risk checks, and NYSE exchange deadline on your Portfolio page to approve or cancel.',
      brief: briefFor(),
      spendingGateActive: !spendingEnabled
    }
  }

  if (queuedOrdersCount > 0) {
    return {
      state: 'order_queued_next_open',
      badge: `${queuedOrdersCount} paper order${queuedOrdersCount === 1 ? '' : 's'} queued`,
      headline: `${queuedOrdersCount} simulated paper order${queuedOrdersCount === 1 ? ' is' : 's are'} queued for execution.`,
      whatHappensNext: `These orders fill at the next open, ${nextOpenLabel()}. ${nextResearchCycleSentence(env)}`,
      brief: briefFor(),
      spendingGateActive: !spendingEnabled
    }
  }

  if (!spendingEnabled) {
    const featureDisabled = env.ENABLE_USER_AI_TRADERS !== 'true'
    return {
      state: 'paused_spending_gate',
      badge: featureDisabled ? 'Saved · Personal AI disabled' : 'Saved · Awaiting AI budget activation',
      headline: 'Your Personal AI Trader preferences and $10,000 simulated portfolio are ready.',
      whatHappensNext: featureDisabled
        ? (researchClockOff(env)
            ? 'Personal AI trading is currently disabled in this environment. The research clock is off, so no new research runs.'
            : `Personal AI trading is currently disabled in this environment (ENABLE_USER_AI_TRADERS is off). Orders already queued still fill at the next open, ${nextOpenLabel()}.`)
        : (researchClockOff(env)
            ? 'Research stays off until AI spending is turned on. The research clock is off, so the next research cycle is not scheduled.'
            : `Research stays off until AI spending is turned on. ${nextResearchCycleSentence(env)} Orders already queued still fill at the next open, ${nextOpenLabel()}.`),
      brief: briefFor(),
      spendingGateActive: true
    }
  }

  if (openPositionsCount > 0) {
    return {
      state: 'managing_active_positions',
      badge: 'Active · Managing holdings',
      headline: `Actively monitoring ${openPositionsCount} simulated holding${openPositionsCount === 1 ? '' : 's'} and your selected sectors.`,
      whatHappensNext: `Open positions stay in the simulated account. ${nextResearchCycleSentence(env)} A new order fills at the next open, ${nextOpenLabel()}.`,
      brief: briefFor(),
      spendingGateActive: false
    }
  }

  return {
    state: 'awaiting_next_close_research',
    badge: 'Active · Awaiting market close',
    headline: 'Your Personal AI Trader is active and ready for the next market close.',
    whatHappensNext: researchClockOff(env)
      ? nextResearchCycleSentence(env)
      : `${nextResearchCycleSentence(env)} An order it accepts fills at the next open, ${nextOpenLabel()}.`,
    brief: briefFor(),
    spendingGateActive: false
  }
}

async function ensureAiStockTraderTemplate(prismaClient) {
  await prismaClient.botTemplate.upsert({
    where: { id: AI_STOCK_TRADER_STRATEGY_ID },
    update: {},
    create: {
      id: AI_STOCK_TRADER_STRATEGY_ID,
      name: 'AI Stock Trader',
      description: 'AI-powered stock discovery and autonomous simulated portfolio decisions.',
      botType: 'strategy_based',
      config: createAiStockTraderAgentConfig(),
      rules: [],
      tags: ['ai', 'stock-trader', 'paper']
    }
  })
}

export async function getPersonalAiTraderState(
  userId,
  { prismaClient = prisma, env = process.env, now = () => new Date() } = {}
) {
  const uid = String(userId ?? '').trim()
  if (!uid) throw new PersonalTraderConfigError('User authentication required')

  const paperPortfolio = await ensureDefaultPaperPortfolio(uid, { prismaClient })
  const botId = personalAiBotIdForUser(uid)
  const bot = await prismaClient.bot.findUnique({ where: { id: botId } })

  let queuedOrdersCount = 0
  let openPositionsCount = 0
  let pendingProposalsCount = 0

  if (bot && !bot.deletedAt) {
    const [activeOrders, fills] = await Promise.all([
      prismaClient.execution.count({
        where: { botId: bot.id, status: { in: [...STOCK_TRADER_ACTIVE_ORDER_STATUSES] } }
      }),
      prismaClient.execution.findMany({
        where: { botId: bot.id, filledQuantity: { gt: 0 }, filledPrice: { gt: 0 } },
        select: { ticker: true, direction: true, filledQuantity: true }
      })
    ])
    queuedOrdersCount = activeOrders
    const netBySymbol = new Map()
    for (const f of fills) {
      const sym = String(f.ticker).toUpperCase()
      const signed = String(f.direction).toLowerCase() === 'sell' ? -Number(f.filledQuantity) : Number(f.filledQuantity)
      netBySymbol.set(sym, (netBySymbol.get(sym) || 0) + signed)
    }
    openPositionsCount = [...netBySymbol.values()].filter(q => q > 1e-6).length

    if (typeof prismaClient.copilotProposal?.count === 'function') {
      pendingProposalsCount = await prismaClient.copilotProposal.count({
        where: {
          userId: uid,
          botId: bot.id,
          status: { in: ['pending_approval', 'pending_veto'] }
        }
      }).catch(() => 0)
    }
  }

  const period = now().toISOString().slice(0, 7)
  const userBucket = await prismaClient.aiUsageBucket.findUnique({
    where: { id: `user_trader:${uid}:${period}` }
  }).catch(() => null)
  const configuredUserCapCents = Number(env.AI_USER_TRADER_MONTHLY_BUDGET_CENTS) || 0

  const lifecycle = resolvePersonalTraderLifecycle({
    bot,
    pendingProposalsCount,
    queuedOrdersCount,
    openPositionsCount,
    env
  })

  const mandate = bot?.config?.personalMandate || null

  return {
    configured: Boolean(bot && !bot.deletedAt && mandate),
    portfolio: {
      id: paperPortfolio.id,
      name: paperPortfolio.name,
      accountKind: paperPortfolio.accountKind,
      startingCash: Number(paperPortfolio.cashBalance) || 10_000,
      simulated: true
    },
    bot: bot && !bot.deletedAt ? {
      id: bot.id,
      name: bot.name,
      enabled: bot.enabled,
      portfolioId: bot.portfolioId,
      strategyVersion: bot.config?.strategyVersion || AI_STOCK_TRADER_AGENT_VERSION,
      personalMandate: mandate,
      execution: bot.config?.execution || null,
      universeSymbolsCount: bot.config?.universe?.symbols?.length || 0,
      universeSymbols: bot.config?.universe?.symbols || []
    } : null,
    lifecycle,
    budgetStatus: {
      period,
      monthlyCapCents: configuredUserCapCents,
      spentCents: userBucket?.spentCents ?? 0,
      reservedCents: userBucket?.reservedCents ?? 0,
      spendingEnabled: !lifecycle.spendingGateActive,
      featureEnabled: env.ENABLE_USER_AI_TRADERS === 'true',
      paidCallsEnabled: env.ENABLE_AI_PAID_CALLS === 'true'
    },
    options: {
      riskProfiles: Object.values(PERSONAL_TRADER_RISK_PROFILES),
      sectors: ALLOWED_GICS_SECTORS,
      approvalModes: Object.values(PERSONAL_TRADER_APPROVAL_MODES)
    }
  }
}

export async function configurePersonalAiTrader(
  userId,
  rawInput,
  { prismaClient = prisma, env = process.env, now = () => new Date() } = {}
) {
  const uid = String(userId ?? '').trim()
  if (!uid) throw new PersonalTraderConfigError('User authentication required')

  const validated = validatePersonalTraderInput(rawInput)
  const paperPortfolio = await ensureDefaultPaperPortfolio(uid, { prismaClient })
  await ensureAiStockTraderTemplate(prismaClient)

  const symbols = buildSectorUniverseSymbols(validated.sectors)
  const baseAgentConfig = createAiStockTraderAgentConfig({
    objective: validated.riskSpec.objective,
    universe: {
      type: 'curated',
      symbols,
      dynamicDiscovery: { enabled: true, maxPromotions: 5 }
    },
    research: { cadence: 'daily' }
  })

  const config = {
    ...baseAgentConfig,
    allocatedAmount: Number(paperPortfolio.cashBalance) || 10_000,
    execution: {
      maxPositionPct: validated.riskSpec.maxPositionPct,
      maxOrderNotional: validated.riskSpec.maxOrderNotional,
      maxOrdersPerCycle: validated.riskSpec.maxOrdersPerCycle
    },
    personalMandate: {
      version: '1.0.0',
      ownerScope: 'personal_paper',
      riskProfile: validated.riskProfile,
      sectors: validated.sectors,
      approvalMode: validated.approvalMode,
      defaultStopLossPct: validated.riskSpec.defaultStopLossPct,
      updatedAt: now().toISOString()
    }
  }

  const botId = personalAiBotIdForUser(uid)
  const existing = await prismaClient.bot.findUnique({ where: { id: botId } })
  const fromPortfolio = existing?.portfolioId && existing.portfolioId !== paperPortfolio.id
    ? await prismaClient.portfolio.findUnique({ where: { id: existing.portfolioId } })
    : null
  assertAiBotCanBind(paperPortfolio, fromPortfolio)
  await prismaClient.bot.upsert({
    where: { id: botId },
    update: {
      name: `Personal AI Trader (${validated.riskSpec.label})`,
      enabled: validated.enabled,
      portfolioId: paperPortfolio.id,
      deletedAt: null,
      config
    },
    create: {
      id: botId,
      userId: uid,
      portfolioId: paperPortfolio.id,
      templateId: AI_STOCK_TRADER_STRATEGY_ID,
      botType: 'strategy_based',
      name: `Personal AI Trader (${validated.riskSpec.label})`,
      enabled: validated.enabled,
      config
    }
  })

  return getPersonalAiTraderState(uid, { prismaClient, env, now })
}

export function buildPersonalUsageGovernorForUser(userId, options = {}) {
  return createPersonalAiUsageGovernor({ userId, ...options })
}

/**
 * Settles queued simulated paper orders for a user's Personal AI Trader strictly
 * via `SimulatedBroker` (`processPendingAiExecutions`) and syncs CopilotProposal
 * statuses (`executed`), never contacting any external brokerage API.
 */
export async function settlePersonalAiTraderPaperOrders(
  userId,
  {
    currentSession = null,
    now = () => new Date(),
    prismaClient = prisma,
    engine = engineClient,
    priceResolver = null
  } = {}
) {
  const uid = String(userId ?? '').trim()
  if (!uid) throw new PersonalTraderConfigError('User authentication required')

  const botId = personalAiBotIdForUser(uid)
  const bot = await prismaClient.bot.findUnique({ where: { id: botId } })
  if (!bot || bot.deletedAt || bot.config?.mode !== 'paper') {
    return { ok: true, skipped: true, reason: 'personal_paper_bot_not_active', filledCount: 0 }
  }

  const effectiveNow = typeof now === 'function' ? now() : now
  const session = currentSession || getExpectedCompletedExchangeSession(effectiveNow)
  await reconcileDueCopilotProposals({
    userId: uid,
    prismaClient,
    now: () => effectiveNow,
    priceResolver
  })

  const fillResult = await processPendingAiExecutions(bot.id, {
    currentSession: session,
    prismaClient,
    engine
  })

  // Sync any newly filled executions back onto their originating CopilotProposal rows
  await reconcileDueCopilotProposals({
    userId: uid,
    prismaClient,
    now: () => effectiveNow,
    priceResolver
  })

  return {
    ok: true,
    session,
    botId: bot.id,
    filledCount: fillResult.filledExecutions?.length || 0,
    filledExecutions: fillResult.filledExecutions || [],
    failedExecutions: fillResult.failedExecutions || []
  }
}

/**
 * Runs one governed daily simulated cycle for a user's Personal AI Trader:
 * - Strictly simulated (`bot.config.mode === 'paper'` & `default_simulated_paper` portfolio).
 * - Enforces per-user monthly budget (`AI_USER_TRADER_MONTHLY_BUDGET_CENTS`) + `ENABLE_USER_AI_TRADERS=true`.
 * - Routes actionable decisions to `CopilotProposal` (`paper_veto_1s` / `require_approval`)
 *   or deterministic simulated paper orders (`autopilot`).
 */
export async function runPersonalAiTraderCycle(
  userId,
  {
    env = process.env,
    now = new Date(),
    session = null,
    prismaClient = prisma,
    engine = engineClient,
    provider = null,
    usageGovernor = null,
    externalEvidenceRegistry = null,
    riskEvaluator = undefined
  } = {}
) {
  const uid = String(userId ?? '').trim()
  if (!uid) throw new PersonalTraderConfigError('User authentication required')

  if (env.ENABLE_USER_AI_TRADERS !== 'true' || env.ENABLE_AI_PAID_CALLS !== 'true') {
    return { ok: true, skipped: true, reason: 'personal_ai_spending_not_enabled' }
  }

  const expected = getExpectedCompletedExchangeSession(now)
  const asOfSession = session || expected
  if (!isExchangeTradingDay(asOfSession)) {
    return { ok: true, skipped: true, reason: 'not_exchange_trading_day', asOfSession }
  }
  const feedStart = new Date(Date.parse(asOfSession + 'T00:00:00Z') - 7 * 86_400_000).toISOString().slice(0, 10)
  let lastSession = null
  try {
    const benchmark = await engine.getDailyBars('SPY', feedStart, asOfSession)
    lastSession = benchmark?.bars?.at(-1)?.[0] ?? null
  } catch {
    lastSession = null
  }
  if (lastSession !== asOfSession) {
    return { ok: true, skipped: true, reason: 'market_data_not_fresh', expected, asOfSession, lastSession }
  }

  const paperPortfolio = await ensureDefaultPaperPortfolio(uid, { prismaClient })
  if (paperPortfolio.accountKind !== 'default_simulated_paper') {
    throw new Error('Personal AI Trader must bind strictly to the user default simulated paper portfolio')
  }

  const bot = await prismaClient.bot.findUnique({ where: { id: personalAiBotIdForUser(uid) } })
  if (!bot || bot.deletedAt || !bot.enabled || bot.config?.mode !== 'paper' || bot.portfolioId !== paperPortfolio.id) {
    return { ok: true, skipped: true, reason: 'personal_paper_bot_disabled' }
  }

  const settlement = await settlePersonalAiTraderPaperOrders(uid, {
    currentSession: asOfSession,
    now: () => now,
    prismaClient,
    engine
  })

  const existingFills = await loadBotFills(bot.id, { prismaClient })
  const accounting = calculateFifoAccounting(existingFills)
  const positions = accounting?.openPositions || accounting?.positions || {}
  const heldSymbols = Object.entries(positions)
    .filter(([, p]) => Number(p.quantity) > 0)
    .map(([sym]) => sym)

  const screening = await screenAiStockUniverse({
    engine,
    session: asOfSession,
    symbols: bot.config.universe.symbols,
    heldSymbols,
    shortlistLimit: 12
  })
  if (!screening.eligibleCount && !heldSymbols.length) {
    return { ok: true, skipped: true, reason: 'no_eligible_candidates', asOfSession, settlement }
  }

  const portfolioSnapshot = await loadStockTraderPaperPortfolio({
    bot,
    screening,
    prismaClient,
    fillLoader: async () => existingFills,
    accountant: calculateFifoAccounting
  })

  const governor = usageGovernor || createPersonalAiUsageGovernor({
    userId: uid,
    prismaClient,
    env,
    now: () => now
  })

  const research = await runStockTraderResearch({
    bot,
    portfolio: paperPortfolio,
    screening,
    portfolioSnapshot,
    prismaClient,
    provider,
    usageGovernor: governor,
    engine,
    externalEvidenceRegistry
  })
  if (!research.ok) {
    return { ok: true, skipped: true, reason: research.reason, detail: research.detail ?? null, asOfSession, settlement }
  }

  const approvalMode = bot.config?.personalMandate?.approvalMode || 'paper_veto_1s'
  const maxOrders = Math.min(2, Number(bot.config?.execution?.maxOrdersPerCycle) || 2)
  const shortlistMap = new Map(screening.shortlist.map((r) => [r.symbol, r]))

  if (approvalMode === 'autopilot') {
    const orders = await queueStockTraderPaperOrders({
      bot,
      portfolio: paperPortfolio,
      research,
      screening,
      portfolioSnapshot,
      prismaClient,
      ...(riskEvaluator ? { riskEvaluator } : {})
    })
    return {
      ok: true,
      asOfSession,
      botId: bot.id,
      approvalMode,
      proposals: [],
      orders,
      settlement
    }
  }

  const proposals = []
  const rejectedProposals = []
  for (const intent of research.decision.actionable.slice(0, maxOrders)) {
    const candidate = shortlistMap.get(intent.symbol)
    const price = Number(candidate?.indicators?.price)
    if (!Number.isFinite(price) || price <= 0) {
      rejectedProposals.push({ symbol: intent.symbol, reason: 'missing_market_price' })
      continue
    }
    try {
      const created = await createCopilotProposal({
        userId: uid,
        bot,
        portfolio: paperPortfolio,
        signalSession: asOfSession,
        intent,
        referencePrice: price,
        approvalMode,
        prismaClient
      })
      proposals.push(created)
    } catch (err) {
      rejectedProposals.push({ symbol: intent.symbol, reason: err.code || err.message })
    }
  }

  return {
    ok: true,
    asOfSession,
    botId: bot.id,
    approvalMode,
    proposals,
    rejectedProposals,
    settlement
  }
}
