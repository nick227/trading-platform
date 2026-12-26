// MP5 Daily plan: 'hours you trade' decides which setups are suggested; the others stay listed, never hidden.
import { describe, it, expect } from 'vitest'
import { pickSuggestions, inTradingHours } from '../../src/v2/suggestions.js'
import { updatePreferences } from '../../src/v2/settings.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const day = (hours) => ({
  now: '2026-12-21T13:00:00Z', hours, events: [],
  calendar: { openAt: '2026-12-21T14:30:00Z', closeAt: '2026-12-21T21:00:00Z' },
  plan: { published: true, predictions: [
    { id: 'a', symbol: 'SPY', setupId: 'orb', windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z' },
    { id: 'b', symbol: 'QQQ', setupId: 'pd_reclaim', windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T20:55:00Z' },
    { id: 'c', symbol: 'NVDA', setupId: 'pd_reclaim', windowStartAt: '2026-12-21T16:30:00Z', windowEndAt: '2026-12-21T20:55:00Z' },
  ] },
})

describe('hours you trade', () => {
  it('first hour: only setups starting in the first 60 minutes are suggested; the rest stay listed', () => {
    const { picks, more } = pickSuggestions(day('first_hour'), { count: 3 })
    expect(picks.map((p) => p.id)).toEqual(['a', 'b'])
    expect(more.map((p) => p.id)).toEqual(['c'])
  })
  it('the whole session suggests all, in time order', () => {
    expect(pickSuggestions(day('all'), { count: 3 }).picks.map((p) => p.id)).toEqual(['a', 'b', 'c'])
    expect(inTradingHours(day().plan.predictions[2], day(), 'morning')).toBe(true) // 11:30 ET < 9:30 + 150 min
  })
  it('is saved as an explicit preference and validated', async () => {
    const db = memoryPrisma()
    expect(await updatePreferences(db, { userId: 'u', changes: { tradingHours: 'morning' } })).toMatchObject({ tradingHours: 'morning' })
    await expect(updatePreferences(db, { userId: 'u', changes: { tradingHours: 'evening' } })).rejects.toMatchObject({ code: 'BAD_VALUE' })
  })
})
