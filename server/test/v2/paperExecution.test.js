import { describe, it, expect, vi } from 'vitest'
import {
  executionMode,
  BrokerNetworkError,
  BrokerRejectionError,
} from '../../src/v2/execution/ExecutionAdapter.js'
import {
  runPaperOneClick,
  cancelPaperOrder,
  reconcilePaperOrder,
} from '../../src/v2/execution/paper.js'
import { setExecutionOptIn } from '../../src/v2/execution/shadow.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const U = 'usr_p'
const S_DAY = '2026-12-21' // Monday: open 14:30Z, close 21:00Z, close-out 20:55Z
const at = (hhmm, sec = 0) => new Date(`${S_DAY}T${hhmm}:${String(sec).padStart(2, '0')}Z`)
const NOW = at('15:30')
const quiet = { info() {}, warn() {}, error() {} }
const PAPER_ENV = {
  V2_EXECUTION_ENABLED: 'true',
  V2_EXECUTION_MODE: 'paper',
  V2_PAPER_EXECUTION_ENABLED: 'true',
}

async function seedPaperDesk() {
  const db = memoryPrisma({
    profiles: [{
      userId: U,
      riskPerTradeCents: 10_000,
      dailyLossLimitCents: 25_000,
      maxTradesPerDay: 3,
      maxConsecutiveLosses: 2,
      maxConcurrentPositions: 3,
      closeOutMinutesBeforeClose: 5,
      cooldownMinutes: 10,
    }],
  })
  await db.user.create({ data: { id: U, emailVerifiedAt: at('01:00') } })
  await db.brokerConnection.create({
    data: {
      id: 'bcn_p',
      userId: U,
      provider: 'alpaca',
      environment: 'alpaca_paper',
      status: 'active',
      syncStatus: 'idle',
      encryptedApiKey: 'enc_k',
      encryptedApiSecret: 'enc_s',
      accountSnapshot: { buyingPower: 100_000 },
    },
  })
  await setExecutionOptIn(db, { userId: U, on: true, now: at('13:00') })
  await db.marketFeedState.create({
    data: {
      symbol: 'NVDA',
      feed: 'iex',
      lastPrice: 140.01,
      bid: 140.0,
      ask: 140.02,
      lastObservedAt: new Date(NOW.getTime() - 1_000),
      quoteObservedAt: new Date(NOW.getTime() - 800),
      streamConnected: true,
      disconnectedAt: null,
    },
  })
  const e = await db.calendarEvent.create({
    data: {
      id: 'ev_p1',
      userId: U,
      session: S_DAY,
      symbol: 'NVDA',
      kind: 'trade',
      state: 'watching',
      predictionId: null,
      versions: {
        create: [{
          version: 1,
          author: 'user',
          mode: 'watching',
          entryPrice: 140,
          stopPrice: 139,
          goalPrice: 143,
          windowStartAt: at('14:35'),
          windowEndAt: at('16:00'),
          sizedQty: 93,
          sizingInputs: { riskCents: 10_000 },
        }],
      },
    },
    include: { versions: true },
  })
  await db.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: e.versions[0].id } })
  return db
}

describe('Alpaca Paper two-key executionMode gate', () => {
  it('fails closed unless all three env flags are set; live is always disabled', () => {
    expect(executionMode({ V2_EXECUTION_ENABLED: 'true', V2_EXECUTION_MODE: 'paper' }))
      .toMatchObject({ mode: 'off', requested: 'paper', reason: 'PAPER_NOT_AVAILABLE' })
    expect(executionMode(PAPER_ENV))
      .toMatchObject({ mode: 'paper', requested: 'paper', reason: null })
    expect(executionMode({ ...PAPER_ENV, V2_EXECUTION_MODE: 'live' }))
      .toMatchObject({ mode: 'off', requested: 'live', reason: 'LIVE_DISABLED' })
  })
})

