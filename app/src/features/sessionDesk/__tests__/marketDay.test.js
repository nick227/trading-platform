import { describe, expect, it } from 'vitest'
import { exchangeSessionDate, marketPeriod } from '../marketDay'

describe('marketDay', () => {
  it('computes exchange session date in America/New_York', () => {
    // 2026-01-07T02:00:00Z is still 2026-01-06 21:00 in New York
    expect(exchangeSessionDate(new Date('2026-01-07T02:00:00.000Z'))).toBe('2026-01-06')
  })

  it('classifies exchange periods accurately', () => {
    // EST (UTC-5) in January
    expect(marketPeriod(new Date('2026-01-06T13:00:00.000Z')).id).toBe('PRE_MARKET') // 08:00 ET
    expect(marketPeriod(new Date('2026-01-06T14:45:00.000Z')).id).toBe('MARKET_OPEN') // 09:45 ET
    expect(marketPeriod(new Date('2026-01-06T15:30:00.000Z')).id).toBe('MORNING') // 10:30 ET
    expect(marketPeriod(new Date('2026-01-06T17:30:00.000Z')).id).toBe('MIDDAY') // 12:30 ET
    expect(marketPeriod(new Date('2026-01-06T20:00:00.000Z')).id).toBe('AFTERNOON') // 15:00 ET
    expect(marketPeriod(new Date('2026-01-06T21:15:00.000Z')).id).toBe('MARKET_CLOSE') // 16:15 ET
    expect(marketPeriod(new Date('2026-01-06T22:00:00.000Z')).id).toBe('POST_MARKET') // 17:00 ET
  })

  it('marks weekends as closed post-market', () => {
    const sat = marketPeriod(new Date('2026-01-10T15:00:00.000Z'))
    expect(sat.id).toBe('POST_MARKET')
    expect(sat.isWeekend).toBe(true)
    expect(sat.isMarketClosed).toBe(true)
  })
})
