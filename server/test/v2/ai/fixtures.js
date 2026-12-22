// A fixture trading day for desk-partner tests and the eval: the real 2026-12-21 practice menu shape.
const EV = (n, r) => ({ backtest: { n, avg_r: r, hit_rate: 0.3, worst_streak: 11 }, forward: { n: 0, hit_rate: null, baseline: 1 / 3 }, verdict: 'no_proven_edge' })
const P = (symbol, setupId, start, end, rules, lv, ev) => ({
  id: `dp1:2026-12-21:${symbol}:${setupId}:v1`, symbol, setupId, session: '2026-12-21', windowStartAt: start, windowEndAt: end,
  publishedAt: '2026-12-18T23:35:00Z', rules, staticLevels: lv, evidence: ev,
})
const NV = { prevHigh: 141.715, prevLow: 134.57, prevClose: 141.3, typicalRange: 7.28, typicalSessions: 20 }
const SP = { prevHigh: 728.45, prevLow: 719.2, prevClose: 726.1, typicalRange: 8.9, typicalSessions: 20 }
const QQ = { prevHigh: 678.0, prevLow: 668.4, prevClose: 676.2, typicalRange: 9.6, typicalSessions: 20 }

export function fixtureDay(over = {}) {
  return {
    session: '2026-12-21', previousSession: '2026-12-18', today: '2026-12-21', now: '2026-12-21T15:10:00Z', marketOpen: true,
    calendar: { openAt: '2026-12-21T14:30:00Z', closeAt: '2026-12-21T21:00:00Z', earlyClose: false },
    feed: { overall: 'LIVE', symbols: [{ symbol: 'NVDA', state: 'LIVE', lastPrice: 141.12 }, { symbol: 'SPY', state: 'LIVE', lastPrice: 727.4 }, { symbol: 'QQQ', state: 'LIVE', lastPrice: 677.1 }] },
    plan: { published: true, predictions: [
      P('NVDA', 'orb', '2026-12-21T14:35:00Z', '2026-12-21T15:30:00Z', { entry: 141.87, stop: 140.74, goal: 144.13 }, NV, EV(1766, -0.0095)),
      P('NVDA', 'pd_reclaim', '2026-12-21T15:00:00Z', '2026-12-21T19:30:00Z', { entry: 141.72, stop: 139.9, goal: 145.36 }, NV, EV(900, -0.0404)),
      P('SPY', 'pd_reclaim', '2026-12-21T15:00:00Z', '2026-12-21T19:30:00Z', { entry: 728.46, stop: 726.24, goal: 732.9 }, SP, EV(900, -0.0404)),
      P('QQQ', 'vwap_reclaim', '2026-12-21T15:00:00Z', '2026-12-21T19:30:00Z', { entry: null, stop: null, goal: null }, QQ, EV(2253, 0.0142)),
    ] },
    events: [],
    risk: { riskPerTradeCents: 10_000, dailyLossLimitCents: 25_000, lossBudgetLeftCents: 25_000, realizedPnlCents: 0, tradesTaken: 0, tradesLeft: 3, maxTradesPerDay: 3, locked: false, lockReason: null },
    earnings: { items: [{ symbol: 'NVDA', date: '2027-02-24' }] }, journal: [], opens: { NVDA: 141.4 },
    ...over,
  }
}

export const AE_CONTEXT = {
  NVDA: { asOfSession: '2026-12-18', priceRange: { close: 141.22, horizons: { 5: { lower80: 124.34, upper80: 159.8, lower50: 133.31, upper50: 150.9, width80Pct: 0.2511 } } },
    rangeReliability: { historicalSimulation: [{ horizonSessions: 5, coverage80: 0.7967, coverage50: 0.494, n: 7111 }],
      forward: [{ horizonSessions: 5, coverage80: 0.7626, coverage50: 0.4585, n: 1529, forecastDates: 11, status: 'insufficient_forward_history (11 < 20 forecast dates)' }] },
    regime: { regime: 'risk_off', sma20: 139.31, sma200: 198.41, close: 141.22 }, marketState: { vixClose: 17.39, interpretations: { volatilityLevel: { state: 'calm' } } },
    directionalSignal: { status: 'none_validated' } },
  SPY: { asOfSession: '2026-12-18', priceRange: null, regime: { regime: 'risk_on', sma20: 720.1, sma200: 690.5, close: 726.1 }, marketState: { vixClose: 17.39, interpretations: { volatilityLevel: { state: 'calm' } } }, directionalSignal: { status: 'none_validated' } },
  QQQ: { asOfSession: '2026-12-18', priceRange: null, regime: { regime: 'risk_on', sma20: 670.2, sma200: 640.0, close: 676.2 }, marketState: { vixClose: 17.39, interpretations: { volatilityLevel: { state: 'calm' } } }, directionalSignal: { status: 'none_validated' } },
}
export const PAST_MOVES = {
  SPY: { within_80pct_of_windows: 0.0312, within_50pct_of_windows: 0.0141, largest_drop: -0.0694, largest_rise: 0.0521, windows: 250, independent_windows: 50, first_session: '2025-12-12', last_session: '2026-12-18', last_close: 726.1 },
}
export const NEWS = {
  NVDA: [{ publishedAt: '2026-12-21T02:01:25Z', source: 'fiscal.ai', headline: 'US Senate Passes AI Chip Export-Control Package' }],
}
export const fixtureDeps = (llm) => ({
  llm,
  fetchContext: async (s) => { if (!AE_CONTEXT[s]) throw new Error('none'); return AE_CONTEXT[s] },
  fetchNews: async (s) => ({ items: NEWS[s] ?? [] }),
  fetchPastMoves: async (s) => (PAST_MOVES[s] ?? null),
})