describe('Alpaca Paper execution runner', () => {
  it('submits once, persists ACCEPTED, and returns idempotent: true on retry', async () => {
    const db = await seedPaperDesk()
    const submitBracket = vi.fn(async () => ({ brokerOrderId: 'alp_1', status: 'accepted' }))
    const makeAdapter = () => ({ submitBracket })

    const first = await runPaperOneClick(db, {
      userId: U,
      eventId: 'ev_p1',
      planVersion: 1,
      now: NOW,
      env: PAPER_ENV,
      makeAdapter,
      log: quiet,
    })
    expect(first.ok).toBe(true)
    expect(first.idempotent).toBe(false)
    expect(first.order).toMatchObject({ status: 'ACCEPTED', brokerOrderId: 'alp_1', symbol: 'NVDA', mode: 'paper' })
    expect(submitBracket).toHaveBeenCalledTimes(1)

    const second = await runPaperOneClick(db, {
      userId: U,
      eventId: 'ev_p1',
      planVersion: 1,
      now: NOW,
      env: PAPER_ENV,
      makeAdapter,
      log: quiet,
    })
    expect(second.ok).toBe(true)
    expect(second.idempotent).toBe(true)
    expect(submitBracket).toHaveBeenCalledTimes(1)
  })

  it('releases reservation on BrokerRejectionError', async () => {
    const db = await seedPaperDesk()
    const makeAdapter = () => ({
      submitBracket: vi.fn(async () => { throw new BrokerRejectionError('HTTP 422') }),
    })
    const res = await runPaperOneClick(db, {
      userId: U,
      eventId: 'ev_p1',
      planVersion: 1,
      now: NOW,
      env: PAPER_ENV,
      makeAdapter,
      log: quiet,
    })
    expect(res.ok).toBe(false)
    expect(res.reason).toBe('BROKER_REJECTED')
    expect(res.order.status).toBe('REJECTED')
    const stored = await db.brokerOrder.findUnique({ where: { id: res.order.id } })
    expect(stored.reservationReleasedAt).not.toBeNull()
    expect(stored.releaseReason).toBe('rejected')
  })

  it('holds reservation on BrokerNetworkError (UNKNOWN) and resolves via reconcilePaperOrder & cancelPaperOrder', async () => {
    const db = await seedPaperDesk()
    const submitBracket = vi.fn(async () => { throw new BrokerNetworkError('timeout') })
    const reconcileByClientOrderId = vi.fn(async () => ({ brokerOrderId: 'alp_9', status: 'filled', filledQty: 93 }))
    const cancelOrder = vi.fn(async () => ({ cancelled: true }))
    const makeAdapter = () => ({ submitBracket, reconcileByClientOrderId, cancelOrder })

    const res = await runPaperOneClick(db, {
      userId: U,
      eventId: 'ev_p1',
      planVersion: 1,
      now: NOW,
      env: PAPER_ENV,
      makeAdapter,
      log: quiet,
    })
    expect(res.ok).toBe(false)
    expect(res.reason).toBe('BROKER_UNKNOWN')
    expect(res.order.status).toBe('UNKNOWN')
    const storedUnknown = await db.brokerOrder.findUnique({ where: { id: res.order.id } })
    expect(storedUnknown.reservationReleasedAt ?? null).toBeNull()

    const rec = await reconcilePaperOrder(db, {
      userId: U,
      clientOrderId: res.order.clientOrderId,
      now: NOW,
      env: PAPER_ENV,
      makeAdapter,
    })
    expect(rec.ok).toBe(true)
    expect(rec.order).toMatchObject({ status: 'FILLED', brokerOrderId: 'alp_9', filledQty: 93 })

    // Verify 404 reconcile releases reservation as CANCELLED.
    const rec404 = await reconcilePaperOrder(db, {
      userId: U,
      clientOrderId: res.order.clientOrderId,
      now: NOW,
      env: PAPER_ENV,
      makeAdapter: () => ({ reconcileByClientOrderId: vi.fn(async () => null) }),
    })
    expect(rec404.order.status).toBe('CANCELLED')
    const storedCancel = await db.brokerOrder.findUnique({ where: { id: res.order.id } })
    expect(storedCancel.reservationReleasedAt).not.toBeNull()

    // Cancel path
    const canc = await cancelPaperOrder(db, {
      userId: U,
      brokerOrderId: 'alp_9',
      now: NOW,
      env: PAPER_ENV,
      makeAdapter,
    })
    expect(canc.ok).toBe(true)
    expect(cancelOrder).toHaveBeenCalledWith({ brokerOrderId: 'alp_9' })
  })
})
