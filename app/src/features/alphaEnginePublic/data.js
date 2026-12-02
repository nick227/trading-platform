/**
 * Data for the public Alpha Engine page. Every section has its own loader and fails on its own.
 *
 * SOURCE is 'fixture' until the engine endpoints are wired (research-context v1.2, portfolio risk, and a
 * /api/track-record endpoint that does not exist yet). Swapping a loader to the live API changes nothing else:
 * each returns the same shape as the endpoint, and a rejected or empty result hides only its own section.
 */
import marketWeather from './fixtures/marketWeather.json'
import rangeContexts from './fixtures/rangeContexts.json'
import trackRecord from './fixtures/trackRecord.json'
import whatWeTested from './fixtures/whatWeTested.json'
import engineHealth from './fixtures/engineHealth.json'

export const SOURCE = 'fixture'

export const VERDICT = { shipped: 'Shipped', passed: 'Passed', did_not_help: "Didn't help", testing: 'Still testing' }

const later = (value) => new Promise((resolve) => setTimeout(() => resolve(value), 0))

/** SPY: research-context (market state, sentence) + portfolio risk for one share (the normal-week range). */
export function loadMarketWeather() {
  return later(marketWeather)
}

/** research-context v1.2 for one ticker; resolves null when the engine has no context for it. */
export function loadRangeContext(ticker) {
  const symbol = String(ticker ?? '').trim().toUpperCase()
  return later(rangeContexts[symbol] ?? null)
}

export const SAMPLE_TICKERS = Object.keys(rangeContexts)

/** Shape of the planned /api/track-record: { weekly: [{week, promised, actual, n}], byBand: [{band, coverage, n}],
 *  misses: [{symbol, date, range: [low, high], actual}] }. */
export function loadTrackRecord() {
  return later(trackRecord)
}

export function loadWhatWeTested() {
  return later(whatWeTested)
}

export function loadEngineHealth() {
  return later(engineHealth)
}
