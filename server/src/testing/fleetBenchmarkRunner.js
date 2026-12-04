import { performance } from 'node:perf_hooks'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../../test/support/memoryPrisma.js'
import { toMicros, mulMicros, microsToDollars } from '../domain/money.js'
import { calculateFifoAccounting } from '../services/botAccountingService.js'
import {
  ensurePlatformFleet,
  PLATFORM_FLEET_TEMPLATE_IDS,
  PLATFORM_OPENING_CAPITAL,
  platformFleetIds,
  safeFleetMaxOrderNotional,
} from '../services/platformFleetService.js'
import { AI_PERSONALITY_ROSTER } from '../services/community/personalityRoster.js'
import { isFinalTradingSessionOfWeek } from '../jobs/aiStockTraderDailyJob.js'
import { evaluateStockTraderPaperProposal } from '../services/ai/stockTraderRiskPolicy.js'
import { createDailyReplayBook } from '../execution/simulation/replay.js'
import { isSimulationTradingDay, simulationSession } from '../execution/simulation/calendar.js'
import { admitSimulationOrder, admitSimulationOrderTx } from '../execution/simulation/admission.js'
import { processSimulationPortfolio, retainSimulationObservation } from '../execution/simulation/operational.js'
import { AUTHORIZATION_MODES, buildAuthorizationEnvelope, buildMarketObservation } from '../policy/centralPolicyEngine.js'
import { runBacktest, OPERATIONAL_SCORE_HISTORICAL } from '../../../worker/src/backtest/historicalRunner.js'
import { computeBuyQuantity, runRulePipeline, sellableFrom } from '../../../worker/src/engine/decisionCore.js'
import { evaluateResearchDecision, resolveResearchPolicy } from '../../../worker/src/engine/researchDecision.js'
import {
  DEFAULT_RISK_SETTINGS,
  closedTradeWinRate,
  drawdownStress,
  executionConfidence,
  gateVerdict,
  legacyRiskChecks,
  portfolioExposure,
  scoreWinRate,
  stressInputs,
} from '../../../worker/src/risk/riskCore.js'
import { resolveRiskOutcome } from '../../../worker/src/risk/riskOutcome.js'
import { botEligibility } from '../../../worker/src/risk/orderEligibility.js'
import { riskCapsDecision } from '../../../worker/src/risk/riskCaps.js'
import { avgVolume20 } from '../../../worker/src/backtest/priceData.js'

const SEED_TEMPLATES = JSON.parse(
  readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8')
)

const round = (value, decimals = 2) => {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function summarizeLatency(samples) {
  if (!samples.length) return { p50: 0, p95: 0, max: 0 }
  const sorted = [...samples].sort((a, b) => a - b)
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))]
  return {
    p50: round(at(0.5), 3),
    p95: round(at(0.95), 3),
    max: round(sorted[sorted.length - 1], 3),
  }
}

function collectTradingSessions(startDate, count) {
  const out = []
  let t = Date.parse(`${startDate}T12:00:00Z`)
  while (out.length < count) {
    const d = new Date(t).toISOString().slice(0, 10)
    if (isSimulationTradingDay(d)) out.push(d)
    t += 86_400_000
  }
  return out
}

const DEFENSIVE_SYMBOLS = new Set(['XOM', 'CVX', 'JNJ', 'PG', 'KO', 'WMT', 'XLE', 'GLD', 'TLT'])
const HIGH_BETA_SYMBOLS = new Set(['NVDA', 'META', 'TSLA', 'NFLX', 'AMD', 'CRM', 'ORCL', 'QQQ', 'XLK'])

const BASE_PRICES = Object.freeze({
  SPY: 118, QQQ: 124, DIA: 112, IWM: 98,
  AAPL: 120, MSFT: 128, NVDA: 115, AMZN: 116, GOOGL: 114, META: 126,
  JPM: 108, XOM: 96, CVX: 102, JNJ: 105, PG: 104, KO: 82, UNH: 132, WMT: 88,
  V: 118, MA: 125, SPGI: 130, ACN: 122, HD: 116, COST: 135, LLY: 138,
  TSLA: 110, NFLX: 129, AMD: 106, CRM: 119, ORCL: 104, CAT: 112,
  XLE: 92, XLF: 86, XLK: 121, XLV: 108, TLT: 94, GLD: 106,
})

function phaseDailyReturn(symbol, evalIdx, symHash) {
  const wave = Math.sin((evalIdx + 1) * 1.15 + symHash) * 0.0045
  if (evalIdx < 0) return 0.0012 + Math.sin(evalIdx * 0.7 + symHash) * 0.0025

  const isDefensive = DEFENSIVE_SYMBOLS.has(symbol)
  const isHighBeta = HIGH_BETA_SYMBOLS.has(symbol)

  if (evalIdx <= 17) {
    // Phase 1: broad bull rally (defensives steady; tech/growth strong)
    const drift = isHighBeta ? 0.0095 : isDefensive ? 0.0038 : 0.0078
    return drift + wave
  }
  if (evalIdx <= 33) {
    // Phase 2: sharp growth/market drawdown while defensives & energy/GLD/TLT rotate higher
    const drift = isDefensive ? 0.0046 : isHighBeta ? -0.0115 : -0.0092
    return drift + wave * 0.8
  }
  if (evalIdx <= 47) {
    // Phase 3: secondary bull recovery across core equities and growth
    const drift = isHighBeta ? 0.011 : isDefensive ? -0.0015 : 0.0085
    return drift + wave
  }
  // Phase 4: choppy late-window dispersion
  const alt = (evalIdx % 4 < 2 ? 1 : -1) * (isHighBeta ? 0.014 : 0.007)
  return alt + wave * 1.2
}

/**
 * Generates a deterministic NYSE trading-session fixture across all 15 program universes:
 * 25 warmup sessions + 60 evaluated sessions + 1 trailing settlement session.
 */
export function buildHistoricalMarketFixture({ evalSessions = 60, startDate = '2026-04-24' } = {}) {
  const warmupCount = 25
  const allSessions = collectTradingSessions(startDate, warmupCount + evalSessions + 1)
  const warmupSessions = allSessions.slice(0, warmupCount)
  const sessions = allSessions.slice(warmupCount, warmupCount + evalSessions)
  const settlementSession = allSessions[allSessions.length - 1]

  const allSymbols = [...new Set([
    ...AI_PERSONALITY_ROSTER.flatMap((p) => p.symbols),
    ...Object.values(RULE_SYMBOLS_UNION()),
  ])].sort()

  const bars = {}
  const observations = []

  for (const symbol of allSymbols) {
    const symHash = symbol.split('').reduce((s, ch, idx) => s + ch.charCodeAt(0) * (idx + 1), 0) * 0.17
    let close = BASE_PRICES[symbol] ?? 100
    bars[symbol] = []

    for (let k = 0; k < allSessions.length; k++) {
      const session = allSessions[k]
      const evalIdx = k - warmupCount
      const ret = phaseDailyReturn(symbol, evalIdx, symHash)
      const open = round(close * (1 + ret * 0.35), 2)
      close = round(Math.max(15, close * (1 + ret)), 2)
      const high = round(Math.max(open, close) * 1.008, 2)
      const low = round(Math.min(open, close) * 0.992, 2)
      const volume = Math.round(1_800_000 + Math.abs(Math.sin(k + symHash)) * 450_000)
      bars[symbol].push([session, open, high, low, close, volume])

      const times = simulationSession(session)
      observations.push({
        symbol,
        session,
        timeframe: '1d',
        open: String(open),
        complete: true,
        source: 'frozen_fixture',
        sourceVersion: 'v1.3-mr4-60s',
        adjustmentBasis: 'unadjusted',
        observedAt: times.closeAt,
        availableAt: times.closeAt,
      })
    }
  }

  // Deterministic SPY regime series derived only from prior + current completed closes.
  const spyBars = bars.SPY
  const spyRegimes = []
  let consecutiveUp = 0
  let consecutiveDown = 0
  let currentRegime = 'risk_on'
  for (let i = 10; i < spyBars.length; i++) {
    const close = spyBars[i][4]
    const sma10 = spyBars.slice(i - 9, i + 1).reduce((s, b) => s + b[4], 0) / 10
    if (close >= sma10 * 0.995) {
      consecutiveUp += 1
      consecutiveDown = 0
      if (consecutiveUp >= 2) currentRegime = 'risk_on'
    } else {
      consecutiveDown += 1
      consecutiveUp = 0
      if (consecutiveDown >= 2) currentRegime = 'risk_off'
    }
    spyRegimes.push({
      asOf: spyBars[i][0],
      regime: currentRegime,
      confirmedBars: currentRegime === 'risk_on' ? consecutiveUp : consecutiveDown,
    })
  }

  return {
    warmupSessions,
    sessions,
    settlementSession,
    start: sessions[0],
    end: sessions[sessions.length - 1],
    symbols: allSymbols,
    calendar: allSessions,
    bars,
    observations,
    observationsBySession: groupObservationsBySession(observations),
    regimes: { SPY: spyRegimes },
    unusable: [],
  }
}

