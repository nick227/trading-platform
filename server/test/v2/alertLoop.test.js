import { describe, it, expect } from 'vitest'
import { createAlertLoop } from '../../../worker/src/v2/alertLoop.js'
import { planFromIdea, setState } from '../../src/v2/events.js'
import { memoryPrisma } from './support/memoryPrisma.js'
import { recordFill } from '../../src/v2/fills.js'

const NVDA = { id: 'p_nvda', session: '2026-12-21', symbol: 'NVDA', setupId: 'orb', windowStartAt: new Date('2026-12-21T14:35:00Z'),
  windowEndAt: new Date('2026-12-21T15:30:00Z'), rules: { entry: 138.4, stop: 136.9, goal: 141.4 } }
const quiet = { info() {}, warn() {}, error() {} }

async function setup() {
  const db = memoryPrisma({ predictions: [NVDA] })
  const { event } = await planFromIdea(db, { userId: 'u1', predictionId: 'p_nvda', now: new Date('2026-12-21T14:00:00Z') })
  await setState(db, { userId: 'u1', eventId: event.id, state: 'watching', now: new Date('2026-12-21T14:00:00Z') })
  let clock = new Date('2026-12-21T14:36:00Z')
  const loop = createAlertLoop({ prisma: db, log: quiet, now: () => clock, setTimer: () => 0, clearTimer: () => {} })
  await loop.start()
  const trade = async (iso, price) => { clock = new Date(iso); loop.onObservation({ symbol: 'NVDA', kind: 'trade', price, at: new Date(iso) }); await loop._drain() }
  return { db, event, loop, trade, setClock: (iso) => { clock = new Date(iso) } }
}
const kinds = (db) => db.alertFire.rows.filter((a) => a.feed === 'iex').map((a) => a.kind)

describe('worker alert loop', () => {
  it('fires window open, buy price and goal from live trades, then marks the block done', async () => {
    const { db, event, loop, trade } = await setup()
    expect(loop.health().watching).toBe(1)
    await trade('2026-12-21T14:36:00Z', 138.0)
    await trade('2026-12-21T14:40:00Z', 138.5)
    await trade('2026-12-21T14:50:00Z', 141.6)
    expect(kinds(db)).toEqual(['window_open', 'trigger', 'goal'])
    expect(db.calendarEvent.rows.find((e) => e.id === event.id).state).toBe('done')
  })

  it('ignores trades for other symbols and old (not live) trades', async () => {
    const { db, loop, setClock } = await setup()
    loop.onObservation({ symbol: 'AMD', kind: 'trade', price: 1, at: new Date('2026-12-21T14:36:00Z') })
    setClock('2026-12-21T14:40:00Z')
    loop.onObservation({ symbol: 'NVDA', kind: 'trade', price: 138.0, at: new Date('2026-12-21T14:39:00Z') })
    await loop._drain()
    expect(kinds(db)).toEqual(['stale_feed'])
  })

  it('does not re-fire after a restart', async () => {
    const { db, trade } = await setup()
    await trade('2026-12-21T14:36:00Z', 138.0)
    await trade('2026-12-21T14:40:00Z', 138.5)
    const restarted = createAlertLoop({ prisma: db, log: quiet, now: () => new Date('2026-12-21T14:41:00Z'), setTimer: () => 0, clearTimer: () => {} })
    await restarted.start()
    restarted.onObservation({ symbol: 'NVDA', kind: 'trade', price: 138.0, at: new Date('2026-12-21T14:41:00Z') })
    restarted.onObservation({ symbol: 'NVDA', kind: 'trade', price: 138.6, at: new Date('2026-12-21T14:41:00Z') })
    await restarted._drain()
    expect(kinds(db)).toEqual(['window_open', 'trigger'])
  })

  it('never checks a moving-level block, even if one is already watching', async () => {
    const db = memoryPrisma({ predictions: [{ ...NVDA, id: 'p_spy', symbol: 'SPY', setupId: 'vwap_reclaim' }] })
    const { event, current } = await planFromIdea(db, { userId: 'u1', predictionId: 'p_spy', now: new Date('2026-12-21T14:00:00Z') })
    await db.calendarEvent.update({ where: { id: event.id }, data: { state: 'watching' } })
    const loop = createAlertLoop({ prisma: db, log: quiet, now: () => new Date('2026-12-21T14:40:00Z'), setTimer: () => 0, clearTimer: () => {} })
    await loop.start()
    expect(loop.health().watching).toBe(0)
    expect(current.entryPrice).toBe(138.4)
  })

  it('closes the window on the timer when nothing happened', async () => {
    const { db, loop, trade, setClock } = await setup()
    await trade('2026-12-21T14:36:00Z', 138.0)
    setClock('2026-12-21T15:30:05Z')
    loop._tick(); await loop._drain()
    expect(kinds(db)).toEqual(['window_open', 'window_close'])
  })

  it('keeps watching a trade the user reports holding: get-out alert, then one close-out reminder', async () => {
    const { db, event, loop, trade, setClock } = await setup()
    await recordFill(db, { userId: 'u1', eventId: event.id, side: 'buy', price: 138.3, now: new Date('2026-12-21T14:37:00Z') })
    await loop._reload()
    expect(loop.health().watching).toBe(1)
    await trade('2026-12-21T15:40:00Z', 136.8) // no cross seen by us; the user's buy makes it triggered
    expect(kinds(db)).toContain('stop')
    expect(db.calendarEvent.rows.find((e) => e.id === event.id).state).toBe('in_trade') // the user still has to sell
    setClock('2026-12-21T20:55:00Z'); loop._tick(); await loop._drain()
    setClock('2026-12-21T20:56:00Z'); loop._tick(); await loop._drain()
    expect(db.alertFire.rows.filter((a) => a.kind === 'close_out')).toHaveLength(1)
  })

  it('warns once 10 minutes before the user’s own close-out (L9), then reminds at it', async () => {
    const { db, event, loop, setClock } = await setup()
    await db.riskProfile.create({ data: { userId: 'u1', closeOutMinutesBeforeClose: 15 } }) // close-out 3:45 PM ET = 20:45Z
    await recordFill(db, { userId: 'u1', eventId: event.id, side: 'buy', price: 138.3, now: new Date('2026-12-21T14:37:00Z') })
    await loop._reload()
    setClock('2026-12-21T20:30:00Z'); loop._tick(); await loop._drain()
    expect(db.alertFire.rows.filter((a) => a.kind === 'close_out_warning')).toHaveLength(0)
    setClock('2026-12-21T20:36:00Z'); loop._tick(); await loop._drain()
    setClock('2026-12-21T20:40:00Z'); loop._tick(); await loop._drain()
    expect(db.alertFire.rows.filter((a) => a.kind === 'close_out_warning')).toHaveLength(1)
    setClock('2026-12-21T20:45:30Z'); loop._tick(); await loop._drain()
    expect(db.alertFire.rows.filter((a) => a.kind === 'close_out')).toHaveLength(1)
  })
})
