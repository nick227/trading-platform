/**
 * Data for /alpha-engine. One loader per section; a rejected or empty result hides only that section.
 *
 * Until the engine endpoints are wired, loaders read fixtures in the endpoints' exact shapes:
 *   research-context v1.2 (live) · POST /api/portfolio/risk v1 (live) · GET /api/track-record (#70)
 *   GET /api/run-log (queued) · GET /api/capabilities (queued)
 * Fixtures are never served in a production build: there every fixture loader rejects, so its section hides.
 */
import rangeContexts from './fixtures/rangeContexts.json'
import today from './fixtures/today.json'
import trackRecord from './fixtures/trackRecord.json'
import whatWeTested from './fixtures/whatWeTested.json'
import runLog from './fixtures/runLog.json'
import capabilities from './fixtures/capabilities.json'

export const SOURCE = 'fixture'
const FIXTURES_ALLOWED = !import.meta.env.PROD

export const VERDICT = { shipped: 'Shipped', passed: 'Passed', did_not_help: "Didn't help", testing: 'Still testing' }
/** The public page's three chips. */
export const CHIP = { shipped: 'passed', passed: 'passed', did_not_help: 'failed', testing: 'testing' }

const fixture = (value) =>
  FIXTURES_ALLOWED
    ? new Promise((resolve) => setTimeout(() => resolve(value), 0))
    : Promise.reject(new Error('fixtures are not served in production'))

/** research-context v1.2; null when the engine has no context for the ticker. */
export function loadRangeContext(ticker) {
  const symbol = String(ticker ?? '').trim().toUpperCase()
  return fixture(rangeContexts[symbol] ?? null)
}

export const SAMPLE_TICKERS = ['AAPL', 'NVDA', 'SMCI']

/** Holdings + watchlist (TradeLoom), portfolio risk for the holdings, and research-context for every ticker. */
export async function loadToday() {
  const base = await fixture(today)
  const tickers = [...base.holdings.map((h) => h.ticker), ...base.watchlist]
  const contexts = Object.fromEntries(tickers.map((t) => [t, rangeContexts[t] ?? null]))
  return { ...base, contexts }
}

export const loadTrackRecord = () => fixture(trackRecord)
export const loadWhatWeTested = () => fixture(whatWeTested)
export const loadRunLog = () => fixture(runLog)
export const loadCapabilities = () => fixture(capabilities)