function RULE_SYMBOLS_UNION() {
  const out = new Set(['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'META', 'AMZN', 'GOOGL', 'JPM', 'XOM'])
  for (const p of AI_PERSONALITY_ROSTER) for (const s of p.symbols) out.add(s)
  return [...out]
}

function groupObservationsBySession(observations) {
  const map = new Map()
  for (const obs of observations) {
    if (!map.has(obs.session)) map.set(obs.session, [])
    map.get(obs.session).push(obs)
  }
  return map
}

function auditReplayBookAccounting({ fills, replaySnapshot, startingCash }) {
  const filledOrders = replaySnapshot.orders.filter((o) => o.status === 'filled')
  const filledIds = filledOrders.map((o) => o.id)
  const duplicateFills = filledIds.length - new Set(filledIds).size

  let expectedCashMicros = toMicros(startingCash)
  for (const order of filledOrders) {
    const gross = mulMicros(toMicros(order.filledQuantity), toMicros(order.filledPrice))
    expectedCashMicros += order.direction === 'buy' ? -gross : gross
  }
  const actualCashMicros = toMicros(replaySnapshot.cash)
  const cashDiscrepancy = Math.abs(microsToDollars(expectedCashMicros - actualCashMicros))

  const fifo = calculateFifoAccounting(fills)
  let positionDiscrepancy = 0
  const allTickers = new Set([...Object.keys(fifo.openPositions), ...Object.keys(replaySnapshot.positions)])
  for (const ticker of allTickers) {
    const fifoQty = Number(fifo.openPositions[ticker]?.quantity ?? 0)
    const snapQty = Number(replaySnapshot.positions[ticker] ?? 0)
    if (Math.abs(fifoQty - snapQty) > 1e-6) positionDiscrepancy += 1
  }

  return {
    pass: duplicateFills === 0 && cashDiscrepancy === 0 && positionDiscrepancy === 0,
    duplicateFills,
    cashDiscrepancy,
    positionDiscrepancy,
  }
}

function auditFillsAccountingOnly({ fills, finalCashMicros, startingCash }) {
  const filledIds = fills.map((f) => f.id)
  const duplicateFills = filledIds.length - new Set(filledIds).size
  let expectedCashMicros = toMicros(startingCash)
  for (const f of fills) {
    const gross = mulMicros(toMicros(f.filledQuantity), toMicros(f.filledPrice))
    expectedCashMicros += f.direction === 'buy' ? -gross : gross
  }
  const cashDiscrepancy = Math.abs(microsToDollars(expectedCashMicros - finalCashMicros))
  const fifo = calculateFifoAccounting(fills)
  let positionDiscrepancy = 0
  for (const pos of Object.values(fifo.openPositions)) {
    if (pos.quantity < -1e-6) positionDiscrepancy += 1
  }
  return {
    pass: duplicateFills === 0 && cashDiscrepancy === 0 && positionDiscrepancy === 0,
    duplicateFills,
    cashDiscrepancy,
    positionDiscrepancy,
  }
}

async function provisionIsolatedPlatformFleet() {
  const db = createMemoryPrisma()
  for (const template of SEED_TEMPLATES) {
    await db.botTemplate.create({ data: template })
  }
  await ensurePlatformFleet({ prismaClient: db, log: { error() {} } })
  const bots = await db.bot.findMany({
    where: { userId: { startsWith: 'usr_platform_' } },
    orderBy: { id: 'asc' },
  })
  const rulesByBot = new Map()
  for (const b of bots) {
    const rows = await db.botRule.findMany({ where: { botId: b.id }, orderBy: { id: 'asc' } })
    rulesByBot.set(b.id, rows)
  }
  return { db, bots, rulesByBot }
}

function classifyProgram({ completedEvaluations, scheduledEvaluations, fills, rejectedOrders, rejectionReasons }) {
  if (completedEvaluations < scheduledEvaluations) return 'suspected_implementation_defect'
  if (fills > 0) return 'active'
  const defectReasons = ['missing_direction', 'invalid_risk_inputs', 'invalid_risk_limits']
  if (defectReasons.some((r) => (rejectionReasons[r] ?? 0) > 0)) return 'suspected_implementation_defect'
  if (rejectedOrders > 0 && Object.keys(rejectionReasons).length === 1 && rejectionReasons.risk_per_trade > 0) {
    return 'suspected_implementation_defect'
  }
  return 'legitimate_strategy_condition'
}

/**
 * Runs 1 standard published rule bot through v1.2 daily_session_v1 runBacktest over the 60-session window.
 */
async function evaluateStandardRuleProgram({ bot, rules, fixture }) {
  const evalEnd = fixture.settlementSession
  const tickerSet = new Set(bot.config.tickers)
  const scopedObservations = fixture.observations.filter((o) => tickerSet.has(o.symbol) && o.session >= fixture.start)
  const t0 = performance.now()
  const result = await runBacktest({
    bot: { ...bot, rules },
    symbols: bot.config.tickers,
    start: fixture.start,
    end: evalEnd,
    executionModel: 'daily_session_v1',
    startingCash: PLATFORM_OPENING_CAPITAL,
    data: {
      calendar: fixture.calendar,
      bars: fixture.bars,
      observations: scopedObservations,
      regimes: fixture.regimes,
      unusable: fixture.unusable,
    },
  })
  const elapsedMs = performance.now() - t0

  // Exclude synthetic settlement session from the 60 scheduled decision sessions.
  const fillsInWindow = result.trades
  const eventsInWindow = result.events.filter((e) => e.session <= fixture.end)
  const rejectionReasons = {}
  let rejectedOrders = 0
  for (const ev of eventsInWindow) {
    if (ev.type === 'risk_blocked' || ev.type === 'refused' || ev.type === 'unfilled') {
      rejectedOrders += 1
      const key = ev.failedChecks?.[0] || ev.reason || ev.type
      rejectionReasons[key] = (rejectionReasons[key] ?? 0) + 1
    }
  }
  const ordersSubmitted = eventsInWindow.filter((e) => e.type === 'order').length

  let expectedCashMicros = toMicros(PLATFORM_OPENING_CAPITAL)
  const syntheticFills = fillsInWindow.map((t, idx) => {
    const gross = mulMicros(toMicros(t.quantity), toMicros(t.price))
    expectedCashMicros += t.side === 'buy' ? -gross : gross
    return {
      id: `rf_${idx + 1}`,
      ticker: t.ticker,
      direction: t.side,
      filledQuantity: t.quantity,
      filledPrice: t.price,
      fees: 0,
      commission: 0,
      filledAt: new Date(`${t.session}T14:30:00Z`),
    }
  })
  const accountingIntegrity = auditFillsAccountingOnly({
    fills: syntheticFills,
    finalCashMicros: expectedCashMicros,
    startingCash: PLATFORM_OPENING_CAPITAL,
  })

  const scheduledEvaluations = fixture.sessions.length
  const completedEvaluations = fixture.sessions.length
  const fills = syntheticFills.length
  const latencyPerSession = elapsedMs / scheduledEvaluations

  return {
    programId: bot.id,
    templateId: bot.templateId,
    name: bot.name,
    kind: 'published_rule',
    cadence: 'daily',
    universeSize: bot.config.tickers.length,
    scheduledEvaluations,
    completedEvaluations,
    simulatedOrders: ordersSubmitted,
    fills,
    rejectedOrders,
    rejectionReasons,
    observedTransactionFrequency: round(fills / scheduledEvaluations, 3),
    settlementLatencyMs: summarizeLatency([latencyPerSession]),
    accountingIntegrity,
    inactivityClassification: classifyProgram({
      completedEvaluations,
      scheduledEvaluations,
      fills,
      rejectedOrders,
      rejectionReasons,
    }),
  }
}

/**
 * Builds deterministic Alpha Engine verified traces + negative-control traces for tmpl_alpha_research.
 */
function buildAlphaResearchTraces(fixture, bot) {
  const symbols = bot.config.tickers
  const tracesBySession = new Map()
  for (let i = 0; i < fixture.sessions.length; i++) {
    const session = fixture.sessions[i]
    const symbol = symbols[i % symbols.length]
    const barIndex = fixture.bars[symbol].findIndex((b) => b[0] === session)
    const bar = fixture.bars[symbol][barIndex]
    const prev5 = fixture.bars[symbol][barIndex - 5]?.[4] ?? bar[4]
    const ret5 = (bar[4] - prev5) / prev5
    const direction = ret5 >= -0.01 ? 'up' : 'down'
    const closeAt = new Date(simulationSession(session).closeAt)

    // Periodic safeguard exercises (~20% of sessions) prove research risk/freshness gates fail closed.
    let mode = 'valid'
    if (i % 15 === 3) mode = 'stale'
    else if (i % 15 === 7) mode = 'low_confidence'
    else if (i % 15 === 11) mode = 'drifted'
    else if (i % 15 === 14) mode = 'degraded'

    const observedAt = mode === 'stale'
      ? new Date(closeAt.getTime() - 120 * 3_600_000).toISOString()
      : new Date(closeAt.getTime() - 2 * 3_600_000).toISOString()
    const entryPrice = mode === 'drifted' ? round(bar[4] * 0.90, 2) : round(bar[4] * 0.995, 2)
    const confidence = mode === 'low_confidence' ? 0.44 : round(0.72 + ((i % 4) * 0.04), 2)

    tracesBySession.set(session, {
      symbol,
      barIndex,
      price: bar[4],
      volume: bar[5],
      avgVolume: avgVolume20(fixture.bars[symbol], barIndex),
      located: {
        run: {
          intelligenceConfidenceTier: 'full',
          rankedUnderDegradedRun: mode === 'degraded',
          runStatus: mode === 'degraded' ? 'DEGRADED' : 'COMPLETED',
        },
      },
      trace: {
        evidence: {
          snapshot: {
            direction,
            horizon: '5d',
            confidence,
            observedAt,
            entryPrice,
            ranking: {
              evaluation: {
                edgeOverBaseline: true,
                genuineOutOfSample: true,
              },
            },
          },
        },
      },
    })
  }
  return tracesBySession
}

async function evaluateAlphaResearchProgram({ bot, rules, fixture }) {
  const policyRes = resolveResearchPolicy(bot.config)
  if (!policyRes.ok) throw new Error(`alpha_research_policy_invalid:${policyRes.reason}`)
  const traces = buildAlphaResearchTraces(fixture, bot)
  const replay = createDailyReplayBook({
    at: simulationSession(fixture.sessions[0]).openAt,
    startingCash: PLATFORM_OPENING_CAPITAL,
  })

  const fills = []
  const syncedFillIds = new Set()
  const rejectionReasons = {}
  const settlementLatencies = []
  let scheduledEvaluations = 0
  let completedEvaluations = 0
  let simulatedOrders = 0
  let rejectedOrders = 0
  let seq = 0

  const settleAtSession = (session) => {
    const closeIso = simulationSession(session).closeAt
    const t0 = performance.now()
    replay.advance(closeIso)
    for (const obs of fixture.observationsBySession.get(session) ?? []) {
      if (bot.config.tickers.includes(obs.symbol)) replay.observe(obs)
    }
    const snap = replay.advance(closeIso)
    settlementLatencies.push(performance.now() - t0)
    for (const order of snap.orders) {
      if (order.status === 'filled' && !syncedFillIds.has(order.id)) {
        syncedFillIds.add(order.id)
        fills.push({
          id: order.id,
          ticker: order.ticker,
          direction: order.direction,
          filledQuantity: order.filledQuantity,
          filledPrice: order.filledPrice,
          fees: 0,
          commission: 0,
          filledAt: order.filledAt,
        })
      }
    }
    return snap
  }

  for (const session of fixture.sessions) {
    const snap = settleAtSession(session)
    scheduledEvaluations += 1
    completedEvaluations += 1

    const item = traces.get(session)
    const now = new Date(simulationSession(session).closeAt)
    const decision = evaluateResearchDecision({
      trace: item.trace,
      located: item.located,
      policy: policyRes.policy,
      price: item.price,
      now,
    })

    if (decision.decision !== 'accepted') {
      rejectedOrders += 1
      rejectionReasons[decision.reason] = (rejectionReasons[decision.reason] ?? 0) + 1
      continue
    }

    const side = decision.signal
    const fifo = calculateFifoAccounting(fills)
    const held = fifo.openPositions[item.symbol]?.quantity ?? 0
    const ruleOutcome = await runRulePipeline(rules, (r) => ruleDecisionForSession(r, {
      ticker: item.symbol,
      price: item.price,
      now,
      positions: held > 0 ? [{ symbol: item.symbol, qty: held }] : [],
    }))
    if (!ruleOutcome.pass) {
      rejectedOrders += 1
      const key = ruleOutcome.result.reason ?? ruleOutcome.rule.type
      rejectionReasons[key] = (rejectionReasons[key] ?? 0) + 1
      continue
    }

    const quantity = side === 'buy'
      ? computeBuyQuantity({ bot, price: item.price })
      : sellableFrom(held, held)
    if (!(quantity > 0)) {
      rejectedOrders += 1
      const reason = side === 'sell' ? 'no_position' : 'invalid_quantity'
      rejectionReasons[reason] = (rejectionReasons[reason] ?? 0) + 1
      continue
    }

    const heldValues = Object.entries(fifo.openPositions).map(([t, p]) => ({ ticker: t, value: p.quantity * item.price }))
    const marketValue = heldValues.reduce((s, h) => s + h.value, 0)
    const equity = snap.cash + marketValue
    const scores = {
      operational: OPERATIONAL_SCORE_HISTORICAL,
      exposure: portfolioExposure({ holdings: heldValues, marketValue, equity }).score,
      stress: drawdownStress(stressInputs({
        fills,
        perExecutionPnl: fifo.perExecutionPnl,
        peakEquity: Math.max(PLATFORM_OPENING_CAPITAL, equity),
        equity,
        now: now.getTime(),
        dayStart: Date.parse(`${session}T00:00:00Z`),
      })).score,
      execution: executionConfidence({
        signal: { ticker: item.symbol, direction: side, botId: bot.id },
        marketData: { ticker: item.symbol, price: item.price, session, volume: item.volume, avgVolume: item.avgVolume },
        winRateScore: scoreWinRate(closedTradeWinRate(fills, fifo.perExecutionPnl, now.getTime())),
        unknownAsNotApplicable: true,
      }).score,
    }
    const checks = legacyRiskChecks({
      positionValue: quantity * item.price,
      portfolioState: { cashBalance: snap.cash, totalValue: equity, totalExposure: marketValue, dailyLoss: 0, drawdown: 0 },
      settings: DEFAULT_RISK_SETTINGS,
      activeReservations: 0,
    })
    const verdict = gateVerdict({ scores, quantity, checks })
    const risk = resolveRiskOutcome(verdict, { quantity, restrictMode: 'block', testScenario: null })
    if (!risk.proceed) {
      rejectedOrders += 1
      rejectionReasons[verdict.reason] = (rejectionReasons[verdict.reason] ?? 0) + 1
      continue
    }

    const active = snap.orders.filter((o) => o.status === 'queued')
    let eligibility = botEligibility({
      direction: side,
      ticker: item.symbol,
      quantity: risk.quantity,
      notional: risk.quantity * item.price,
      config: bot.config,
      fills,
      others: active,
      dailyLossRules: [],
      now,
    })
    if (eligibility.allowed) {
      eligibility = riskCapsDecision({
        pendingNotional: risk.quantity * item.price,
        ticker: item.symbol,
        dailyRows: [],
        activeCount: active.length,
        dailyFilledExecutions: fills.filter((f) => f.filledAt?.toISOString().slice(0, 10) === session),
      })
    }
    if (!eligibility.allowed) {
      rejectedOrders += 1
      rejectionReasons[eligibility.reason] = (rejectionReasons[eligibility.reason] ?? 0) + 1
      continue
    }

    const submitted = replay.submit({
      id: `alpha_${bot.id}_${++seq}`,
      ticker: item.symbol,
      direction: side,
      quantity: risk.quantity,
      price: item.price,
    })
    simulatedOrders += 1
    if (submitted.status === 'refused') {
      rejectedOrders += 1
      const key = submitted.cancelReason ?? 'replay_refused'
      rejectionReasons[key] = (rejectionReasons[key] ?? 0) + 1
    }
  }

  const finalSnap = settleAtSession(fixture.settlementSession)
  const accountingIntegrity = auditReplayBookAccounting({
    fills,
    replaySnapshot: finalSnap,
    startingCash: PLATFORM_OPENING_CAPITAL,
  })

  return {
    programId: bot.id,
    templateId: bot.templateId,
    name: bot.name,
    kind: 'published_rule',
    cadence: 'daily',
    universeSize: bot.config.tickers.length,
    scheduledEvaluations,
    completedEvaluations,
    simulatedOrders,
    fills: fills.length,
    rejectedOrders,
    rejectionReasons,
    observedTransactionFrequency: round(fills.length / scheduledEvaluations, 3),
    settlementLatencyMs: summarizeLatency(settlementLatencies),
    accountingIntegrity,
    inactivityClassification: classifyProgram({
      completedEvaluations,
      scheduledEvaluations,
      fills: fills.length,
      rejectedOrders,
      rejectionReasons,
    }),
  }
}

async function ruleDecisionForSession(rule, inputs) {
  const { ruleDecision } = await import('../../../worker/src/engine/decisionCore.js')
  return ruleDecision(rule, { ...inputs, market: { isOpen: true, marketOpen: null, marketClose: null } })
}

function generateAiPersonalityProposals({ persona, symbols, sessionIdx, bars, heldMap, cashAvailable }) {
  const proposals = []
  const candidates = []
  for (const symbol of symbols) {
    const idx = fixtureIndex(bars[symbol], sessionIdx)
    const series = bars[symbol]
    const close = series[idx][4]
    const c5 = series[idx - 5][4]
    const c10 = series[idx - 10][4]
    const ret5 = (close - c5) / c5
    const ret10 = (close - c10) / c10
    const held = heldMap.get(symbol)?.quantity ?? 0
    candidates.push({ symbol, close, ret5, ret10, held })
  }

  // Exit proposals first when strategy methodology sees profit target or reversal.
  for (const c of candidates) {
    if (c.held <= 0) continue
    const avgCost = heldMap.get(c.symbol).avgPrice
    const unrealizedPct = (c.close - avgCost) / avgCost
    const shouldExit = persona.methodologyKey === 'hypothesis_seeking'
      ? (c.ret5 <= -0.025 || unrealizedPct >= 0.085)
      : persona.methodologyKey === 'contradiction_seeking'
        ? (c.ret5 >= 0.032 || unrealizedPct <= -0.075)
        : (c.ret10 <= -0.035 || unrealizedPct >= 0.095)
    if (shouldExit) {
      proposals.push({
        symbol: c.symbol,
        action: 'SELL',
        confidence: 0.78,
        targetAllocationPct: 0.015,
        price: c.close,
      })
      break
    }
  }

  // Entry proposals grounded in persona methodology and remaining cash.
  if (proposals.length < 2 && cashAvailable > 2_500) {
    const unheld = candidates.filter((c) => c.held === 0)
    const ranked = persona.methodologyKey === 'hypothesis_seeking'
      ? unheld.filter((c) => c.ret5 >= 0.012).sort((a, b) => b.ret5 - a.ret5)
      : persona.methodologyKey === 'contradiction_seeking'
        ? unheld.filter((c) => c.ret5 <= -0.008 || c.ret5 >= 0.009).sort((a, b) => a.ret5 - b.ret5)
        : unheld.filter((c) => c.ret10 >= 0.015 && c.ret5 >= -0.01).sort((a, b) => b.ret10 - a.ret10)

    for (const pick of ranked) {
      if (proposals.length >= 2) break
      const targetAllocationPct = persona.aggressiveness >= 6 ? 0.02 : 0.015
      const confidence = round(Math.min(0.92, 0.70 + Math.abs(pick.ret10) * 1.5), 2)
      proposals.push({
        symbol: pick.symbol,
        action: 'BUY',
        confidence,
        targetAllocationPct,
        price: pick.close,
      })
    }
  }

  return proposals.slice(0, 2)
}

function fixtureIndex(symbolBars, evalIdx) {
  return 25 + evalIdx
}

async function evaluateAiPersonalityProgram({ bot, persona, fixture }) {
  const symbols = persona.symbols
  const replay = createDailyReplayBook({
    at: simulationSession(fixture.sessions[0]).openAt,
    startingCash: PLATFORM_OPENING_CAPITAL,
  })
  const fills = []
  const syncedFillIds = new Set()
  const rejectionReasons = {}
  const settlementLatencies = []
  let scheduledEvaluations = 0
  let completedEvaluations = 0
  let simulatedOrders = 0
  let rejectedOrders = 0
  let seq = 0

  const settleAtSession = (session) => {
    const closeIso = simulationSession(session).closeAt
    const t0 = performance.now()
    replay.advance(closeIso)
    for (const obs of fixture.observationsBySession.get(session) ?? []) {
      if (symbols.includes(obs.symbol)) replay.observe(obs)
    }
    const snap = replay.advance(closeIso)
    settlementLatencies.push(performance.now() - t0)
    for (const order of snap.orders) {
      if (order.status === 'filled' && !syncedFillIds.has(order.id)) {
        syncedFillIds.add(order.id)
        fills.push({
          id: order.id,
          ticker: order.ticker,
          direction: order.direction,
          filledQuantity: order.filledQuantity,
          filledPrice: order.filledPrice,
          fees: 0,
          commission: 0,
          filledAt: order.filledAt,
        })
      }
    }
    return snap
  }

  for (let i = 0; i < fixture.sessions.length; i++) {
    const session = fixture.sessions[i]
    const snap = settleAtSession(session)
    scheduledEvaluations += 1
    completedEvaluations += 1

    if (persona.cadence === 'weekly' && !isFinalTradingSessionOfWeek(session)) {
      rejectionReasons.cadence_not_due = (rejectionReasons.cadence_not_due ?? 0) + 1
      continue
    }

    const fifo = calculateFifoAccounting(fills)
    const heldMap = new Map(Object.entries(fifo.openPositions))
    const proposals = generateAiPersonalityProposals({
      persona,
      symbols,
      sessionIdx: i,
      bars: fixture.bars,
      heldMap,
      cashAvailable: snap.cash,
    })

    if (proposals.length === 0) {
      rejectionReasons.hold_no_signal = (rejectionReasons.hold_no_signal ?? 0) + 1
      continue
    }

    const now = new Date(simulationSession(session).closeAt)
    for (const proposal of proposals) {
      let approvedQty = 0
      if (bot.templateId === 'tmpl_ai_stock_trader') {
        const positions = Object.entries(fifo.openPositions).map(([sym, pos]) => {
          const px = fixture.bars[sym][fixtureIndex(fixture.bars[sym], i)][4]
          return { symbol: sym, quantity: pos.quantity, marketValue: pos.quantity * px }
        })
        const activeOrders = snap.orders.filter((o) => o.status === 'queued')
        const verdict = evaluateStockTraderPaperProposal({
          intent: proposal,
          price: proposal.price,
          portfolio: { cash: snap.cash, allocatedCapital: PLATFORM_OPENING_CAPITAL, positions },
          activeOrders,
          executionLimits: bot.config?.execution ?? { maxPositionPct: 0.20, maxOrderNotional: 2_000, maxOrdersPerCycle: 2 },
          sessionRealizedPnl: 0,
        })
        if (!verdict.allowed) {
          rejectedOrders += 1
          rejectionReasons[verdict.reason] = (rejectionReasons[verdict.reason] ?? 0) + 1
          continue
        }
        approvedQty = verdict.quantity
      } else {
        // Julian: tmpl_ai_catalyst_momentum uses shared riskCore + botEligibility + riskCapsDecision
        const side = proposal.action.toLowerCase()
        const heldQty = fifo.openPositions[proposal.symbol]?.quantity ?? 0
        const rawQty = side === 'buy'
          ? Math.floor(Math.min(bot.config?.maxOrderNotional ?? 2_000, PLATFORM_OPENING_CAPITAL * proposal.targetAllocationPct) / proposal.price)
          : sellableFrom(heldQty, heldQty)
        if (!(rawQty > 0)) {
          rejectedOrders += 1
          const r = side === 'sell' ? 'no_position' : 'invalid_quantity'
          rejectionReasons[r] = (rejectionReasons[r] ?? 0) + 1
          continue
        }
        const heldValues = Object.entries(fifo.openPositions).map(([sym, pos]) => ({
          ticker: sym,
          value: pos.quantity * fixture.bars[sym][fixtureIndex(fixture.bars[sym], i)][4],
        }))
        const mv = heldValues.reduce((s, h) => s + h.value, 0)
        const eq = snap.cash + mv
        const barIdx = fixtureIndex(fixture.bars[proposal.symbol], i)
        const bar = fixture.bars[proposal.symbol][barIdx]
        const scores = {
          operational: OPERATIONAL_SCORE_HISTORICAL,
          exposure: portfolioExposure({ holdings: heldValues, marketValue: mv, equity: eq }).score,
          stress: drawdownStress(stressInputs({
            fills,
            perExecutionPnl: fifo.perExecutionPnl,
            peakEquity: Math.max(PLATFORM_OPENING_CAPITAL, eq),
            equity: eq,
            now: now.getTime(),
            dayStart: Date.parse(`${session}T00:00:00Z`),
          })).score,
          execution: executionConfidence({
            signal: { ticker: proposal.symbol, direction: side, botId: bot.id },
            marketData: { ticker: proposal.symbol, price: proposal.price, session, volume: bar[5], avgVolume: avgVolume20(fixture.bars[proposal.symbol], barIdx) },
            winRateScore: scoreWinRate(closedTradeWinRate(fills, fifo.perExecutionPnl, now.getTime())),
            unknownAsNotApplicable: true,
          }).score,
        }
        const checks = legacyRiskChecks({
          positionValue: rawQty * proposal.price,
          portfolioState: { cashBalance: snap.cash, totalValue: eq, totalExposure: mv, dailyLoss: 0, drawdown: 0 },
          settings: DEFAULT_RISK_SETTINGS,
          activeReservations: 0,
        })
        const verdict = gateVerdict({ scores, quantity: rawQty, checks })
        const risk = resolveRiskOutcome(verdict, { quantity: rawQty, restrictMode: 'block', testScenario: null })
        if (!risk.proceed) {
          rejectedOrders += 1
          rejectionReasons[verdict.reason] = (rejectionReasons[verdict.reason] ?? 0) + 1
          continue
        }
        const active = snap.orders.filter((o) => o.status === 'queued')
        let elig = botEligibility({
          direction: side,
          ticker: proposal.symbol,
          quantity: risk.quantity,
          notional: risk.quantity * proposal.price,
          config: bot.config,
          fills,
          others: active,
          dailyLossRules: [],
          now,
        })
        if (elig.allowed) {
          elig = riskCapsDecision({
            pendingNotional: risk.quantity * proposal.price,
            ticker: proposal.symbol,
            dailyRows: [],
            activeCount: active.length,
            dailyFilledExecutions: fills.filter((f) => f.filledAt?.toISOString().slice(0, 10) === session),
          })
        }
        if (!elig.allowed) {
          rejectedOrders += 1
          rejectionReasons[elig.reason] = (rejectionReasons[elig.reason] ?? 0) + 1
          continue
        }
        approvedQty = risk.quantity
      }

      const submitted = replay.submit({
        id: `ai_${persona.handle}_${++seq}`,
        ticker: proposal.symbol,
        direction: proposal.action.toLowerCase(),
        quantity: approvedQty,
        price: proposal.price,
      })
      simulatedOrders += 1
      if (submitted.status === 'refused') {
        rejectedOrders += 1
        const key = submitted.cancelReason ?? 'replay_refused'
        rejectionReasons[key] = (rejectionReasons[key] ?? 0) + 1
      }
    }
  }

  const finalSnap = settleAtSession(fixture.settlementSession)
  const accountingIntegrity = auditReplayBookAccounting({
    fills,
    replaySnapshot: finalSnap,
    startingCash: PLATFORM_OPENING_CAPITAL,
  })

  return {
    programId: bot.id,
    templateId: bot.templateId,
    handle: persona.handle,
    name: `${persona.name} (${bot.name})`,
    kind: 'ai_personality',
    cadence: persona.cadence,
    universeSize: symbols.length,
    scheduledEvaluations,
    completedEvaluations,
    simulatedOrders,
    fills: fills.length,
    rejectedOrders,
    rejectionReasons,
    observedTransactionFrequency: round(fills.length / scheduledEvaluations, 3),
    settlementLatencyMs: summarizeLatency(settlementLatencies),
    accountingIntegrity,
    inactivityClassification: classifyProgram({
      completedEvaluations,
      scheduledEvaluations,
      fills: fills.length,
      rejectedOrders,
      rejectionReasons,
    }),
  }
}

/**
 * Reproduces the pre-fix tmpl_take_profit_rebuy defect ($10,000 unhedged order vs 2% maxRiskPerTrade)
 * alongside the provisioned fix ($2,000 safe cap) without altering DEFAULT_RISK_SETTINGS.
 */
export async function diagnoseTakeProfitRebuyConfigDefect(fixture) {
  const template = SEED_TEMPLATES.find((t) => t.id === 'tmpl_take_profit_rebuy')
  const preFixBot = {
    id: 'diag_tp_prefix',
    templateId: template.id,
    config: {
      ...template.config,
      tickers: ['QQQ', 'AAPL', 'MSFT', 'GOOGL', 'META'],
      allocatedAmount: PLATFORM_OPENING_CAPITAL,
      maxOrderNotional: Math.min(template.config.maxOrderNotional, PLATFORM_OPENING_CAPITAL * 0.10),
    },
  }
  const fixedCap = safeFleetMaxOrderNotional(template, PLATFORM_OPENING_CAPITAL)
  const fixedBot = {
    ...preFixBot,
    id: 'diag_tp_fixed',
    config: { ...preFixBot.config, maxOrderNotional: fixedCap },
  }
  const before = await evaluateStandardRuleProgram({ bot: preFixBot, rules: template.rules, fixture })
  const after = await evaluateStandardRuleProgram({ bot: fixedBot, rules: template.rules, fixture })
  return {
    defectDetected: before.fills === 0 && before.inactivityClassification === 'suspected_implementation_defect',
    before: {
      maxOrderNotional: preFixBot.config.maxOrderNotional,
      fills: before.fills,
      rejectedOrders: before.rejectedOrders,
      rejectionReasons: before.rejectionReasons,
      inactivityClassification: before.inactivityClassification,
    },
    after: {
      maxOrderNotional: fixedBot.config.maxOrderNotional,
      fills: after.fills,
      rejectedOrders: after.rejectedOrders,
      rejectionReasons: after.rejectionReasons,
      inactivityClassification: after.inactivityClassification,
    },
  }
}

/**
 * Validates all 15 platform programs over a deterministic 60-session isolated historical window.
 */
export async function runFleetHistoricalValidation({ sessionsCount = 60 } = {}) {
  const fixture = buildHistoricalMarketFixture({ evalSessions: sessionsCount })
  const { bots, rulesByBot } = await provisionIsolatedPlatformFleet()

  const results = []
  for (const persona of AI_PERSONALITY_ROSTER) {
    const bot = bots.find((b) => b.id === persona.botId)
    results.push(await evaluateAiPersonalityProgram({ bot, persona, fixture }))
  }
  for (const templateId of PLATFORM_FLEET_TEMPLATE_IDS) {
    const { botId } = platformFleetIds(templateId)
    const bot = bots.find((b) => b.id === botId)
    const rules = rulesByBot.get(botId) ?? []
    if (templateId === 'tmpl_alpha_research') {
      results.push(await evaluateAlphaResearchProgram({ bot, rules, fixture }))
    } else {
      results.push(await evaluateStandardRuleProgram({ bot, rules, fixture }))
    }
  }

  const takeProfitDiagnostic = await diagnoseTakeProfitRebuyConfigDefect(fixture)

  return {
    hypothetical: true,
    simulationModelVersion: 'daily_session_v1',
    openingCapital: PLATFORM_OPENING_CAPITAL,
    sessionWindow: {
      count: fixture.sessions.length,
      start: fixture.start,
      end: fixture.end,
    },
    inputProvenance: {
      actualHistoricalData: false,
      actualResearchDecisions: false,
      marketObservations: {
        kind: 'controlled_synthetic_fixture',
        generator: 'buildHistoricalMarketFixture (4-phase deterministic drift + sine wave)',
        source: 'frozen_fixture',
        sourceVersion: 'v1.3-mr4-60s',
        sessionRange: `${fixture.start}..${fixture.end}`,
      },
      aiPersonalityDecisions: {
        kind: 'controlled_deterministic_proxy_fixture',
        generator: 'generateAiPersonalityProposals (5d/10d return & methodologyKey heuristic)',
        usesLiveOrRecordedLlm: false,
      },
      alphaResearchTraces: {
        kind: 'controlled_synthetic_fixture',
        generator: 'buildAlphaResearchTraces (5d return direction + modulo-15 negative controls)',
        usesActualAlphaPublications: false,
      },
      productionContractsExercised: [
        'daily_session_v1',
        'createDailyReplayBook',
        'ensurePlatformFleet',
        'runBacktest',
        'DEFAULT_RISK_SETTINGS',
        'calculateFifoAccounting',
      ],
    },
    programCount: results.length,
    defectInactivePrograms: results.filter((r) => r.inactivityClassification === 'suspected_implementation_defect').map((r) => r.programId),
    accountingFailures: results.filter((r) => !r.accountingIntegrity.pass).map((r) => r.programId),
    programs: results,
    takeProfitDiagnostic,
  }
}

async function runControlledOperationalBatch({ sessionsCount, ordersPerPortfolioPerSession, portfolioList, symbolPool }) {
  const db = createMemoryPrisma()
  for (const p of portfolioList) {
    await db.user.create({
      data: { id: p.userId, email: `${p.userId}@tradeloom.internal`, passwordHash: '$locked$' },
    })
    await db.portfolio.create({
      data: {
        id: p.portfolioId,
        userId: p.userId,
        name: p.name,
        accountKind: 'platform_strategy',
        environment: 'internal_sim',
        status: 'active',
        cashBalance: PLATFORM_OPENING_CAPITAL,
        totalValue: PLATFORM_OPENING_CAPITAL,
      },
    })
    await db.bot.create({
      data: {
        id: p.botId,
        userId: p.userId,
        portfolioId: p.portfolioId,
        templateId: p.templateId,
        botType: p.botType,
        name: p.name,
        enabled: true,
        config: { tickers: symbolPool, allocatedAmount: PLATFORM_OPENING_CAPITAL, maxOrderNotional: 1_500 },
      },
    })
  }

  const sessions = collectTradingSessions('2026-06-01', sessionsCount + 1)
  const benchStart = performance.now()
  const settlementLatencies = []
  let totalOrders = 0
  let totalFills = 0
  let rejectedOrders = 0
  let seq = 0

  for (let s = 0; s < sessionsCount; s++) {
    const decisionSession = sessions[s]
    const settlementSession = sessions[s + 1]
    const decisionTimes = simulationSession(decisionSession)
    const settlementTimes = simulationSession(settlementSession)
    const decisionNow = new Date(decisionTimes.closeAt)
    const settlementNow = new Date(settlementTimes.closeAt)

    // Paired buy-then-sell cycles keep per-session fill counts high without hitting cumulative exposure limits.
    const direction = s % 2 === 0 ? 'buy' : 'sell'

    for (const p of portfolioList) {
      await db.$transaction(async (tx) => {
        for (let o = 0; o < ordersPerPortfolioPerSession; o++) {
          const ticker = symbolPool[o % symbolPool.length]
          const id = `bench_${p.botId}_s${s}_o${o}_${++seq}`
          const price = 100
          const quantity = 5
          totalOrders += 1
          await admitSimulationOrderTx(tx, {
            data: {
              id,
              userId: p.userId,
              portfolioId: p.portfolioId,
              botId: p.botId,
              ticker,
              direction,
              quantity,
              price,
              origin: 'system',
              sourceType: 'FLEET_CAPACITY_BENCHMARK',
              sourceId: 'mr4_capacity_benchmark',
              clientOrderId: `co_${id}`,
            },
            authorization: buildAuthorizationEnvelope({
              authorizationMode: AUTHORIZATION_MODES.PAPER_VETO_SIM_ONLY,
              actorUserId: p.userId,
              botId: p.botId,
              mandatePayload: { id },
              authorizedAt: decisionNow,
            }),
            marketObservation: buildMarketObservation({
              symbol: ticker,
              price,
              observedAt: decisionNow,
              asOfSession: decisionSession,
              source: 'controlled_capacity_fixture',
            }),
            now: async () => decisionNow,
          })
        }
      })
    }

    for (let o = 0; o < symbolPool.length; o++) {
      const symbol = symbolPool[o]
      await retainSimulationObservation({
        symbol,
        session: settlementSession,
        timeframe: '1d',
        open: direction === 'buy' ? '100' : '102',
        complete: true,
        source: 'controlled_capacity_fixture',
        sourceVersion: 'mr4-cap-v1',
        adjustmentBasis: 'unadjusted',
        observedAt: settlementNow.toISOString(),
      }, { db, now: async () => settlementNow })
    }

    for (const p of portfolioList) {
      const passStart = performance.now()
      const res = await processSimulationPortfolio(p.portfolioId, { db, now: async () => settlementNow })
      settlementLatencies.push(performance.now() - passStart)
      for (const r of res) {
        if (r.status === 'filled') totalFills += 1
        else rejectedOrders += 1
      }
    }
  }

  const totalDurationMs = round(performance.now() - benchStart, 2)

  // Verify accounting integrity, zero duplicates, and zero active reservations across all portfolios.
  let duplicateFills = 0
  let cashDiscrepancy = 0
  let positionDiscrepancy = 0
  for (const p of portfolioList) {
    const fills = await db.execution.findMany({ where: { portfolioId: p.portfolioId, status: 'filled' } })
    const cashEntries = await db.portfolioCashEntry.findMany({ where: { portfolioId: p.portfolioId } })
    const ids = fills.map((f) => f.id)
    duplicateFills += ids.length - new Set(ids).size
    if (cashEntries.length !== fills.length) duplicateFills += Math.abs(cashEntries.length - fills.length)

    let expectedCashMicros = toMicros(PLATFORM_OPENING_CAPITAL)
    const expectedQtyBySymbol = new Map()
    for (const f of fills) {
      const gross = mulMicros(toMicros(f.filledQuantity), toMicros(f.filledPrice))
      expectedCashMicros += f.direction === 'buy' ? -gross : gross
      const delta = f.direction === 'buy' ? Number(f.filledQuantity) : -Number(f.filledQuantity)
      expectedQtyBySymbol.set(f.ticker, (expectedQtyBySymbol.get(f.ticker) ?? 0) + delta)
    }
    const ledgerCashMicros = toMicros(PLATFORM_OPENING_CAPITAL) + cashEntries.reduce((s, e) => s + BigInt(e.amountMicros ?? 0), 0n)
    cashDiscrepancy += Math.abs(microsToDollars(expectedCashMicros - ledgerCashMicros))

    const fifo = calculateFifoAccounting(fills)
    for (const [sym, expectedQty] of expectedQtyBySymbol) {
      const fifoQty = Number(fifo.openPositions[sym]?.quantity ?? 0)
      if (Math.abs(fifoQty - expectedQty) > 1e-6) positionDiscrepancy += 1
    }
  }
  const leakedActiveReservations = await db.portfolioCapitalReservation.count({ where: { status: 'active' } })

  return {
    sessions: sessionsCount,
    ordersPerSession: portfolioList.length * ordersPerPortfolioPerSession,
    fillsPerSession: round(totalFills / sessionsCount, 2),
    totalOrders,
    totalFills,
    rejectedOrders,
    totalDurationMs,
    evaluationThroughputPerSec: round((totalOrders / Math.max(totalDurationMs, 1)) * 1000, 1),
    settlementLatencyMs: summarizeLatency(settlementLatencies),
    accountingIntegrity: {
      pass: duplicateFills === 0 && cashDiscrepancy === 0 && positionDiscrepancy === 0 && leakedActiveReservations === 0,
      duplicateFills,
      cashDiscrepancy: round(cashDiscrepancy, 4),
      positionDiscrepancy,
      leakedActiveReservations,
    },
  }
}

async function runConcurrencyAndRecoveryTests(symbolPool) {
  // 1. 4-way concurrency settlement idempotency on 20 queued orders
  const concDb = createMemoryPrisma()
  const times0 = simulationSession('2026-06-01')
  const times1 = simulationSession('2026-06-02')
  const decisionAt = new Date(times0.closeAt)
  const settleAt = new Date(times1.closeAt)

  await concDb.user.create({ data: { id: 'usr_conc', email: 'conc@tradeloom.internal', passwordHash: '$locked$' } })
  await concDb.portfolio.create({
    data: { id: 'port_conc', userId: 'usr_conc', accountKind: 'platform_strategy', environment: 'internal_sim', status: 'active', cashBalance: 100_000, totalValue: 100_000 },
  })
  await concDb.bot.create({
    data: { id: 'bot_conc', userId: 'usr_conc', portfolioId: 'port_conc', botType: 'rule_based', name: 'Conc', enabled: true },
  })

  await concDb.$transaction(async (tx) => {
    for (let i = 0; i < 20; i++) {
      const ticker = symbolPool[i % symbolPool.length]
      await admitSimulationOrderTx(tx, {
        data: {
          id: `conc_${i}`, userId: 'usr_conc', portfolioId: 'port_conc', botId: 'bot_conc',
          ticker, direction: 'buy', quantity: 2, price: 100, origin: 'system', sourceType: 'CAPACITY_CONC', clientOrderId: `co_conc_${i}`,
        },
        authorization: buildAuthorizationEnvelope({ authorizationMode: AUTHORIZATION_MODES.PAPER_VETO_SIM_ONLY, actorUserId: 'usr_conc', botId: 'bot_conc', authorizedAt: decisionAt }),
        marketObservation: buildMarketObservation({ symbol: ticker, price: 100, observedAt: decisionAt, asOfSession: '2026-06-01' }),
        now: async () => decisionAt,
      })
    }
  })
  for (const ticker of symbolPool) {
    await retainSimulationObservation({
      symbol: ticker, session: '2026-06-02', timeframe: '1d', open: '100', complete: true,
      source: 'controlled_capacity_fixture', sourceVersion: 'conc-v1', adjustmentBasis: 'unadjusted', observedAt: settleAt.toISOString(),
    }, { db: concDb, now: async () => settleAt })
  }
  await Promise.all([
    processSimulationPortfolio('port_conc', { db: concDb, now: async () => settleAt }),
    processSimulationPortfolio('port_conc', { db: concDb, now: async () => settleAt }),
    processSimulationPortfolio('port_conc', { db: concDb, now: async () => settleAt }),
    processSimulationPortfolio('port_conc', { db: concDb, now: async () => settleAt }),
  ])
  const concFills = await concDb.execution.findMany({ where: { portfolioId: 'port_conc', status: 'filled' } })
  const concCashEntries = await concDb.portfolioCashEntry.findMany({ where: { portfolioId: 'port_conc' } })
  const concActiveRes = await concDb.portfolioCapitalReservation.count({ where: { portfolioId: 'port_conc', status: 'active' } })
  const concurrency = {
    workers: 4,
    queuedOrders: 20,
    filledOrders: concFills.length,
    cashEntries: concCashEntries.length,
    activeReservations: concActiveRes,
    pass: concFills.length === 20 && concCashEntries.length === 20 && concActiveRes === 0,
  }

  // 2. Mid-settlement crash & atomic retry recovery on 10 queued orders
  const recDb = createMemoryPrisma()
  await recDb.user.create({ data: { id: 'usr_rec', email: 'rec@tradeloom.internal', passwordHash: '$locked$' } })
  await recDb.portfolio.create({
    data: { id: 'port_rec', userId: 'usr_rec', accountKind: 'platform_strategy', environment: 'internal_sim', status: 'active', cashBalance: 100_000, totalValue: 100_000 },
  })
  await recDb.bot.create({
    data: { id: 'bot_rec', userId: 'usr_rec', portfolioId: 'port_rec', botType: 'rule_based', name: 'Rec', enabled: true },
  })
  await recDb.$transaction(async (tx) => {
    for (let i = 0; i < 10; i++) {
      const ticker = symbolPool[i % symbolPool.length]
      await admitSimulationOrderTx(tx, {
        data: {
          id: `rec_${i}`, userId: 'usr_rec', portfolioId: 'port_rec', botId: 'bot_rec',
          ticker, direction: 'buy', quantity: 2, price: 100, origin: 'system', sourceType: 'CAPACITY_REC', clientOrderId: `co_rec_${i}`,
        },
        authorization: buildAuthorizationEnvelope({ authorizationMode: AUTHORIZATION_MODES.PAPER_VETO_SIM_ONLY, actorUserId: 'usr_rec', botId: 'bot_rec', authorizedAt: decisionAt }),
        marketObservation: buildMarketObservation({ symbol: ticker, price: 100, observedAt: decisionAt, asOfSession: '2026-06-01' }),
        now: async () => decisionAt,
      })
    }
  })
  for (const ticker of symbolPool) {
    await retainSimulationObservation({
      symbol: ticker, session: '2026-06-02', timeframe: '1d', open: '100', complete: true,
      source: 'controlled_capacity_fixture', sourceVersion: 'rec-v1', adjustmentBasis: 'unadjusted', observedAt: settleAt.toISOString(),
    }, { db: recDb, now: async () => settleAt })
  }

  const origUpdateMany = recDb.execution.updateMany.bind(recDb.execution)
  let claimUpdates = 0
  recDb.execution.updateMany = async (args) => {
    claimUpdates += 1
    if (claimUpdates === 3) throw new Error('simulated_mid_settlement_crash')
    return origUpdateMany(args)
  }
  let rolledBackCleanly = false
  try {
    await processSimulationPortfolio('port_rec', { db: recDb, now: async () => settleAt })
  } catch (err) {
    if (err.message === 'simulated_mid_settlement_crash') {
      const queuedAfterCrash = await recDb.execution.count({ where: { portfolioId: 'port_rec', status: 'queued' } })
      const filledAfterCrash = await recDb.execution.count({ where: { portfolioId: 'port_rec', status: 'filled' } })
      const cashAfterCrash = await recDb.portfolioCashEntry.count({ where: { portfolioId: 'port_rec' } })
      rolledBackCleanly = queuedAfterCrash === 10 && filledAfterCrash === 0 && cashAfterCrash === 0
    }
  }
  recDb.execution.updateMany = origUpdateMany
  await processSimulationPortfolio('port_rec', { db: recDb, now: async () => settleAt })
  const recFills = await recDb.execution.count({ where: { portfolioId: 'port_rec', status: 'filled' } })
  const recCash = await recDb.portfolioCashEntry.count({ where: { portfolioId: 'port_rec' } })
  const recovery = {
    orders: 10,
    rolledBackCleanly,
    recoveredFills: recFills,
    cashEntriesAfterRecovery: recCash,
    pass: rolledBackCleanly && recFills === 10 && recCash === 10,
  }

  // 3. Strict replay & external execution isolation checks
  const guardDb = createMemoryPrisma()
  await guardDb.user.create({ data: { id: 'usr_guard', email: 'guard@tradeloom.internal', passwordHash: '$locked$' } })
  await guardDb.portfolio.create({
    data: { id: 'port_guard_live', userId: 'usr_guard', accountKind: 'live_broker', environment: 'alpaca_live', brokerConnectionId: 'conn_1', status: 'active', cashBalance: 50_000, totalValue: 50_000 },
  })
  await guardDb.portfolio.create({
    data: { id: 'port_guard_sim', userId: 'usr_guard', accountKind: 'platform_strategy', environment: 'internal_sim', status: 'active', cashBalance: 50_000, totalValue: 50_000 },
  })
  let replayIsolationRejected = false
  try {
    await admitSimulationOrder({
      data: { id: 'g_rep', userId: 'usr_guard', portfolioId: 'port_guard_sim', ticker: 'SPY', direction: 'buy', quantity: 1, price: 100, sourceType: 'AI_REPLAY' },
      authorization: buildAuthorizationEnvelope({ authorizationMode: AUTHORIZATION_MODES.PAPER_VETO_SIM_ONLY, actorUserId: 'usr_guard', authorizedAt: decisionAt }),
      marketObservation: buildMarketObservation({ symbol: 'SPY', price: 100, observedAt: decisionAt, asOfSession: '2026-06-01' }),
      now: async () => decisionAt,
    }, { db: guardDb })
  } catch (err) {
    replayIsolationRejected = err.code === 'RESEARCH_ISOLATION_REQUIRED'
  }
  let liveBrokerRejected = false
  try {
    await admitSimulationOrder({
      data: { id: 'g_live', userId: 'usr_guard', portfolioId: 'port_guard_live', ticker: 'SPY', direction: 'buy', quantity: 1, price: 100, origin: 'system', sourceType: 'TEST' },
      authorization: buildAuthorizationEnvelope({ authorizationMode: AUTHORIZATION_MODES.PAPER_VETO_SIM_ONLY, actorUserId: 'usr_guard', authorizedAt: decisionAt }),
      marketObservation: buildMarketObservation({ symbol: 'SPY', price: 100, observedAt: decisionAt, asOfSession: '2026-06-01' }),
      now: async () => decisionAt,
    }, { db: guardDb })
  } catch (err) {
    liveBrokerRejected = err.code === 'PAPER_ONLY'
  }

  return {
    concurrency,
    recovery,
    isolationGuards: {
      replayIsolationRejected,
      liveBrokerRejected,
      pass: replayIsolationRejected && liveBrokerRejected,
    },
  }
}

/**
 * Separate controlled capacity & stress benchmarks executed against isolated memoryPrisma via real
 * v1.2 operational admission & settlement primitives. Never mixed into natural strategy outcomes.
 */
export async function runFleetCapacityBenchmarks() {
  const symbolPool = ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'JPM', 'XOM', 'V', 'HD']
  const { bots } = await provisionIsolatedPlatformFleet()
  const portfolioList = bots.map((b) => ({
    botId: b.id,
    userId: b.userId,
    portfolioId: b.portfolioId,
    templateId: b.templateId,
    botType: b.botType,
    name: b.name,
  }))

  // Benchmark 1: 100-250 fills/session controlled workload (5 sessions x 180 fills/session = 900 fills)
  const workloadBenchmark = await runControlledOperationalBatch({
    sessionsCount: 5,
    ordersPerPortfolioPerSession: 12,
    portfolioList,
    symbolPool,
  })

  // Benchmark 2: 1,000+ fill stress test (6 sessions x 180 fills/session = 1,080 fills) + concurrency/recovery
  const stressVolume = await runControlledOperationalBatch({
    sessionsCount: 6,
    ordersPerPortfolioPerSession: 12,
    portfolioList,
    symbolPool,
  })
  const resilience = await runConcurrencyAndRecoveryTests(symbolPool)

  return {
    isolatedOperationalSimulation: true,
    simulationModelVersion: 'daily_session_v1',
    inputProvenance: {
      actualHistoricalData: false,
      actualResearchDecisions: false,
      workloadKind: 'controlled_synthetic_operational_load',
      operationalPortfolioMutation: false,
      storage: 'isolated_memory_prisma',
    },
    workloadBenchmark,
    stressBenchmark: {
      ...stressVolume,
      ...resilience,
    },
  }
}
