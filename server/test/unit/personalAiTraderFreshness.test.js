import { describe, expect, it } from 'vitest'
import { runPersonalAiTraderCycle } from '../../src/services/ai/personalAiTraderService.js'

const env = {
  ENABLE_USER_AI_TRADERS: 'true',
  ENABLE_AI_PAID_CALLS: 'true'
}

describe('personal AI trader freshness', () => {
  it('skips research when the SPY feed is behind the session', async () => {
    const result = await runPersonalAiTraderCycle('usr_freshness_probe', {
      env,
      now: new Date('2026-11-24T21:45:00Z'),
      session: '2026-11-24',
      engine: {
        getDailyBars: async () => ({ bars: [['2026-11-23', 1, 1, 1, 1, 1]] })
      }
    })
    expect(result).toMatchObject({
      ok: true,
      skipped: true,
      reason: 'market_data_not_fresh',
      asOfSession: '2026-11-24',
      lastSession: '2026-11-23'
    })
  })
})
