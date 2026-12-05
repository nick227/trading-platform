import { getExpectedCompletedExchangeSession } from '../../utils/marketCalendar.js'

/**
 * Unified session-freshness contract shared by worker replay/daily feeds and scheduled AI fleet jobs.
 *
 * - In `exchange` mode (paper_daily / live scheduled jobs), requires `latestSession >= expectedSession`.
 * - In `replay` mode (explicit historical_replay), requires `latestSession` to exist (and match `expectedSession` if specified).
 */
export function resolveSessionFreshness({
  latestSession = null,
  expectedSession = null,
  now = new Date(),
  clockMode = 'exchange',
} = {}) {
  const latest = latestSession ? String(latestSession).trim().slice(0, 10) : null
  const resolvedExpected = expectedSession
    ? String(expectedSession).trim().slice(0, 10)
    : (clockMode === 'exchange' ? getExpectedCompletedExchangeSession(now) : null)

  if (!latest) {
    return {
      fresh: false,
      reasonCode: 'fresh_market_data_unavailable',
      latestSession: null,
      expectedSession: resolvedExpected,
      humanSummary: resolvedExpected
        ? `Market data unavailable for expected session ${resolvedExpected}`
        : 'Market data unavailable',
    }
  }

  if (clockMode === 'replay') {
    if (resolvedExpected && latest !== resolvedExpected) {
      return {
        fresh: false,
        reasonCode: 'stale_market_data',
        latestSession: latest,
        expectedSession: resolvedExpected,
        humanSummary: `Replay bar session mismatch: got ${latest}, expected ${resolvedExpected}`,
      }
    }
    return {
      fresh: true,
      reasonCode: null,
      latestSession: latest,
      expectedSession: resolvedExpected ?? latest,
      humanSummary: null,
    }
  }

  if (resolvedExpected && latest < resolvedExpected) {
    return {
      fresh: false,
      reasonCode: 'stale_market_data',
      latestSession: latest,
      expectedSession: resolvedExpected,
      humanSummary: `Market data is stale: latest completed bar is ${latest}, expected ${resolvedExpected}`,
    }
  }

  return {
    fresh: true,
    reasonCode: null,
    latestSession: latest,
    expectedSession: resolvedExpected,
    humanSummary: null,
  }
}
