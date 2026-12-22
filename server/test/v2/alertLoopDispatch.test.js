// The worker alert loop hands each AlertFire to the push dispatcher without waiting (spec checklist #1).
import { describe, it, expect, vi } from 'vitest'
import { createAlertLoop } from '../../../worker/src/v2/alertLoop.js'
import { createAlertDispatcher } from '../../src/v2/alertDispatcher.js'
import { planFromIdea, setState } from '../../src/v2/events.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const NVDA = { id: 'p_nvda', session: '2026-12-21', symbol: 'NVDA', setupId: 'orb', windowStartAt: new Date('2026-12-21T14:35:00Z'),
  windowEndAt: new Date('2026-12-21T15:30:00Z'), rules: { entry: 138.4, stop: 136.9, goal: 141.4 } }
const quiet = { info() {}, warn() {}, error() {} }

async function setup(onFire) {
  const db = memoryPrisma({ predictions: [NVDA] })
  const { event } = await planFromIdea(db, { userId: 'u1', predictionId: 'p_nvda', now: new Date('2026-12-21T14:00:00Z') })
  await setState(db, { userId: 'u1', eventId: event.id, state: 'watching', now: new Date('2026-12-21T14:00:00Z') })
  let clock = new Date('2026-12-21T14:36:00Z')
  const loop = createAlertLoop({ prisma: db, log: quiet, now: () => clock, setTimer: () => 0, clearTimer: () => {}, onFire: onFire(db) })
  await loop.start()
  const trade = async (iso, price) => { clock = new Date(iso); loop.onObservation({ symbol: 'NVDA', kind: 'trade', price, at: new Date(iso) }); await loop._drain() }
  return { db, trade }
}

describe('alert loop → dispatcher hook', () => {
  it('passes every new AlertFire row to onFire', async () => {
    const seen = []
    const { trade } = await setup(() => (row) => seen.push(row.kind))
    await trade('2026-12-21T14:36:00Z', 138.0)
    await trade('2026-12-21T14:40:00Z', 138.5)
    expect(seen).toEqual(['window_open', 'trigger'])
  })

  it('a throwing onFire never breaks the loop', async () => {
    const { db, trade } = await setup(() => () => { throw new Error('boom') })
    await trade('2026-12-21T14:36:00Z', 138.0)
    await trade('2026-12-21T14:40:00Z', 138.5)
    expect(db.alertFire.rows.map((r) => r.kind)).toContain('trigger')
  })

  it('with a real dispatcher whose webhook never answers, the loop still finishes promptly', async () => {
    const fetchImpl = vi.fn(() => new Promise(() => {})) // hangs forever (the real code would abort at 4 s)
    let dispatcher
    const { db, trade } = await setup((db) => {
      dispatcher = createAlertDispatcher({ prisma: db, env: {}, log: quiet, fetchImpl, sleep: async () => {}, setTimer: () => 0, clearTimer: () => {} })
      return dispatcher.enqueue
    })
    db.alertWebhook = { findMany: async () => [{ id: 'wh', provider: 'discord', eventKinds: ['trigger'], secretEncrypted: 'x' }] }
    await trade('2026-12-21T14:36:00Z', 138.0)
    const t0 = performance.now()
    await trade('2026-12-21T14:40:00Z', 138.5)
    expect(performance.now() - t0).toBeLessThan(500)
    expect(db.alertFire.rows.map((r) => r.kind)).toContain('trigger')
    expect(dispatcher.stats().enqueued).toBeGreaterThan(0)
  })
})
