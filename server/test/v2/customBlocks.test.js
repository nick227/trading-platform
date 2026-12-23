import { describe, it, expect } from 'vitest'
import { createCustom, scheduleBlock, cancelBlock, setState, editBlock, planFromIdea } from '../../src/v2/events.js'
import { recordFill } from '../../src/v2/fills.js'
import { loadDay, loadMonth } from '../../src/v2/dayView.js'
import { macroFor, upcomingMacro, macroOverlaps } from '../../src/v2/macro.js'
import { caseAgainst } from '../../src/v2/brief.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const U = 'u1'
const MON = new Date('2026-12-21T14:00:00Z') // Mon 8:00 AM CT, before the open
const W = { windowStartAt: '2026-12-21T15:00:00.000Z', windowEndAt: '2026-12-21T16:30:00.000Z' }
const AAPL = { custom: true, symbol: 'aapl', title: '  Mid-morning   pullback ', thesis: 'Waiting near Friday’s close.', entryPrice: 228.5, stopPrice: 227, goalPrice: 231.5 }
const noEarnings = async () => null

describe('L4 custom blocks', () => {
  it('creates an unscheduled block with no window, sized when levels are complete, a draft when not', async () => {
    const db = memoryPrisma()
    const { event, current } = await createCustom(db, { userId: U, body: AAPL, now: MON })
    expect(event).toMatchObject({ state: 'unscheduled', symbol: 'AAPL', predictionId: null, session: '2026-12-21', title: 'Mid-morning pullback' })
    expect(current).toMatchObject({ version: 1, windowStartAt: null, windowEndAt: null, sizedQty: 66 })
    const draft = await createCustom(db, { userId: U, body: { custom: true, symbol: 'NVDA' }, now: MON })
    expect(draft.current).toMatchObject({ sizedQty: null, entryPrice: null })
    expect(db.alertFire.rows.map((a) => a.kind)).toEqual(['created', 'created'])
  })

  it('validates symbol, day, text, levels and planned windows', async () => {
    const db = memoryPrisma()
    const make = (body, now = MON) => createCustom(db, { userId: U, body: { custom: true, symbol: 'AAPL', ...body }, now })
    await expect(make({ symbol: 'GME' })).rejects.toMatchObject({ code: 'BAD_SYMBOL' })
    await expect(make({ predictionId: 'p1' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(make({ session: '2026-12-25' })).rejects.toMatchObject({ code: 'MARKET_CLOSED' })
    await expect(make({ session: '2026-12-18' })).rejects.toMatchObject({ code: 'PAST_SESSION' })
    await expect(make({ title: 'x'.repeat(81) })).rejects.toMatchObject({ code: 'TOO_LONG' })
    await expect(make({ entryPrice: 100, stopPrice: 101 })).rejects.toMatchObject({ code: 'BAD_LEVELS' })
    await expect(make({ state: 'planned' })).rejects.toMatchObject({ code: 'WINDOW_REQUIRED' })
    await expect(make({ state: 'planned', windowStartAt: '2026-12-21T14:00:00Z', windowEndAt: W.windowEndAt })).rejects.toMatchObject({ code: 'WINDOW_OUTSIDE_SESSION' })
    await expect(make({ state: 'planned', windowStartAt: W.windowStartAt, windowEndAt: '2026-12-21T20:58:00Z' })).rejects.toMatchObject({ code: 'WINDOW_PAST_CLOSEOUT' })
    await expect(make({ state: 'planned', ...W }, new Date('2026-12-21T17:00:00Z'))).rejects.toMatchObject({ code: 'WINDOW_CLOSED' })
    // Christmas Eve 2026 closes at 1:00 PM ET: close-out 12:55 PM ET.
    await expect(make({ session: '2026-12-24', state: 'planned', windowStartAt: '2026-12-24T15:00:00Z', windowEndAt: '2026-12-24T18:00:00Z' })).rejects.toMatchObject({ code: 'WINDOW_PAST_CLOSEOUT' })
    const ok = await make({ session: '2026-12-24', state: 'planned', windowStartAt: '2026-12-24T15:00:00Z', windowEndAt: '2026-12-24T17:55:00Z' })
    expect(ok.event.state).toBe('planned')
  })

  it('places a block on the grid as a new version, moves it back, and refuses while watching', async () => {
    const db = memoryPrisma()
    const { event } = await createCustom(db, { userId: U, body: AAPL, now: MON })
    await expect(setState(db, { userId: U, eventId: event.id, state: 'watching', now: MON })).rejects.toMatchObject({ code: 'BAD_TRANSITION' })
    await expect(editBlock(db, { userId: U, eventId: event.id, changes: { windowEndAt: W.windowEndAt } })).rejects.toMatchObject({ code: 'BAD_TRANSITION' })
    const edited = await editBlock(db, { userId: U, eventId: event.id, changes: { stopPrice: 227.5, thesis: 'Tighter.' } })
    expect(edited.event.thesis).toBe('Tighter.')
    const placed = await scheduleBlock(db, { userId: U, eventId: event.id, body: W, now: MON })
    expect(placed.event.state).toBe('planned')
    expect(placed.current).toMatchObject({ version: 3, stopPrice: 227.5, sizedQty: 100 })
    expect(placed.current.windowStartAt.toISOString()).toBe(W.windowStartAt)
    await expect(scheduleBlock(db, { userId: U, eventId: event.id, body: W, now: MON })).rejects.toMatchObject({ code: 'BAD_TRANSITION', statusCode: 409 })
    await setState(db, { userId: U, eventId: event.id, state: 'unscheduled' })
    await scheduleBlock(db, { userId: U, eventId: event.id, body: W, now: MON })
    await setState(db, { userId: U, eventId: event.id, state: 'watching', now: MON })
    await expect(setState(db, { userId: U, eventId: event.id, state: 'unscheduled' })).rejects.toMatchObject({ code: 'ACTIVE_BLOCK' })
    expect(db.alertFire.rows.map((a) => a.kind)).toEqual(['created', 'scheduled', 'unscheduled', 'scheduled', 'armed'])
  })

  it('a block saved on an earlier day moves to the day it is placed on', async () => {
    const db = memoryPrisma()
    const fri = new Date('2026-12-18T14:00:00Z')
    const { event } = await createCustom(db, { userId: U, body: AAPL, now: fri })
    expect(event.session).toBe('2026-12-18')
    const placed = await scheduleBlock(db, { userId: U, eventId: event.id, body: { ...W, title: 'Edited title', thesis: 'Edited note' }, now: MON })
    expect(placed.event.session).toBe('2026-12-21')
    expect(placed.event).toMatchObject({ title: 'Edited title', thesis: 'Edited note' })
    await expect(scheduleBlock(db, { userId: U, eventId: (await createCustom(db, { userId: U, body: AAPL, now: MON })).event.id,
      body: { windowStartAt: '2026-12-18T15:00:00Z', windowEndAt: '2026-12-18T16:00:00Z' }, now: MON })).rejects.toMatchObject({ code: 'PAST_SESSION' })
  })

  it('deletes only unscheduled blocks with no trades (soft cancel)', async () => {
    const db = memoryPrisma()
    const a = await createCustom(db, { userId: U, body: AAPL, now: MON })
    const { event } = await cancelBlock(db, { userId: U, eventId: a.event.id })
    expect(event.state).toBe('cancelled')
    expect(db.calendarEvent.rows).toHaveLength(1)
    const b = await createCustom(db, { userId: U, body: { ...AAPL, state: 'planned', ...W }, now: MON })
    await expect(cancelBlock(db, { userId: U, eventId: b.event.id })).rejects.toMatchObject({ code: 'CANCEL_REFUSED', statusCode: 409 })
    await recordFill(db, { userId: U, eventId: b.event.id, side: 'buy', price: 228.6, now: new Date('2026-12-21T15:10:00Z') })
    await expect(cancelBlock(db, { userId: U, eventId: b.event.id })).rejects.toMatchObject({ code: 'CANCEL_REFUSED' })
  })

  it('the day keeps unscheduled blocks off the grid, carries earlier ones into today, hides cancelled', async () => {
    const db = memoryPrisma()
    const old = await createCustom(db, { userId: U, body: AAPL, now: new Date('2026-12-18T14:00:00Z') })
    const today = await createCustom(db, { userId: U, body: { custom: true, symbol: 'NVDA' }, now: MON })
    const gone = await createCustom(db, { userId: U, body: { custom: true, symbol: 'AMD' }, now: MON })
    await cancelBlock(db, { userId: U, eventId: gone.event.id })
    await createCustom(db, { userId: U, body: { ...AAPL, state: 'planned', ...W }, now: MON })
    const day = await loadDay(db, { userId: U, session: '2026-12-21', now: MON, loadEarnings: noEarnings })
    expect(day.events.map((e) => e.state)).toEqual(['planned'])
    expect(day.unscheduled.map((e) => [e.id, e.carried])).toEqual([[old.event.id, true], [today.event.id, false]])
    const fri = await loadDay(db, { userId: U, session: '2026-12-18', now: MON, loadEarnings: noEarnings })
    expect(fri.unscheduled.map((e) => e.id)).toEqual([old.event.id])
    db.calendarEvent.groupBy = async ({ where }) => db.calendarEvent.rows.filter((r) => r.userId === where.userId && !where.state.notIn.includes(r.state))
      .map((r) => ({ session: r.session, kind: r.kind, _count: { _all: 1 } }))
    db.setupPrediction.groupBy = async () => []
    const month = await loadMonth(db, { userId: U, month: '2026-12', now: MON })
    expect(month.days.find((d) => d.date === '2026-12-21').trades).toBe(1)
  })

  it('AE ideas still plan exactly as before', async () => {
    const db = memoryPrisma({ predictions: [{ id: 'p1', session: '2026-12-21', symbol: 'SPY', setupId: 'pd_reclaim', windowStartAt: new Date(W.windowStartAt), windowEndAt: new Date(W.windowEndAt), rules: { entry: 600, stop: 599, goal: 602 } }] })
    const { event } = await planFromIdea(db, { userId: U, predictionId: 'p1', now: MON })
    expect(event).toMatchObject({ state: 'planned', predictionId: 'p1' })
  })
})

describe('L4 macro calendar', () => {
  it('lists official release times in ET, converted correctly across DST', () => {
    const jan = macroFor('2027-01-13')
    expect(jan.items).toEqual([expect.objectContaining({ kind: 'cpi', label: 'Inflation report (CPI)', at: '2027-01-13T13:30:00.000Z', source: 'BLS' })])
    expect(macroFor('2027-07-14').items[0].at).toBe('2027-07-14T12:30:00.000Z') // EDT
    expect(macroFor('2027-03-17').items.find((m) => m.kind === 'fomc')).toMatchObject({ label: 'Fed rate decision + projections', at: '2027-03-17T18:00:00.000Z', sitOutMin: 60 })
    expect(macroFor('2027-10-27').items[0]).toMatchObject({ label: 'Fed strategy meeting', at: null, allDay: true })
    expect(macroFor('2027-04-14').items.map((m) => m.kind)).toEqual(['ppi']) // BLS, not the 15th
  })

  it('puts options expiration on the third Friday, or the trading day before a holiday', () => {
    expect(macroFor('2027-01-15').items[0]).toMatchObject({ kind: 'opex', label: 'Monthly options expiration', allDay: true })
    expect(macroFor('2027-06-17').items.map((m) => m.label)).toEqual(['Quarterly options expiration']) // Juneteenth Friday
    expect(macroFor('2027-06-18').items).toEqual([])
    expect(macroFor('2026-12-18').items[0].label).toBe('Quarterly options expiration')
  })

  it('late December 2026 has nothing scheduled; upcoming starts with the January jobs report', () => {
    for (const d of ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']) expect(macroFor(d)).toEqual({ covered: true, items: [] })
    expect(upcomingMacro('2026-12-22').items.map((m) => m.id)).toEqual(['nfp-2027-01-08', 'cpi-2027-01-13', 'ppi-2027-01-14', 'opex-2027-01-15', 'fomc-2027-01-27'])
    expect(macroFor('2028-01-05').covered).toBe(false)
  })

  it('flags a window that overlaps a release in Case against, factually', () => {
    const items = macroFor('2027-01-27').items
    expect(macroOverlaps(items, '2027-01-27T19:30:00Z', '2027-01-27T20:00:00Z')).toHaveLength(1) // inside the hour after 2:00 ET
    expect(macroOverlaps(items, '2027-01-27T20:00:00Z', '2027-01-27T20:30:00Z')).toHaveLength(0)
    const day = { session: '2027-01-27', today: '2027-01-27', macro: { covered: true, items }, earnings: { items: [] }, plan: { predictions: [] }, feed: { symbols: [] } }
    const event = { symbol: 'SPY', state: 'planned', current: { entryPrice: 600, stopPrice: 599, goalPrice: 602, windowStartAt: '2027-01-27T18:30:00Z', windowEndAt: '2027-01-27T19:30:00Z' } }
    const lines = caseAgainst(day, { event })
    expect(lines.find((l) => l.key === 'macro')?.text).toBe('Fed rate decision is scheduled at 1 PM CT, inside this window.')
  })
})
