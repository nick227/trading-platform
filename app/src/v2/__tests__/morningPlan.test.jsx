import { describe, expect, it } from 'vitest'
import { dayStatus, marketEvents } from '../dayPlan.js'
import { addedText, reliabilityOf } from '../tradeCopy.js'

const CAL = { openAt: '2026-12-28T14:30:00.000Z', closeAt: '2026-12-28T21:00:00.000Z' }
const day = (over = {}) => ({ session: '2026-12-28', today: '2026-12-28', calendar: CAL, events: [], ...over })
const pick = (symbol, at) => ({ id: `${symbol}:${at}`, symbol, windowStartAt: at })

describe('Daily planning status line', () => {
  it('before the open says when the market opens; on a later day it names the weekday', () => {
    expect(dayStatus(day({ now: '2026-12-28T13:00:00.000Z' })).next).toBe('Market opens 8:30 AM CT')
    expect(dayStatus(day({ today: '2026-12-26', now: '2026-12-26T18:00:00.000Z' })).next).toBe('Market opens Mon 8:30 AM CT')
  })

  it('during the session names the next window, else when the market closes; after the close says so', () => {
    const picks = [pick('SPY', '2026-12-28T15:00:00.000Z'), pick('QQQ', '2026-12-28T14:35:00.000Z')]
    expect(dayStatus(day({ now: '2026-12-28T14:40:00.000Z' }), picks).next).toBe('Next: SPY window opens 9:00 AM')
    expect(dayStatus(day({ now: '2026-12-28T16:00:00.000Z' }), picks).next).toBe('Market closes 3:00 PM')
    expect(dayStatus(day({ now: '2026-12-28T21:30:00.000Z' })).next).toBe('Market closed for the day')
  })

  it('counts each status and leaves out skipped and cancelled trades', () => {
    const events = [
      { kind: 'trade', state: 'planned' }, { kind: 'trade', state: 'watching' }, { kind: 'trade', state: 'in_trade' },
      { kind: 'trade', state: 'done' }, { kind: 'trade', state: 'skipped' }, { kind: 'note', state: 'planned' },
    ]
    expect(dayStatus(day({ events }), [pick('SPY', CAL.openAt)]).counts).toEqual({ suggested: 1, scheduled: 1, watching: 1, practicing: 0, holding: 1, done: 1 })
  })
})

describe('Daily planning market events', () => {
  it('lists the day’s releases with their time and earnings within five days, nothing older', () => {
    const d = day({
      macro: { covered: true, items: [{ id: 'cpi', date: '2026-12-28', at: '2026-12-28T13:30:00.000Z', label: 'CPI' }, { id: 'opex', date: '2026-12-28', label: 'Options expiration', allDay: true }] },
      earnings: { items: [{ symbol: 'NVDA', date: '2026-12-30' }, { symbol: 'AAPL', date: '2026-12-24' }, { symbol: 'MSFT', date: '2027-01-20' }] },
    })
    expect(marketEvents(d).map((e) => `${e.when} ${e.text}`)).toEqual(['7:30 AM CPI', 'Today Options expiration', 'Wed NVDA reports earnings'])
  })

  it('is empty when the day has no releases or earnings data', () => {
    expect(marketEvents(day())).toEqual([])
    expect(marketEvents(null)).toEqual([])
  })
})

describe('What Add to schedule does', () => {
  const p = { symbol: 'NVDA', windowStartAt: '2026-12-28T14:35:00.000Z' }
  it('says when watching starts and that nothing is bought for you', () => {
    expect(addedText(p, day(), true, false)).toBe('Adding it puts it on your schedule. We watch NVDA from 8:35 AM and alert you when the condition is met. Nothing is bought for you.')
    expect(addedText(p, day(), true, true)).toContain('We watch NVDA on Mon, Dec 28, from 8:35 AM')
  })
  it('is honest when the price moves and cannot be alerted', () => {
    expect(addedText(p, day(), false, false)).toContain('we can’t alert you')
  })
})

describe('Reliability label', () => {
  it('never reads stronger than the evidence', () => {
    const r = (evidence) => reliabilityOf({ setupId: 'orb', evidence })?.text
    expect(r({ verdict: 'no_proven_edge', backtest: { n: 214, avg_r: 0.5 } })).toBe('Practice · no proven edge')
    expect(r({ n: 14, validated: false })).toBe('Practice · no proven edge')
    expect(r({ verdict: 'validated' })).toBe('Tested · supported')
    expect(r(undefined)).toBe('Untested')
    expect(reliabilityOf({ evidence: { verdict: 'validated' } })).toBeNull() // a personal trade has no setup to grade
  })
})
