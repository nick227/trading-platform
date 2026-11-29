import { createExternalEvidenceAdapters } from '../services/ai/externalEvidenceAdapters.js'

export const SESSION = '2026-11-24'
export const NEXT_SESSION = '2026-11-25'
export const POST_CLOSE = new Date('2026-11-24T21:45:00Z')
export const NEXT_OPEN = new Date('2026-11-25T14:50:00Z')

export function acceptanceEnv(base = process.env) {
  return {
    ...base,
    ENABLE_FLAGSHIP_STOCK_TRADER: 'true',
    ENABLE_AI_PAID_CALLS: 'true',
    ENABLE_AI_SCHEDULER: 'true',
    ENABLE_USER_AI_TRADERS: 'true',
    AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS: '100000',
    AI_STOCK_TRADER_BOT_BUDGET_CENTS: '100000',
    AI_USER_TRADER_MONTHLY_BUDGET_CENTS: '100000',
    AI_STOCK_TRADER_RESERVE_CENTS_PER_CALL: '5',
    AI_STOCK_TRADER_DB_INTEGRATION_ATTESTED: 'false'
  }
}

export function emptyEvidenceRegistry() {
  return createExternalEvidenceAdapters({
    news: async () => [],
    filings: async () => []
  })
}

export function acceptanceProvider() {
  const calls = []
  return {
    calls,
    async completeStructured({ systemPrompt }) {
      calls.push(systemPrompt.slice(0, 48))
      const usage = { prompt_tokens: 12, completion_tokens: 12, total_tokens: 24 }
      if (systemPrompt.includes('investment researcher')) {
        return { model: 'gpt-4o-mini', usage, structured: { focus: 'Snapshot is sufficient', requests: [] } }
      }
      if (systemPrompt.includes('Technical Breakout')) {
        return {
          model: 'gpt-4o-mini',
          usage,
          structured: {
            asOfSession: SESSION,
            marketSummary: 'Acceptance fixture',
            decisions: [{
              symbol: 'AAPL', action: 'BUY', confidence: 0.8, targetAllocationPct: 0.1,
              entryType: 'next_open', exitRule: { takeProfitPct: 8, stopLossPct: 4 },
              thesis: 'Acceptance buy', evidence: ['Price is above the 20-day average']
            }]
          }
        }
      }
      return {
        model: 'gpt-4o-mini',
        usage,
        structured: {
          marketSummary: 'Acceptance fixture',
          decisions: [{
            symbol: 'AAPL', action: 'BUY', confidence: 0.8, targetAllocationPct: 0.1,
            thesis: 'Acceptance buy', evidence: ['Eligible shortlist'],
            risks: ['Fixture'], exitRule: { takeProfitPct: 8, stopLossPct: 4 }
          }]
        }
      }
    }
  }
}

export function sessionEngine(endSession) {
  const dates = []
  let cursor = new Date(`${endSession}T00:00:00Z`)
  while (dates.length < 70) {
    const day = cursor.getUTCDay()
    if (day !== 0 && day !== 6) dates.push(cursor.toISOString().slice(0, 10))
    cursor = new Date(cursor.getTime() - 86_400_000)
  }
  dates.reverse()
  const bars = dates.map((date, index) => {
    const price = Number((100 + index * 0.2).toFixed(2))
    return [date, price, price + 1, price - 1, price, 250000]
  })
  return {
    async getDailyBars(_symbol, start, rangeEnd) {
      return { bars: bars.filter(bar => bar[0] >= start && bar[0] <= rangeEnd) }
    },
    async getSessionClose(ticker, target) {
      const row = bars.find(bar => bar[0] === target) || bars[bars.length - 1]
      return { ticker, session: target, open: row[1], close: row[4] }
    }
  }
}
