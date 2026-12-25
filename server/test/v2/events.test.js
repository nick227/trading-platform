import { describe, it, expect } from 'vitest'
import { planFromIdea, editBlock, setState, EventError } from '../../src/v2/events.js'
import { listAlerts } from '../../src/v2/alertFeed.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const NVDA = { id: 'p_nvda', session: '2026-12-21', symbol: 'NVDA', setupId: 'orb', windowStartAt: new Date('2026-12-21T14:35:00Z'),
  windowEndAt: new Date('2026-12-21T15:30:00Z'), rules: { entry: 138.4, stop: 136.9, goal: 141.4 } }
const BEFORE = new Date('2026-12-21T14:00:00Z')
const U = 'u1'

async function planned(db) { return planFromIdea(db, { userId: U, predictionId: 'p_nvda', now: BEFORE }) }

describe('Slice A block writes', () => {
  it('plans a trade from an idea with server-side sizing, once per idea', async () => {
    const db = memoryPrisma({ predictions: [NVDA] })
    const { event, current } = await planned(db)
    expect(event).toMatchObject({ state: 'planned', kind: 'trade', symbol: 'NVDA', predictionId: 'p_nvda' })
    expect(current).toMatchObject({ version: 1, author: 'user', entryPrice: 138.4, stopPrice: 136.9, goalPrice: 141.4, sizedQty: 66 })
    expect(event.currentVersionId).toBe(current.id)
    const again = await planned(db)
    expect(again.event.id).toBe(event.id)
    expect(db.calendarEvent.rows).toHaveLength(1)
  })

  it('edits create a new version and record the change against the idea', async () => {
    const db = memoryPrisma({ predictions: [NVDA] })
    const { event } = await planned(db)
    const { current } = await editBlock(db, { userId: U, eventId: event.id, changes: { stopPrice: 137.4 } })
    expect(current).toMatchObject({ version: 2, stopPrice: 137.4, sizedQty: 100 })
    expect(db.calendarEventVersion.rows.map((v) => v.version)).toEqual([1, 2])
    expect(db.predictionAdjustment.rows[0]).toMatchObject({ predictionId: 'p_nvda', author: 'user', diff: { stopPrice: { before: 136.9, after: 137.4 } } })
    await expect(editBlock(db, { userId: U, eventId: event.id, changes: { stopPrice: 139 } })).rejects.toMatchObject({ code: 'BAD_LEVELS' })
  })

  it('watching, pausing and skipping follow the rules and are logged', async () => {
    const db = memoryPrisma({ predictions: [NVDA] })
    const { event } = await planned(db)
    await setState(db, { userId: U, eventId: event.id, state: 'watching', now: BEFORE })
    await expect(editBlock(db, { userId: U, eventId: event.id, changes: { stopPrice: 137 } })).rejects.toMatchObject({ code: 'ACTIVE_BLOCK' })
    await setState(db, { userId: U, eventId: event.id, state: 'planned', now: BEFORE })
    await expect(setState(db, { userId: U, eventId: event.id, state: 'skipped', reason: 'bored' })).rejects.toMatchObject({ code: 'BAD_REASON' })
    const { event: skipped } = await setState(db, { userId: U, eventId: event.id, state: 'skipped', reason: 'chop' })
    expect(skipped).toMatchObject({ state: 'skipped', skipReason: 'chop' })
    expect(db.alertFire.rows.map((a) => `${a.kind}/${a.feed}`)).toEqual(['armed/user', 'paused/user', 'skipped/user'])
  })

  it('sizes with the amount the user chose for this trade, within $10–$50,000', async () => {
    const db = memoryPrisma({ predictions: [NVDA] })
    const base = await planFromIdea(memoryPrisma({ predictions: [NVDA] }), { userId: U, predictionId: 'p_nvda', now: BEFORE })
    const r = await planFromIdea(db, { userId: U, predictionId: 'p_nvda', overrides: { riskCents: 25_000 }, now: BEFORE })
    expect(r.current.sizingInputs.riskCents).toBe(25_000)
    expect(r.current.sizedQty).toBeGreaterThan(base.current.sizedQty * 2)
    await expect(planFromIdea(memoryPrisma({ predictions: [NVDA] }), { userId: U, predictionId: 'p_nvda', overrides: { riskCents: 5 }, now: BEFORE }))
      .rejects.toMatchObject({ code: 'BAD_RISK' })
  })

  it('starts watching even on a locked or busy day, but not after the window', async () => {
    const locked = memoryPrisma({ predictions: [NVDA], riskDays: [{ userId: U, session: '2026-12-21', lockedAt: new Date(), lockReason: 'daily_loss', tradesTaken: 1 }] })
    const a = await planned(locked)
    await expect(setState(locked, { userId: U, eventId: a.event.id, state: 'watching', now: BEFORE })).resolves.toBeTruthy()
    const full = memoryPrisma({ predictions: [NVDA], riskDays: [{ userId: U, session: '2026-12-21', tradesTaken: 3 }] })
    const b = await planned(full)
    await expect(setState(full, { userId: U, eventId: b.event.id, state: 'watching', now: BEFORE })).resolves.toBeTruthy()
    const late = memoryPrisma({ predictions: [NVDA] })
    const c = await planned(late)
    await expect(setState(late, { userId: U, eventId: c.event.id, state: 'watching', now: new Date('2026-12-21T15:31:00Z') })).rejects.toMatchObject({ code: 'WINDOW_CLOSED' })
  })

  it('refuses watching on a moving-level setup (today\u2019s average price) but still allows planning', async () => {
    const SPY = { ...NVDA, id: 'p_spy', symbol: 'SPY', setupId: 'vwap_reclaim', rules: { entry: 600, stop: 599, goal: 602 } }
    const db = memoryPrisma({ predictions: [SPY] })
    const { event } = await planFromIdea(db, { userId: U, predictionId: 'p_spy', now: BEFORE })
    expect(event.state).toBe('planned')
    await expect(setState(db, { userId: U, eventId: event.id, state: 'watching', now: BEFORE })).rejects.toMatchObject({ code: 'MOVING_LEVEL', statusCode: 409 })
  })

  it('skips an idea directly, and hides other users\u2019 blocks', async () => {
    const db = memoryPrisma({ predictions: [NVDA] })
    const { event } = await planFromIdea(db, { userId: U, predictionId: 'p_nvda', skip: 'news', now: BEFORE })
    expect(event).toMatchObject({ state: 'skipped', skipReason: 'news' })
    await expect(planFromIdea(memoryPrisma({ predictions: [NVDA] }), { userId: U, predictionId: 'p_nvda', now: new Date('2026-12-21T16:00:00Z') }))
      .rejects.toMatchObject({ code: 'WINDOW_CLOSED' })
    await expect(setState(db, { userId: 'someone-else', eventId: event.id, state: 'planned' })).rejects.toBeInstanceOf(EventError)
  })

  it('lists alerts as plain sentences', async () => {
    const db = memoryPrisma({ predictions: [NVDA] })
    const { event, current } = await planned(db)
    await db.alertFire.create({ data: { eventId: event.id, versionId: current.id, kind: 'trigger', price: 138.5, feed: 'iex', firedAt: new Date() } })
    const { alerts } = await listAlerts(db, { userId: U, since: new Date(Date.now() - 60_000).toISOString() })
    expect(alerts.map((a) => a.sentence)).toEqual(['NVDA hit $138.50 — your entry price'])
    expect((await listAlerts(db, { userId: 'other' })).alerts).toEqual([])
  })

  it('supports atomic level, window, and future-session overrides on planFromIdea and rejects bad sizing', async () => {
    const db = memoryPrisma({ predictions: [NVDA] })
    const { event, current } = await planFromIdea(db, {
      userId: U,
      predictionId: 'p_nvda',
      overrides: {
        entryPrice: 139,
        stopPrice: 138,
        goalPrice: 141,
        windowStartAt: '2026-12-22T15:00:00Z',
        windowEndAt: '2026-12-22T16:30:00Z',
        session: '2026-12-22',
        title: 'Custom NVDA',
        thesis: 'My tweak',
      },
      now: BEFORE,
    })
    expect(event).toMatchObject({ session: '2026-12-22', state: 'planned', title: 'Custom NVDA', thesis: 'My tweak' })
    expect(current).toMatchObject({ entryPrice: 139, stopPrice: 138, goalPrice: 141, sizedQty: 100 })
    expect(new Date(current.windowStartAt).toISOString()).toBe('2026-12-22T15:00:00.000Z')
    expect(new Date(current.windowEndAt).toISOString()).toBe('2026-12-22T16:30:00.000Z')

    const db2 = memoryPrisma({ predictions: [NVDA] })
    await expect(planFromIdea(db2, {
      userId: U,
      predictionId: 'p_nvda',
      overrides: { entryPrice: 139, stopPrice: 140 },
      now: BEFORE,
    })).rejects.toMatchObject({ code: 'BAD_LEVELS' })
  })

  it('editBlock updates both windowStartAt and windowEndAt inside the session', async () => {
    const db = memoryPrisma({ predictions: [NVDA] })
    const { event } = await planned(db)
    const { current } = await editBlock(db, {
      userId: U,
      eventId: event.id,
      changes: { windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T16:30:00Z' },
    })
    expect(new Date(current.windowStartAt).toISOString()).toBe('2026-12-21T15:00:00.000Z')
    expect(new Date(current.windowEndAt).toISOString()).toBe('2026-12-21T16:30:00.000Z')
    await expect(editBlock(db, {
      userId: U,
      eventId: event.id,
      changes: { windowStartAt: '2026-12-21T16:30:00Z', windowEndAt: '2026-12-21T16:00:00Z' },
    })).rejects.toMatchObject({ code: 'BAD_WINDOW' })
  })
})
