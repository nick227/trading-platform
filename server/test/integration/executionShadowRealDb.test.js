/**
 * The SHADOW budget reservation on a real MySQL (CI's disposable database). Two Prisma clients stand in for two
 * processes, and the in-process lock is bypassed, so only the UserExecutionState row lock plus READ COMMITTED can
 * stop both intents reserving the same budget. The in-memory double can't prove that.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { reserveShadowIntent } from '../../src/v2/execution/shadow.js'

const disposable = /(?:_test|_ci)$/.test(new URL(process.env.DATABASE_URL || 'mysql://x/none').pathname)
if (!disposable) console.warn('[execution shadow real-db] skipped: DATABASE_URL is not a disposable _test/_ci database')

describe.skipIf(!disposable)('SHADOW reservation on a real database', () => {
  const tag = randomUUID().slice(0, 8)
  const userId = `usr_exec_${tag}`
  const session = '2026-12-21'
  const a = new PrismaClient()
  const b = new PrismaClient()
  const events = []

  beforeAll(async () => {
    if (!new URL(process.env.DATABASE_URL).pathname.match(/(?:_test|_ci)$/)) throw new Error('Disposable test database required')
    await a.user.create({ data: { id: userId, email: `exec-${tag}@example.test`, fullName: 'Exec', role: 'user', status: 'active', passwordHash: 'x', emailVerifiedAt: new Date() } })
    await a.riskProfile.create({ data: { userId, riskPerTradeCents: 10_000, dailyLossLimitCents: 15_000 } })
    await a.brokerConnection.create({ data: { id: `bcn_${tag}`, userId, externalAccountId: 'PA-test', encryptedApiKey: '', encryptedApiSecret: '', environment: 'alpaca_paper', syncStatus: 'idle' } })
    await a.userExecutionState.create({ data: { userId, optedInAt: new Date() } })
    for (const goal of [143, 144]) {
      const e = await a.calendarEvent.create({ data: { userId, session, symbol: 'NVDA', kind: 'trade', state: 'watching', versions: { create: [{ version: 1, author: 'user', entryPrice: 140, stopPrice: 139, goalPrice: goal }] } }, include: { versions: true } })
      events.push(e)
    }
  })

  afterAll(async () => {
    const ids = events.map((e) => e.id)
    await a.brokerOrder.deleteMany({ where: { userId } })
    await a.calendarEventVersion.deleteMany({ where: { eventId: { in: ids } } })
    await a.calendarEvent.deleteMany({ where: { id: { in: ids } } })
    await a.riskDayState.deleteMany({ where: { userId } })
    for (const model of ['userExecutionState', 'brokerConnection', 'riskProfile', 'userPreference', 'userWatchlistItem']) {
      await a[model].deleteMany({ where: { userId } }).catch(() => {})
    }
    await a.user.deleteMany({ where: { id: userId } })
    await Promise.all([a.$disconnect(), b.$disconnect()])
  })

  it('two clients racing one budget: exactly one reservation is written', async () => {
    const quote = { symbol: 'NVDA', bid: 140, ask: 140.02, last: 140.01, feed: 'iex', observedAt: new Date().toISOString(), ageMs: 500 }
    const gate = { ok: true, qty: 93, riskCents: 9951, limitPrice: 140.07, stopPrice: 139, targetPrice: 143, quote }
    const ctxFor = (e) => ({ intent: 'one_click', event: { ...e, current: e.versions[0] }, connection: { id: `bcn_${tag}` }, profile: { riskPerTradeCents: 10_000, dailyLossLimitCents: 15_000 } })
    const results = await Promise.allSettled([
      reserveShadowIntent(a, { userId, ctx: ctxFor(events[0]), gate, processLock: false }),
      reserveShadowIntent(b, { userId, ctx: ctxFor(events[1]), gate: { ...gate, targetPrice: 144 }, processLock: false }),
    ])
    const won = results.filter((r) => r.status === 'fulfilled')
    const lost = results.filter((r) => r.status === 'rejected')
    expect(won).toHaveLength(1)
    expect(lost).toHaveLength(1)
    expect(lost[0].reason).toMatchObject({ code: 'BUDGET_RESERVATION_EXCEEDED' })
    expect(await a.brokerOrder.count({ where: { userId, leg: 'entry' } })).toBe(1)
    expect(await a.brokerOrder.count({ where: { userId } })).toBe(3)
  })
})
