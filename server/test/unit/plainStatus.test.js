import { describe, it, expect } from 'vitest'
import { plainActivity, plainEvaluation } from '../../src/services/fleet/plainStatus.js'
import { summarizeActivity } from '../../src/services/platformResultsService.js'

// The technical summaries below are real production evaluations (2026-12-04); Admin keeps them as-is.
describe('public status wording', () => {
  it('turns evaluation diagnostics into one plain sentence', () => {
    const ev = (outcome, reasonCode, humanSummary, symbolsEvaluated = ['SPY']) => plainEvaluation({ outcome, reasonCode, humanSummary, symbolsEvaluated })
    expect(ev('skipped_stale_data', 'stale_market_data', 'Market data is stale: latest completed bar is 2026-12-03, expected 2026-12-04')).toBe('Waited for the latest closing prices.')
    expect(ev('no_qualified_signal', 'no_qualified_signal', 'Published research has no qualifying signal for SPY')).toBe('Reviewed SPY; nothing met its rules.')
    expect(ev('research_unavailable', 'no_research_prediction', 'No Alpha research publication available for SPY')).toBe('No Alpha Engine research for SPY yet, so no trade.')
    expect(ev('blocked_by_risk', 'all_scores_healthy', 'Position size $1456.16 exceeds 10% cap ($1000.00); Risk per trade 14.56% exceeds 2.00% limit')).toBe('Held: the order was larger than its 10% position limit.')
    expect(ev('error', 'research_claim_exists', 'AI research did not complete for 2026-12-04: research_claim_exists', ['SPY', 'QQQ'])).toBe('Research was already running; it will check again next session.')
    expect(ev('hold', 'open_check_complete', 'Open settlement check for 2026-12-04: no pending orders')).toBe('Checked the open; nothing to fill.')
    expect(ev('paused', 'flagship_not_enabled', 'AI Stock Trader requires ENABLE_FLAGSHIP_STOCK_TRADER and ENABLE_AI_PAID_CALLS')).toBe('AI research is switched off, so it did not trade.')
    expect(ev('hold', 'something_new', 'Reviewed universe for 2026-12-04: no orders queued', ['SPY', 'QQQ'])).toBe('Reviewed its stocks; nothing met its rules.')
    expect(ev('observed', 'unknown_code_x', 'raw_internal_state for 2026-12-04', ['SPY', 'QQQ'])).toBe('Reviewed its stocks; no trade.')
  })

  it('keeps plain events, rewrites technical ones and leaves out internal plumbing', () => {
    expect(plainActivity({ kind: 'decision', summary: 'Flagship controlled real-provider connectivity smoke passed (no trading).' })).toBeNull()
    expect(plainActivity({ kind: 'waiting', reason: 'no_research_prediction', summary: 'No ranked Alpha prediction for SPY' })).toBe('No Alpha Engine research for SPY yet, so no trade.')
    expect(plainActivity({ kind: 'held_by_risk', summary: 'Risk check held the trade' })).toBe('Held by a safety limit.')
    expect(plainActivity({ kind: 'decision', summary: 'Signal generated: buy for SPY' })).toBe('Signal to buy SPY.')
    expect(plainActivity({ kind: 'waiting', reason: null, summary: 'blocked: rsi_threshold_not_met for NVDA' })).toBe('Waiting; NVDA did not meet its conditions.')
    expect(plainActivity({ kind: 'rule', reason: null, summary: 'Price crossed above $120' })).toBe('Price crossed above $120')

    const at = new Date('2026-12-04T21:00:00Z')
    const out = summarizeActivity([
      { type: 'decision_made', detail: 'Flagship controlled real-provider connectivity smoke passed (no trading).', createdAt: at },
      { type: 'execution_created', detail: 'Bought 3 SPY at $640.10', createdAt: at },
      { type: 'execution_skipped', detail: 'No ranked Alpha prediction for SPY', metadata: { reason: 'no_research_prediction' }, createdAt: at }
    ])
    expect(out.map(a => a.summary)).toEqual(['Bought 3 SPY at $640.10', 'No Alpha Engine research for SPY yet, so no trade.'])
  })
})
