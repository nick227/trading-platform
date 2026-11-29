/**
 * Read-only public snapshot for the platform-owned flagship paper bot.
 * Never creates a bot, invokes a provider, or publishes private account data.
 */
import prisma from '../../loaders/prisma.js'
import { engineClient } from '../../clients/engine.js'
import { calculateFifoAccounting, loadBotFills } from '../botAccountingService.js'
import { AI_STOCK_TRADER_PLATFORM_BOT_ID, AI_STOCK_TRADER_STRATEGY_ID } from './strategies/aiStockTraderStrategy.js'
import { storedDecision } from './researchBundle.js'
import { buildPositionTheses } from './positionThesis.js'
import { publicSimulatedValidation, publishSimulatedComparison } from './simulatedComparison.js'
import { readAiBotBrief } from './aiBotBrief.js'

const finite = value => value !== null && value !== undefined && Number.isFinite(Number(value)) ? Number(value) : null

export async function readPublicStockTraderDashboard({
  prismaClient = prisma,
  engine = engineClient,
  fillLoader = loadBotFills,
  accountant = calculateFifoAccounting,
  env = process.env,
  comparisonInput = null
} = {}) {
  const bot = await prismaClient.bot.findUnique({ where: { id: AI_STOCK_TRADER_PLATFORM_BOT_ID } })
  if (!bot || bot.templateId !== AI_STOCK_TRADER_STRATEGY_ID || bot.deletedAt) {
    return {
      status: 'not_initialized', simulated: true, name: 'AI Stock Trader',
      research: [], orders: [], positions: [], performance: null,
      brief: readAiBotBrief({ bot: null, env, accountKind: 'simulated' })
    }
  }
  const [fills, executions, events] = await Promise.all([
    fillLoader(bot.id, { prismaClient }),
    prismaClient.execution.findMany({
      where: { botId: bot.id }, orderBy: { createdAt: 'desc' }, take: 40
    }),
    prismaClient.botEvent.findMany({
      where: { botId: bot.id, type: 'decision_made' }, orderBy: { createdAt: 'desc' }, take: 100
    })
  ])
  if (!Array.isArray(fills)) throw new Error('Paper fill history unavailable')

  const preliminary = accountant(fills)
  const currentPrices = {}
  const priceDates = {}
  for (const ticker of Object.keys(preliminary.openPositions || {}).sort()) {
    const close = await engine.getSessionClose(ticker).catch(() => null)
    const price = finite(close?.close)
    if (price > 0 && typeof close?.session === 'string') {
      currentPrices[ticker] = price
      priceDates[ticker] = close.session
    }
  }
  const accounting = accountant(fills, { currentPrices })
  const positionTheses = buildPositionTheses({
    researchEvents: events,
    fills,
    paused: bot.enabled !== true
  })
  const openThesis = new Map(positionTheses.filter(row => row.status === 'open').map(row => [row.symbol, row]))
  const positions = Object.values(accounting.openPositions || {}).map(p => ({
    symbol: p.ticker,
    quantity: finite(p.quantity),
    averageCost: finite(p.avgPrice),
    lastPrice: finite(p.currentPrice),
    asOfSession: priceDates[p.ticker] || null,
    marketValue: finite(p.currentPrice) === null ? null : Number((p.quantity * p.currentPrice).toFixed(2)),
    unrealizedPnl: finite(p.unrealizedPnl),
    whyOpen: openThesis.get(p.ticker)?.whyOpen ?? null
  })).sort((a,b) => a.symbol.localeCompare(b.symbol))
  const capital = finite(bot.config?.allocatedAmount)
  const performance = accounting.hasFills ? {
    realizedPnl: finite(accounting.performance?.realizedPnl),
    unrealizedPnl: finite(accounting.performance?.unrealizedPnl),
    totalPnl: finite(accounting.performance?.totalPnl),
    fillCount: accounting.fillCount,
    closedTrades: accounting.performance?.closedTrades ?? null,
    winRate: finite(accounting.performance?.winRate),
    totalEquity: capital !== null && finite(accounting.performance?.totalPnl) !== null
      ? Number((capital + accounting.performance.totalPnl - (accounting.performance.fees || 0)).toFixed(2)) : null
  } : null
  const research = events.filter(e => e.metadata?.status === 'completed' && storedDecision(e)?.decisions)
    .slice(0, 10)
    .map(e => {
      const decision = storedDecision(e)
      const bundle = e.metadata.researchBundle
      return {
      id: e.id,
      createdAt: e.createdAt,
      asOfSession: decision.asOfSession,
      marketSummary: decision.marketSummary,
      model: bundle?.returnedModel || e.metadata.model || null,
      definitionVersion: bundle?.definitionVersion || e.metadata.definitionVersion || null,
      promptVersion: bundle?.promptVersion || e.metadata.promptVersion || null,
      evidenceReferences: Array.isArray(bundle?.evidenceReferences) ? bundle.evidenceReferences : [],
      investigation: e.metadata.investigation ? {
        focus: String(e.metadata.investigation.plan?.focus || '').slice(0, 300),
        toolsUsed: [...new Set((e.metadata.investigation.toolTrace || [])
          .map(item => item.toolId).filter(id => typeof id === 'string'))].slice(0, 10),
        toolCalls: Number(e.metadata.investigation.toolUsage?.calls) || 0,
        modelCalls: Number(e.metadata.investigation.providerCalls) || 0,
        priorResearchCycles: Array.isArray((bundle?.snapshot || e.metadata.snapshot)?.memory?.history)
          ? (bundle?.snapshot || e.metadata.snapshot).memory.history.length : 0
      } : null,
      decisions: decision.decisions.map(d => ({
        symbol: d.symbol, action: d.action, confidence: finite(d.confidence),
        thesis: d.thesis, evidence: Array.isArray(d.evidence) ? d.evidence : [],
        risks: Array.isArray(d.risks) ? d.risks : []
      }))
    }})

  const dynCfg = bot.config?.universe?.dynamicDiscovery
  const dynamicDiscoveryEnabled = env?.AI_STOCK_TRADER_DYNAMIC_DISCOVERY === 'true'
    ? true
    : env?.AI_STOCK_TRADER_DYNAMIC_DISCOVERY === 'false'
      ? false
      : Boolean(dynCfg?.enabled)

  const simulatedValidation = comparisonInput
    ? publicSimulatedValidation(publishSimulatedComparison({ audience: 'flagship', events, ...comparisonInput }))
    : null
  const orders = executions.map(e => ({
    id: e.id, symbol: e.ticker, direction: e.direction, quantity: finite(e.quantity),
    status: e.status, intentSession: e.simSession,
    filledPrice: finite(e.filledPrice), filledQuantity: finite(e.filledQuantity),
    filledAt: e.filledAt, createdAt: e.createdAt
  }))
  const latestDecision = research.flatMap(cycle => cycle.decisions || []).find(row => row.thesis)
  const brief = readAiBotBrief({
    bot,
    queuedOrdersCount: orders.filter(order => ['queued', 'submitted', 'processing'].includes(order.status)).length,
    openPositionsCount: positions.length,
    researchedSymbols: [...new Set(research.flatMap(cycle => (cycle.decisions || []).map(row => row.symbol)))],
    decision: latestDecision ? { symbol: latestDecision.symbol, action: latestDecision.action, why: latestDecision.thesis } : null,
    positions: positions.filter(position => position.whyOpen).map(position => ({ symbol: position.symbol, whyOpen: position.whyOpen })),
    benchmark: simulatedValidation,
    accountKind: 'simulated',
    env
  })

  return {
    status: bot.enabled ? 'enabled' : 'paused',
    simulated: true,
    name: bot.name,
    botId: bot.id,
    capitalAllocated: capital,
    universePolicy: {
      baseSymbolsCount: Array.isArray(bot.config?.universe?.symbols) ? bot.config.universe.symbols.length : 10,
      dynamicDiscoveryEnabled,
      maxPromotions: Number(dynCfg?.maxPromotions) || 5
    },
    research,
    positions,
    positionTheses,
    simulatedValidation,
    brief,
    performance,
    orders
  }
}
