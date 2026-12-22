/**
 * Concurrency on a real MySQL/MariaDB (CI's disposable database): an invite code never over-redeems and a
 * recovery code passes once, however many requests race. The in-memory double serialises transactions, so
 * only a real database proves the compare-and-set and the row lock.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import prisma from '../../src/loaders/prisma.js'
import { signupWithInvite } from '../../src/services/auth/lifecycle.js'
import { verifySecondFactor } from '../../src/services/auth/account.js'
import { generateRecoveryCodes } from '../../src/services/auth/totp.js'
import { encrypt } from '../../src/utils/encryption.js'

const disposable = /(?:_test|_ci)$/.test(new URL(process.env.DATABASE_URL || 'mysql://x/none').pathname)
if (!disposable) console.warn('[shell auth real-db] skipped: DATABASE_URL is not a disposable _test/_ci database')

describe.skipIf(!disposable)('shell auth on a real database', () => {
  const tag = randomUUID().slice(0, 8)
  const emails = []
  const inviteIds = []

  beforeAll(() => {
    if (!new URL(process.env.DATABASE_URL).pathname.match(/(?:_test|_ci)$/)) throw new Error('Disposable test database required')
  })

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } })
    const ids = users.map((u) => u.id)
    for (const model of ['userWatchlistItem', 'userPreference', 'riskProfile', 'subscription', 'session', 'emailVerificationToken']) {
      await prisma[model].deleteMany({ where: { userId: { in: ids } } }).catch(() => {})
    }
    await prisma.user.deleteMany({ where: { id: { in: ids } } })
    await prisma.inviteCode.deleteMany({ where: { id: { in: inviteIds } } })
  })

  const body = (code, i) => {
    const email = `race-${tag}-${code.slice(-4)}-${i}@example.test`.toLowerCase()
    emails.push(email)
    return { inviteCode: code, fullName: 'Racer', email, password: 'long-enough-password', acceptedDisclosures: true }
  }

  async function race(maxUses, attempts) {
    const code = `CD-${tag.slice(0, 4).toUpperCase()}-${maxUses}${attempts}`
    const invite = await prisma.inviteCode.create({ data: { code, maxUses } })
    inviteIds.push(invite.id)
    const results = await Promise.allSettled(Array.from({ length: attempts }, (_, i) => signupWithInvite(prisma, body(code, i))))
    const ok = results.filter((r) => r.status === 'fulfilled').length
    const invalid = results.filter((r) => r.status === 'rejected' && r.reason?.code === 'INVITE_INVALID').length
    const after = await prisma.inviteCode.findUnique({ where: { id: invite.id } })
    return { ok, invalid, usesCount: after.usesCount, other: results.filter((r) => r.status === 'rejected' && r.reason?.code !== 'INVITE_INVALID').map((r) => r.reason) }
  }

  it('a 1-use code raced by 5 signups: exactly one account', async () => {
    const r = await race(1, 5)
    expect(r.other).toEqual([])
    expect(r).toMatchObject({ ok: 1, invalid: 4, usesCount: 1 })
  })

  it('a 3-use code raced by 8 signups: exactly three accounts', async () => {
    const r = await race(3, 8)
    expect(r.other).toEqual([])
    expect(r).toMatchObject({ ok: 3, invalid: 5, usesCount: 3 })
  })

  it('one recovery code raced 6 times: passes once', async () => {
    const { codes, hashes } = generateRecoveryCodes()
    const email = `twofa-${tag}@example.test`
    emails.push(email)
    const user = await prisma.user.create({
      data: { email, fullName: 'TwoFA', passwordHash: 'x', twoFactorEnabled: true, twoFactorSecretEnc: encrypt('JBSWY3DPEHPK3PXP'), twoFactorRecoveryHashes: hashes },
    })
    const results = await Promise.all(Array.from({ length: 6 }, () => verifySecondFactor(prisma, user.id, codes[0]).catch(() => null)))
    expect(results.filter((r) => r === 'recovery')).toHaveLength(1)
    const after = await prisma.user.findUnique({ where: { id: user.id } })
    expect(after.twoFactorRecoveryHashes).toHaveLength(9)
  })
})
