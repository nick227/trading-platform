// Duplicate-submit protection across API instances: the DeskLock lease (src/v2/serial.js).
import { describe, it, expect } from 'vitest'
import { withLease, serializedBy, BusyError } from '../../src/v2/serial.js'

/** A DeskLock table that enforces its primary key like MySQL. */
function lockTable() {
  const rows = new Map()
  const match = (r, where) => (where.key == null || r.key === where.key) && (where.holder == null || r.holder === where.holder)
    && (!where.expiresAt?.lt || r.expiresAt < where.expiresAt.lt)
  return {
    rows,
    async create({ data }) {
      if (rows.has(data.key)) throw Object.assign(new Error('Unique constraint failed on the fields: (`key`)'), { code: 'P2002' })
      rows.set(data.key, { ...data })
      return data
    },
    async findUnique({ where }) { return rows.get(where.key) ?? null },
    async deleteMany({ where }) {
      let n = 0
      for (const [k, r] of rows) if (match(r, where)) { rows.delete(k); n++ }
      return { count: n }
    },
  }
}

const tick = () => new Promise((r) => setTimeout(r, 5))

describe('database lease', () => {
  it('two instances writing the same trade run one after another; the lease is gone afterwards', async () => {
    const db = { deskLock: lockTable() }
    const order = []
    const write = (name) => withLease(db, 'event:e1', async () => { order.push(`${name}:start`); await tick(); await tick(); order.push(`${name}:end`) })
    await Promise.all([write('a'), write('b')]) // withLease directly: no shared in-process queue, like two instances
    expect(order).toEqual(['a:start', 'a:end', 'b:start', 'b:end'])
    expect(db.deskLock.rows.size).toBe(0)
  })

  it('different keys do not wait for each other', async () => {
    const db = { deskLock: lockTable() }
    const order = []
    await Promise.all([
      withLease(db, 'event:e1', async () => { order.push('e1:start'); await tick(); order.push('e1:end') }),
      withLease(db, 'event:e2', async () => { order.push('e2:start'); await tick(); order.push('e2:end') }),
    ])
    expect(order.slice(0, 2).sort()).toEqual(['e1:start', 'e2:start'])
  })

  it('takes over a lease whose holder died, and gives up with a clear 409 when a live holder keeps it', async () => {
    const db = { deskLock: lockTable() }
    let clock = 1_000_000
    const now = () => clock
    db.deskLock.rows.set('event:e1', { key: 'event:e1', holder: 'dead', expiresAt: new Date(clock - 1) })
    expect(await withLease(db, 'event:e1', async () => 'ran', { now })).toBe('ran')
    db.deskLock.rows.set('event:e2', { key: 'event:e2', holder: 'alive', expiresAt: new Date(clock + 60_000) })
    const p = withLease(db, 'event:e2', async () => 'never', { now, waitMs: 50 })
    clock += 100
    const err = await p.catch((e) => e)
    expect(err).toBeInstanceOf(BusyError)
    expect(err).toMatchObject({ code: 'BUSY', statusCode: 409 })
    expect(db.deskLock.rows.get('event:e2').holder).toBe('alive') // never deletes another holder's live lease
  })

  it('treats a MySQL deadlock on the key as contention and retries', async () => {
    const db = { deskLock: lockTable() }
    const create = db.deskLock.create
    let first = true
    db.deskLock.create = async (args) => {
      if (first) { first = false; throw Object.assign(new Error('Transaction failed due to a write conflict or a deadlock'), { code: 'P2034' }) }
      return create(args)
    }
    expect(await withLease(db, 'event:e1', async () => 'ran')).toBe('ran')
  })

  it('releases the lease when the write throws, and passes the error through', async () => {
    const db = { deskLock: lockTable() }
    await expect(withLease(db, 'event:e1', async () => { throw new Error('boom') })).rejects.toThrow('boom')
    expect(db.deskLock.rows.size).toBe(0)
  })

  it('serializedBy uses the lease when the client has DeskLock, and the in-process queue alone for test doubles', async () => {
    const db = { deskLock: lockTable() }
    const seen = []
    const fn = serializedBy(({ id }) => `event:${id}`, async (prisma) => { seen.push(prisma.deskLock.rows.has('event:x')) })
    await fn(db, { id: 'x' })
    expect(seen).toEqual([true])
    const plain = serializedBy(({ id }) => `event:${id}`, async () => 'ok')
    expect(await plain({}, { id: 'x' })).toBe('ok')
  })
})
