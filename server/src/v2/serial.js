// Runs writes that share a key one after another, across every API instance.
//
// Why: the desk's writes read, decide, then write (how many shares are held, whether a suggestion is already
// scheduled). Two identical requests in flight at once (a double click, a retried request) would both read the
// same state and both write. Serializing per trade or per suggestion makes the second request see the first one's
// result, so it becomes a no-op or a clear refusal.
//
// Two layers:
//   1. In-process queue (fast path): same-process calls with one key never even contend on the database.
//   2. Database lease (DeskLock): a row whose primary key is the lock key. Inserting it takes the lease; a second
//      instance's insert fails on the key and waits. Leases expire (LEASE_MS) so a crashed process cannot hold a
//      trade forever; an expired row is taken over. Only the holder deletes its own row.
// The lease does not depend on Prisma keeping one connection (unlike MySQL GET_LOCK), so it works with the pool.
import { randomUUID } from 'node:crypto'
import { DeskError } from './deskError.js'

export const LEASE_MS = 15_000
export const WAIT_MS = 10_000

export class BusyError extends DeskError {}

const tails = new Map()

export function serially(key, fn) {
  const prev = tails.get(key) ?? Promise.resolve()
  const run = prev.then(fn, fn)
  const tail = run.then(() => {}, () => {})
  tails.set(key, tail)
  tail.then(() => { if (tails.get(key) === tail) tails.delete(key) })
  return run
}

// Contention, not failure: the key is held (P2002), or MySQL resolved a race on the same key as a deadlock (P2034).
const isContention = (err) => err?.code === 'P2002' || err?.code === 'P2034'
  || /Unique constraint|Duplicate entry|write conflict or a deadlock/i.test(String(err?.message ?? ''))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Holds the database lease for `key` while fn runs. Throws BusyError (409) when it can't get it within waitMs. */
export async function withLease(prisma, key, fn, { leaseMs = LEASE_MS, waitMs = WAIT_MS, now = () => Date.now() } = {}) {
  const holder = randomUUID()
  const deadline = now() + waitMs
  let pause = 20
  for (;;) {
    try {
      await prisma.deskLock.create({ data: { key, holder, expiresAt: new Date(now() + leaseMs) } })
      break
    } catch (err) {
      if (!isContention(err)) throw err
      // Take over a lease whose holder died: read it, and delete that exact row (key + holder, a single-row lock;
      // a range delete on expiresAt takes gap locks that deadlock with concurrent inserts). The next insert decides.
      const held = await prisma.deskLock.findUnique({ where: { key } }).catch(() => null)
      if (held && new Date(held.expiresAt).getTime() < now()) {
        await prisma.deskLock.deleteMany({ where: { key, holder: held.holder } }).catch(() => {})
      }
      if (now() >= deadline) {
        throw new BusyError('This item is still being saved by another request. Try again in a moment.', 'BUSY', 409)
      }
      await sleep(pause)
      pause = Math.min(pause * 2, 250)
    }
  }
  try {
    return await fn()
  } finally {
    await prisma.deskLock.deleteMany({ where: { key, holder } }).catch(() => {})
  }
}

/**
 * Wraps an async service function `(prisma, args) => …` so calls with the same key run one at a time, in this process
 * and across instances. Test doubles without a deskLock model get the in-process queue only.
 */
export const serializedBy = (keyOf, fn) => (prisma, args) => {
  const key = keyOf(args)
  return serially(key, () => (prisma?.deskLock ? withLease(prisma, key, () => fn(prisma, args)) : fn(prisma, args)))
}

export const pendingKeys = () => tails.size // tests
