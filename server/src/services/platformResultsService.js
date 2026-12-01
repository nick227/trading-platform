/**
 * Recorded paper-trading results of TradeLoom's own platform bots — the public read.
 *
 * Every figure comes from simulated fills those bots actually recorded (Execution rows) marked at
 * Alpha Engine daily closes. Nothing here replays history: that is the strategy *backtest*
 * (strategyEvidenceService), which is published separately and labelled as such.
 *
 * Accounting reuses the canonical FIFO engine (botAccountingService.calculateFifoAccounting) at
 * each session's closes, so positions and realized/unrealized P&L match every other bot view.
 */
import { isRiskVariantBot } from './platformFleetService.js'
import prisma from '../loaders/prisma.js'
import { engineClient } from '../clients/engine.js'
import { calculateFifoAccounting, isBrokerFill, loadBotFills } from './botAccountingService.js'
import { readEmergencyStop } from './emergencyStopService.js'
import { isExchangeTradingDay } from '../utils/marketCalendar.js'

export const RESULT_TYPE = 'recorded_paper_trading'
export const DISCLOSURE =
  'Simulated paper trading by TradeLoom’s own bots, including losses. Fills are simulated at Alpha Engine ' +
  'daily prices; no real money or investor accounts are involved. Past results do not predict future results.'

/** Fewer recorded sessions than this is "limited history". */
export const ESTABLISHED_MIN_SESSIONS = 20
const DEFAULT_STARTING_CAPITAL = 10_000
const BENCHMARK = 'SPY'
const CACHE_MS = 5 * 60_000

const round2 = (n) => Math.round(n * 100) / 100
const pct = (n) => Math.round(n * 10000) / 100

/** First exchange session on or after a date (bots started on a weekend begin Monday). */
export function firstSessionOnOrAfter(date) {
  let d = String(date).slice(0, 10)
  for (let i = 0; i < 15 && !isExchangeTradingDay(d); i++) {
    d = new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
  }
  return d
}

const fillSession = (f) => f.simSession || new Date(f.filledAt || f.createdAt).toISOString().slice(0, 10)

/**
 * Pure: equity curve, benchmark and current snapshot from recorded fills and daily closes.
 * @param closes Map<symbol, Map<session, close>>; sessions = ascending exchange sessions to mark.
 */
export function buildRecordedPerformance({ startingCapital, sessions, fills, closes }) {
  const ordered = [...fills].filter(isBrokerFill).sort((a, b) =>
    fillSession(a).localeCompare(fillSession(b)) ||
    new Date(a.filledAt || 0) - new Date(b.filledAt || 0) || String(a.id).localeCompare(String(b.id)))

  const curve = []
  let cash = startingCapital
  let applied = 0
  let accounting = calculateFifoAccounting([])
  const lastClose = {}
  for (const session of sessions) {
    while (applied < ordered.length && fillSession(ordered[applied]) <= session) {
      const f = ordered[applied++]
      const gross = Number(f.filledQuantity) * Number(f.filledPrice)
      const costs = Number(f.fees ?? 0) + Number(f.commission ?? 0)
      cash += String(f.direction).toLowerCase() === 'buy' ? -gross - costs : gross - costs
    }
    const prices = {}
    for (const [sym, bySession] of closes) {
      const c = bySession.get(session)
      if (Number.isFinite(c)) lastClose[sym] = c
      if (lastClose[sym] !== undefined) prices[sym] = lastClose[sym]
    }
    if (applied) accounting = calculateFifoAccounting(ordered.slice(0, applied), { currentPrices: prices })
    let positionsValue = 0
    for (const [sym, p] of Object.entries(accounting.openPositions ?? {})) {
      if (p?.quantity > 0) positionsValue += p.quantity * (prices[sym] ?? p.avgPrice)
    }
    curve.push({ date: session, equity: round2(cash + positionsValue), cash: round2(cash), positionsValue: round2(positionsValue) })
  }

  const benchCloses = closes.get(BENCHMARK)
  const base = sessions.map((s) => benchCloses?.get(s)).find(Number.isFinite)
  let lastBench = base
  const benchmark = base ? sessions.map((s) => {
    const c = benchCloses.get(s)
    if (Number.isFinite(c)) lastBench = c
    return { date: s, equity: round2(startingCapital * (lastBench / base)) }
  }) : []

  let peak = startingCapital
  let maxDd = 0
  for (const p of curve) {
    peak = Math.max(peak, p.equity)
    maxDd = Math.max(maxDd, peak > 0 ? (peak - p.equity) / peak : 0)
  }
  const last = curve.at(-1)
  const equity = last?.equity ?? startingCapital
  const perf = accounting.performance
  const positions = Object.entries(accounting.openPositions ?? {})
    .filter(([, p]) => p?.quantity > 0)
    .map(([symbol, p]) => {
      const mark = Number.isFinite(lastClose[symbol]) ? lastClose[symbol] : null
      const marketValue = mark !== null ? round2(p.quantity * mark) : null
      const costBasis = round2(p.quantity * p.avgPrice)
      return {
        symbol, quantity: p.quantity, avgCost: round2(p.avgPrice), mark, marketValue, costBasis,
        unrealizedPnl: marketValue !== null ? round2(marketValue - costBasis) : null,
        unrealizedPct: marketValue !== null && costBasis > 0 ? pct((marketValue - costBasis) / costBasis) : null
      }
    })
    .sort((a, b) => a.symbol.localeCompare(b.symbol))

  return {
    asOf: last?.date ?? null,
    startingCapital,
    equity,
    cash: last?.cash ?? startingCapital,
    positionsValue: last?.positionsValue ?? 0,
    returnPct: pct((equity - startingCapital) / startingCapital),
    benchmark: { symbol: BENCHMARK, returnPct: benchmark.length ? pct(benchmark.at(-1).equity / startingCapital - 1) : null, curve: benchmark },
    realizedPnl: round2(perf?.realizedPnl ?? 0),
    unrealizedPnl: round2(positions.reduce((s, p) => s + (p.unrealizedPnl ?? 0), 0)),
    fees: round2(perf?.fees ?? 0),
    closedTrades: perf?.closedTrades ?? 0,
    winRate: perf?.winRate ?? null,
    maxDrawdownPct: pct(maxDd),
    fillCount: ordered.length,
    positions,
    curve,
    perExecutionPnl: accounting.perExecutionPnl ?? new Map()
  }
}

