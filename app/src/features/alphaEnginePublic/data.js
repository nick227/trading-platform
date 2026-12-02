/**
 * Live data for /alpha-engine. No sample data: a section shows engine data or doesn't render.
 *   GET /api/alpha-engine/public/stock/:ticker   research-context v1.2 (public)
 *   GET /api/alpha-engine/public/accuracy        measured range coverage (public)
 *   GET /api/alpha-engine/public/my-stocks       holdings + contexts + portfolio risk (signed in)
 *   GET /api/alpha-engine/console/*              admin monitor (admins)
 * Queued engine endpoints, shown once they exist: /api/track-record (#70), /api/capabilities (#71), /api/run-log (#72).
 */
import { get } from '../../api/client'
import researchLedger from './researchLedger.json'

export const VERDICT = { shipped: 'Shipped', passed: 'Passed', did_not_help: "Didn't help", testing: 'Still testing' }
/** The public page's three chips. */
export const CHIP = { shipped: 'passed', passed: 'passed', did_not_help: 'failed', testing: 'testing' }

/** research-context for a ticker; null when the engine has no data for it (404). Other failures reject. */
export async function loadStock(ticker) {
  const symbol = String(ticker ?? '').trim().toUpperCase()
  if (!symbol) return null
  try {
    return await get(`/alpha-engine/public/stock/${encodeURIComponent(symbol)}`)
  } catch (error) {
    if (error?.status === 404 || error?.status === 400) return null
    throw error
  }
}

export const loadAccuracy = () => get('/alpha-engine/public/accuracy')
export const loadMyStocks = () => get('/alpha-engine/public/my-stocks')
export const loadResearch = () => Promise.resolve(researchLedger)

export const EXAMPLE_TICKERS = ['AAPL', 'NVDA', 'MSFT', 'TSLA']
