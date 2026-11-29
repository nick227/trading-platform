import { describe, expect, it } from 'vitest'
import { readAiBotBrief } from '../../src/services/ai/aiBotBrief.js'

function both(row) {
  return ['flagship', 'personal'].map(() => readAiBotBrief(row))
}

describe('AI bot brief', () => {
  it('uses the same sentences for both bots', () => {
    const cases = [
      {
        name: 'scheduler off',
        row: { bot: { enabled: true }, env: { ENABLE_AI_SCHEDULER: 'false' } },
        sentence: 'nextCycle',
        includes: 'research clock is off',
        excludes: '4:45'
      },
      {
        name: 'disabled',
        row: { bot: null },
        sentence: 'doing',
        includes: 'not running'
      },
      {
        name: 'paused with a queued order and an open position',
        row: { bot: { enabled: false }, queuedOrdersCount: 1, openPositionsCount: 1 },
        sentence: 'ifPaused',
        includes: 'stay open',
        also: '9:50 a.m. ET'
      },
      {
        name: 'recorded simulated book',
        row: {
          bot: { enabled: true },
          accountKind: 'simulated',
          researchedSymbols: ['AAPL'],
          decision: { symbol: 'AAPL', action: 'BUY', why: 'Filing supported the entry' },
          positions: [{ symbol: 'AAPL', whyOpen: 'Filing supported the entry' }],
          benchmark: { botReturnPct: 1, marketReturnPct: 0, technicalReturnPct: 0 }
        },
        sentence: 'account',
        includes: 'Simulated account'
      }
    ]
    for (const item of cases) {
      const [flagship, personal] = both(item.row)
      expect(flagship.sentences, item.name).toEqual(personal.sentences)
      expect(flagship.liveTradingControl).toBe(false)
      expect(flagship.sentences[item.sentence]).toContain(item.includes)
      if (item.excludes) expect(flagship.sentences[item.sentence]).not.toContain(item.excludes)
      if (item.also) expect(flagship.sentences.ifPaused).toContain(item.also)
    }
    const recorded = readAiBotBrief(cases[3].row)
    expect(recorded.sentences.benchmark).toContain('technical baseline')
    expect(recorded.sentences.researched).toContain('AAPL')
    expect(recorded.sentences.decision).toContain('Filing supported the entry')
  })
})
