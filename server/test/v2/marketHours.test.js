import { describe, it, expect } from 'vitest'
import { marketActive, marketPaced } from '../../../worker/src/v2/marketHours.js'

describe('worker market pacing', () => {
  it('is active from 30 minutes before the open to 15 after the close, half days and holidays included', () => {
    expect(marketActive(new Date('2026-12-28T13:59:00Z'))).toBe(false) // 8:59 ET
    expect(marketActive(new Date('2026-12-28T14:00:00Z'))).toBe(true)  // 9:00 ET
    expect(marketActive(new Date('2026-12-28T21:14:00Z'))).toBe(true)  // 4:14 PM ET
    expect(marketActive(new Date('2026-12-28T21:15:00Z'))).toBe(false)
    expect(marketActive(new Date('2026-12-24T18:20:00Z'))).toBe(false) // half day: closed 1 PM ET + 15
    expect(marketActive(new Date('2026-12-25T16:00:00Z'))).toBe(false) // Christmas
    expect(marketActive(new Date('2026-12-26T16:00:00Z'))).toBe(false) // Saturday
  })

  it('runs every call in market hours and every n-th call when closed', () => {
    let clock = new Date('2026-12-25T16:00:00Z')
    let runs = 0
    const paced = marketPaced(() => { runs += 1 }, { now: () => clock, idleEvery: 12 })
    for (let i = 0; i < 24; i += 1) paced()
    expect(runs).toBe(2)
    clock = new Date('2026-12-28T15:00:00Z')
    for (let i = 0; i < 10; i += 1) paced()
    expect(runs).toBe(12)
  })

  it('past the reviewed calendar it runs at full speed instead of throwing inside the timer', () => {
    expect(() => marketActive(new Date('2029-03-01T15:00:00Z'))).not.toThrow()
    expect(marketActive(new Date('2029-03-01T15:00:00Z'))).toBe(true)
  })
})
