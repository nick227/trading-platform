/** The DeskLock lease on a real MySQL (CI's disposable database): racing writers never overlap. */
import { afterAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '../../src/loaders/prisma.js'
import { withLease } from '../../src/v2/serial.js'

const disposable = /(?:_test|_ci)$/.test(new URL(process.env.DATABASE_URL || 'mysql://x/none').pathname)

describe.skipIf(!disposable)('desk lock on a real database', () => {
  const key = `test:${randomUUID()}`
  afterAll(async () => { await prisma.deskLock.deleteMany({ where: { key } }).catch(() => {}) })

  it('eight racing writers on one key never run at the same time', async () => {
    let inside = 0
    let maxInside = 0
    await Promise.all(Array.from({ length: 8 }, () => withLease(prisma, key, async () => {
      inside++
      maxInside = Math.max(maxInside, inside)
      await new Promise((r) => setTimeout(r, 15))
      inside--
    })))
    expect(maxInside).toBe(1)
    expect(await prisma.deskLock.count({ where: { key } })).toBe(0)
  })
})
