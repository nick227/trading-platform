import { describe, it, expect } from 'vitest'
import { exitKind, slippageOf, excursions, barsDuring, reviewOf, scheduleStamp } from '../../src/v2/review.js'
import { checkIn, recordFill } from '../../src/v2/fills.js'
import { planFromIdea } from '../../src/v2/events.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const bar = (hhmm, o, h, l, c) => ({ t: `2026-12-21T${hhmm}:00Z`, o, h, l, c, v: 1 })

describe('L2 review math', () => {
  it('classifies the exit by distance to the plan lines', () => {
    expect(exitKind({ sell: 99.02, stop: 99, goal: 102, riskPerShare: 1 })).toBe('stop')
    expect(exitKind({ sell: 101.9, stop: 99, goal: 102, riskPerShare: 1 })).toBe('goal')
    expect(exitKind({ sell: 100.6, stop: 99, goal: 102, riskPerShare: 1 })).toBe('manual')
  })
  it('measures planned vs actual slippage in cents per share and dollars', () => {
    const s = slippageOf({ entry: 100, stop: 99, goal: 102, buy: 100.06, sell: 98.95, qty: 100, riskPerShare: 1 })
    expect(s.entry).toEqual({ planned: 100, actual: 100.06, perShare: 0.06, cents: 600 })
    expect(s.exit).toEqual({ planned: 99, actual: 98.95, perShare: 0.05, cents: 500, shares: 100 })
    expect(slippageOf({ entry: 100, stop: 99, goal: 102, buy: 100, sell: 100.6, qty: 10, riskPerShare: 1 })).toMatchObject({ exitKind: 'manual', exit: null })
  })
  it('MFE/MAE come from the bars while the trade was open', () => {
    const bars = [bar('14:40', 99, 99.5, 98, 99.2), bar('14:41', 100, 100.2, 99.7, 100.1), bar('14:42', 100.1, 101.4, 99.8, 101), bar('14:43', 101, 101.1, 100.4, 100.5), bar('14:44', 100.5, 103, 100, 102)]
    const during = barsDuring(bars, '2026-12-21T14:41:30Z', '2026-12-21T14:43:20Z')
    expect(during.map((b) => b.t.slice(11, 16))).toEqual(['14:41', '14:42', '14:43'])
    const x = excursions({ bars: during, buy: 100.05, sell: 100.5, qty: 100, riskPerShare: 1 })
    expect(x.mfe).toEqual({ perShare: 1.35, cents: 13500, r: 1.35 })
    expect(x.mae).toEqual({ perShare: 0.35, cents: 3500, r: 0.35 })
    expect(x.captured).toBe(0.33)
    expect(x.gaveBack).toEqual({ perShare: 0.9, cents: 9000 })
  })
  it('stamps the Schedule block with R and the check-in tag', () => {
    const event = { symbol: 'NVDA', checkIn: 'followed', current: { entryPrice: 100, stopPrice: 99, goalPrice: 102 },
      fills: [{ side: 'buy', price: 100, qty: 100, filledAt: '2026-12-21T14:41:00Z' }, { side: 'sell', price: 101.2, qty: 100, filledAt: '2026-12-21T14:50:00Z' }] }
    expect(scheduleStamp(event)).toEqual({ text: '+1.2R · Followed', tone: 'up', needsCheckIn: false })
    expect(scheduleStamp({ ...event, checkIn: 'late', fills: [event.fills[0], { ...event.fills[1], price: 99.2 }] })).toMatchObject({ text: '−0.8R · Late', tone: 'down' })
    expect(scheduleStamp({ ...event, checkIn: null }).text).toBe('+1.2R · Check in')
    expect(scheduleStamp({ ...event, fills: [event.fills[0]] })).toBeNull()
    // R stays on the planned stop after a moved stop.
    expect(reviewOf({ ...event, current: { ...event.current, stopPrice: 100.5, sizingInputs: { riskStop: 99 } } }).r).toBe(1.2)
  })
})

describe('check-in note', () => {
  it('keeps one trimmed line, replaces on re-answer, refuses long notes', async () => {
    const db = memoryPrisma({ predictions: [{ id: 'p1', session: '2026-12-21', symbol: 'NVDA', setupId: 'orb', windowStartAt: new Date('2026-12-21T14:35:00Z'), windowEndAt: new Date('2026-12-21T15:30:00Z'), rules: { entry: 138.4, stop: 136.9, goal: 141.4 } }] })
    const { event } = await planFromIdea(db, { userId: 'u1', predictionId: 'p1', now: new Date('2026-12-21T14:00:00Z') })
    await recordFill(db, { userId: 'u1', eventId: event.id, side: 'buy', price: 138.4, now: new Date('2026-12-21T14:41:00Z') })
    await recordFill(db, { userId: 'u1', eventId: event.id, side: 'sell', price: 139, now: new Date('2026-12-21T14:45:00Z') })
    const a = await checkIn(db, { userId: 'u1', eventId: event.id, answer: 'late', note: '  chased   the open  ' })
    expect(a).toMatchObject({ checkIn: 'late', checkInNote: 'chased the open' })
    const b = await checkIn(db, { userId: 'u1', eventId: event.id, answer: 'followed', note: '' })
    expect(b).toMatchObject({ checkIn: 'followed', checkInNote: null })
    await expect(checkIn(db, { userId: 'u1', eventId: event.id, answer: 'other', note: 'x'.repeat(141) })).rejects.toMatchObject({ code: 'NOTE_TOO_LONG' })
  })
})