/** no_trades | limited | established — the UI explains each without hiding zeros. */
export function historyStateOf({ fillCount, sessionsTracked }) {
  if (!fillCount) return 'no_trades'
  return sessionsTracked >= ESTABLISHED_MIN_SESSIONS ? 'established' : 'limited'
}

// Public, plain-language reading of the bot's own activity log.
// Internal pipeline bookkeeping (stage timings, provider claim locks) is not public activity.
const INTERNAL_DETAIL = /^(\[Pipeline:|AI Research Request Claim)/

function activityOf(e) {
  if (INTERNAL_DETAIL.test(String(e.detail ?? ''))) return null
  const reason = e.metadata?.reason ?? e.metadata?.riskDecision?.reason ?? null
  switch (e.type) {
    case 'execution_created': return { kind: 'order', summary: e.detail }
    case 'execution_blocked_by_risk': return { kind: 'held_by_risk', summary: 'Risk check held the trade', reason }
    case 'execution_skipped': return { kind: 'waiting', summary: e.detail, reason }
    case 'decision_made': return { kind: 'decision', summary: e.detail }
    case 'signal_hold': return { kind: 'decision', summary: e.detail }
    case 'rule_triggered': return { kind: 'rule', summary: e.detail, reason }
    case 'bot_paused': return { kind: 'paused', summary: e.detail }
    case 'bot_resumed': return { kind: 'started', summary: e.detail }
    case 'error_occurred':
    case 'strategy_error': return { kind: 'error', summary: 'The bot could not complete a check', reason: null }
    default: return null
  }
}

/** Latest activity, one entry per (day, kind, summary): bots re-check often, the log should not. */
export function summarizeActivity(events, limit = 20) {
  const seen = new Set()
  const out = []
  for (const e of events) {
    const a = activityOf(e)
    if (!a) continue
    const day = new Date(e.createdAt).toISOString().slice(0, 10)
    const key = `${day}|${a.kind}|${a.summary}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ at: e.createdAt, ...a })
    if (out.length >= limit) break
  }
  return out
}

async function loadCloses(engine, symbols, start, end) {
  const closes = new Map()
  await Promise.all(symbols.map(async (sym) => {
    const res = await engine.getDailyBars(sym, start, end).catch(() => null)
    closes.set(sym, new Map((res?.bars ?? []).map((b) => [b[0], Number(b[4])])))
  }))
  return closes
}

/** Public platform bots: risk-sized paper variants are internal comparisons and never listed. */
async function platformBots(prismaClient, { includeVariants = false } = {}) {
  const bots = await prismaClient.bot.findMany({
    where: { userId: { startsWith: 'usr_platform_' }, deletedAt: null, templateId: { not: null } },
    orderBy: { createdAt: 'asc' }
  })
  return includeVariants ? bots : bots.filter((b) => !isRiskVariantBot(b))
}

/**
 * Admin: each fleet strategy's fixed-size bot next to its risk-sized paper variant (recorded paper results,
 * same method as the public results), plus how the variant sized its buys.
 */
export async function compareRiskSizing({ prismaClient = prisma, engine = engineClient, now = new Date() } = {}) {
  const today = now.toISOString().slice(0, 10)
  const all = await platformBots(prismaClient, { includeVariants: true })
  const byId = new Map(all.map((b) => [b.id, b]))
  const pairs = []
  for (const variant of all.filter(isRiskVariantBot)) {
    const fixed = byId.get(variant.config?.pairedBotId)
    const [v, f, sizing] = await Promise.all([
      computeBot(variant, { prismaClient, engine, today, detail: false }),
      fixed ? computeBot(fixed, { prismaClient, engine, today, detail: false }) : null,
      sizingStats(variant.id, prismaClient)
    ])
    const pick = (r) => r && ({ botId: r.botId, status: r.status, sessionsTracked: r.sessionsTracked, historyState: r.historyState,
      returnPct: r.returnPct, maxDrawdownPct: r.maxDrawdownPct, transactionCount: r.transactionCount, equity: r.equity,
      benchmark: r.benchmark })
    pairs.push({ templateId: variant.templateId, name: v.name, fixed: pick(f), riskSized: { ...pick(v), sizing } })
  }
  return { resultType: RESULT_TYPE, method: 'risk-sized paper variants vs fixed-size fleet bots (recorded paper trading)',
    note: 'Paper only. Sizing uses Alpha Engine normal-week ranges; neither bot is a recommendation.', pairs }
}

async function sizingStats(botId, prismaClient) {
  const events = await prismaClient.botEvent.findMany({
    where: { botId, type: { in: ['execution_created', 'execution_skipped'] } },
    orderBy: { createdAt: 'desc' }, take: 500, select: { type: true, metadata: true }
  })
  const sized = events.filter((e) => e.type === 'execution_created' && e.metadata?.riskSizing)
  const scales = sized.map((e) => Number(e.metadata.riskSizing.scale)).filter(Number.isFinite)
  const unavailable = events.filter((e) => e.type === 'execution_skipped' && e.metadata?.reason === 'risk_range_unavailable').length
  return { sizedOrders: sized.length, rangeUnavailableSkips: unavailable,
    scale: scales.length ? { min: Math.min(...scales), max: Math.max(...scales),
      mean: scales.reduce((a, b) => a + b, 0) / scales.length, last: scales[0] } : null }
}

async function computeBot(bot, { prismaClient, engine, today, detail }) {
  const [template, owner, allFills, lastEvent] = await Promise.all([
    prismaClient.botTemplate.findUnique({ where: { id: bot.templateId } }),
    prismaClient.user.findUnique({ where: { id: bot.userId }, select: { riskSettings: true } }),
    loadBotFills(bot.id, { prismaClient }),
    prismaClient.botEvent.findFirst({
      where: { botId: bot.id, type: { notIn: ['bot_paused', 'bot_resumed', 'bot_stopped'] } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true }
    })
  ])
  // Forward results only: historical replays are research, not this bot's record.
  const fills = allFills.filter((f) => f.sourceType !== 'AI_REPLAY')
  const startingCapital = Number(bot.config?.allocatedAmount) > 0 ? Number(bot.config.allocatedAmount) : DEFAULT_STARTING_CAPITAL
  const startSession = firstSessionOnOrAfter(new Date(bot.createdAt).toISOString())
  const symbols = [...new Set([BENCHMARK, ...fills.map((f) => String(f.ticker).toUpperCase())])]
  const closes = await loadCloses(engine, symbols, startSession, today)
  const sessions = [...(closes.get(BENCHMARK)?.keys() ?? [])].filter((s) => s >= startSession).sort()
  const perf = buildRecordedPerformance({ startingCapital, sessions, fills, closes })
  const stop = readEmergencyStop(owner?.riskSettings)
  const lastFill = fills.at(-1) ?? null

  const summary = {
    templateId: bot.templateId,
    botId: bot.id,
    name: template?.name ?? bot.name,
    description: template?.description ?? null,
    resultType: RESULT_TYPE,
    kind: bot.botType === 'strategy_based' ? 'ai' : 'rules',
    status: stop.active ? 'stopped' : bot.enabled ? 'running' : 'paused',
    startedAt: bot.createdAt,
    startSession,
    asOf: perf.asOf,
    sessionsTracked: sessions.length,
    historyState: historyStateOf({ fillCount: perf.fillCount, sessionsTracked: sessions.length }),
    startingCapital,
    equity: perf.equity,
    cash: perf.cash,
    returnPct: perf.returnPct,
    benchmark: { symbol: perf.benchmark.symbol, returnPct: perf.benchmark.returnPct },
    realizedPnl: perf.realizedPnl,
    unrealizedPnl: perf.unrealizedPnl,
    maxDrawdownPct: perf.maxDrawdownPct,
    winRate: perf.winRate,
    closedTrades: perf.closedTrades,
    transactionCount: perf.fillCount,
    openPositions: perf.positions.length,
    lastTransactionAt: lastFill?.filledAt ?? null,
    lastEvaluationAt: lastEvent?.createdAt ?? null
  }
  if (!detail) return summary

  const events = await prismaClient.botEvent.findMany({
    where: { botId: bot.id },
    orderBy: { createdAt: 'desc' },
    take: 400,
    select: { type: true, detail: true, metadata: true, createdAt: true }
  })
  const rules = await prismaClient.botRule.findMany({ where: { botId: bot.id }, orderBy: { createdAt: 'asc' } })
  return {
    ...summary,
    disclosure: DISCLOSURE,
    positions: perf.positions,
    transactions: [...fills].reverse().map((f) => ({
      id: f.id,
      session: fillSession(f),
      filledAt: f.filledAt,
      symbol: String(f.ticker).toUpperCase(),
      side: String(f.direction).toLowerCase(),
      quantity: Number(f.filledQuantity),
      price: round2(Number(f.filledPrice)),
      value: round2(Number(f.filledQuantity) * Number(f.filledPrice)),
      fees: round2(Number(f.fees ?? 0) + Number(f.commission ?? 0)),
      realizedPnl: String(f.direction).toLowerCase() === 'sell' ? round2(perf.perExecutionPnl.get(f.id) ?? 0) : null
    })),
    curve: perf.curve,
    benchmark: perf.benchmark,
    fees: perf.fees,
    activity: summarizeActivity(events),
    configuration: {
      symbols: bot.config?.tickers ?? [],
      capital: startingCapital,
      maxOrderNotional: bot.config?.maxOrderNotional ?? null,
      direction: bot.config?.direction ?? null,
      rules: rules.filter((r) => r.enabled).map((r) => ({ name: r.name, type: r.type, config: r.config })),
      exitRules: bot.config?.exit?.rules ?? []
    }
  }
}

let cache = { at: 0, list: null }

/** Every platform bot's recorded results (cached briefly; marks change once a day). */
export async function listPlatformResults({ prismaClient = prisma, engine = engineClient, now = new Date(), useCache = true } = {}) {
  if (useCache && cache.list && now - cache.at < CACHE_MS) return cache.list
  const today = now.toISOString().slice(0, 10)
  const bots = await platformBots(prismaClient)
  const results = await Promise.all(bots.map((b) => computeBot(b, { prismaClient, engine, today, detail: false })))
  const list = {
    resultType: RESULT_TYPE,
    disclosure: DISCLOSURE,
    asOf: results.map((r) => r.asOf).filter(Boolean).sort().at(-1) ?? null,
    bots: results
  }
  if (useCache) cache = { at: now.getTime(), list }
  return list
}

/** One platform bot (by its strategy's templateId) with positions, transactions, curve and activity. */
export async function getPlatformResult(templateId, { prismaClient = prisma, engine = engineClient, now = new Date() } = {}) {
  const bot = (await platformBots(prismaClient)).find((b) => b.templateId === templateId)
  if (!bot) return null
  return computeBot(bot, { prismaClient, engine, today: now.toISOString().slice(0, 10), detail: true })
}

export function clearPlatformResultsCache() { cache = { at: 0, list: null } }
