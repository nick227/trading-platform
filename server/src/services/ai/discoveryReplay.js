/**
 * Offline discovery replay. Frozen bars only. It does not promote names
 * into the running flagship universe.
 */
import { DEFAULT_TRADABLE_SYMBOLS } from '../simulationService.js'
import { runAiBotEvaluation } from './aiBotEvaluationLab.js'
import { scoreStockBars } from './stockScreener.js'

export function classifyFrozenPromotion(symbol, bars, session) {
  if (!Array.isArray(bars) || bars.length === 0) {
    return { promote: false, reason: 'not_in_paper_execution_feed' }
  }
  const first = bars[0]?.[0]
  if (typeof first === 'string' && first > session) {
    return { promote: false, reason: 'first_bar_after_decision_session' }
  }
  const known = bars.filter(bar => Array.isArray(bar) && bar[0] <= session)
  const scored = scoreStockBars(symbol, known, session)
  if (!scored.eligible) {
    return { promote: false, reason: scored.reason || 'not_eligible_in_execution_feed' }
  }
  return { promote: true }
}

export function selectOfflinePromotions({
  session, candidates = [], barsBySymbol = {}, baseSymbols, maxPromotions = 5
} = {}) {
  const cap = Math.min(15, Math.max(1, Number(maxPromotions) || 5))
  const base = new Set(baseSymbols)
  const promoted = []
  const deferred = []
  for (const candidate of candidates) {
    const symbol = String(candidate?.symbol || '').toUpperCase()
    if (!symbol || base.has(symbol)) continue
    const bars = barsBySymbol[symbol] || []
    const verdict = classifyFrozenPromotion(symbol, bars, session)
    if (!verdict.promote) {
      deferred.push({ symbol, reason: verdict.reason })
      continue
    }
    if (promoted.length >= cap) {
      deferred.push({ symbol, reason: 'promotion_cap' })
      continue
    }
    promoted.push({ symbol, sector: candidate.sector || null })
  }
  return { promoted, deferred }
}

function researchSignal(decision) {
  return {
    session: decision.session,
    evidenceAsOf: decision.session,
    symbol: decision.symbol,
    action: decision.action,
    targetAllocationPct: decision.targetAllocationPct,
    researchEventId: decision.researchEventId || `replay_${decision.session}_${decision.symbol}`,
    snapshotFingerprint: 'offline-frozen-bars'
  }
}

export function replayOfflineDiscovery({
  sessions,
  decisions = [],
  candidates = [],
  barsBySymbol = {},
  maxPromotions = 5,
  initialCapital = 10000,
  feePerOrder = 0,
  slippageBps = 0,
  asOfSession = sessions?.[0]?.date
} = {}) {
  const baseUniverse = [...DEFAULT_TRADABLE_SYMBOLS]
  const { promoted, deferred } = selectOfflinePromotions({
    session: asOfSession, candidates, barsBySymbol, baseSymbols: baseUniverse, maxPromotions
  })
  const promotedSymbols = new Set(promoted.map(row => row.symbol))
  const baseSymbols = new Set(baseUniverse)
  const onSession = decisions.filter(decision => decision.session === asOfSession)
  const evaluation = runAiBotEvaluation({
    sessions,
    initialCapital,
    feePerOrder,
    slippageBps,
    datasetLabel: 'offline_discovery_replay',
    arms: [
      {
        id: 'base_universe',
        type: 'ai',
        signals: onSession.filter(decision => baseSymbols.has(decision.symbol)).map(researchSignal)
      },
      {
        id: 'discovery_promotions',
        type: 'ai',
        signals: onSession.filter(decision =>
          baseSymbols.has(decision.symbol) || promotedSymbols.has(decision.symbol)).map(researchSignal)
      }
    ]
  })
  const books = Object.fromEntries(evaluation.evaluatedArms.map(arm => [arm.id, {
    sessions: arm.curve.map(row => row.date),
    fills: arm.fills,
    finalEquity: arm.result.finalEquity
  }]))
  const sessionDates = sessions.map(row => row.date)
  if (books.base_universe.sessions.join() !== sessionDates.join()
      || books.discovery_promotions.sessions.join() !== sessionDates.join()) {
    throw new Error('Discovery replay books must share the frozen sessions')
  }
  return { asOfSession, baseUniverse, promoted, deferred, books }
}
