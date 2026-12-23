import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { encrypt } from '../../src/utils/encryption.js'
import {
  isLiveSyncConnection,
  isPaperConnection,
  loadPaperIsolation,
  paperIsolationFromConnections,
} from '../../src/v2/brokers/registry.js'
import { filterRiskFills, isPaperIsolatedFill, loadExposure, rebuildDay } from '../../src/v2/ledger.js'
import { loadDay } from '../../src/v2/dayView.js'
import { selectSchwabAccount } from '../../src/v2/brokers/schwabOAuth.js'
import { disconnectConnection } from '../../src/services/shell/connections.js'

const U = 'usr_iso'
const S = '2026-12-22'
const NOW = new Date('2026-12-22T15:30:00.000Z')
const ENV = {
  SCHWAB_OAUTH_CLIENT_ID: 'schwab-id',
  SCHWAB_OAUTH_CLIENT_SECRET: 'schwab-secret',
  SCHWAB_OAUTH_REDIRECT_URI: 'https://cadencedesk.app/api/connections/oauth/schwab/callback',
  ENCRYPTION_KEY_CURRENT: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
}

async function seedRiskProfile(db) {
  await db.userRiskProfile.create({
    data: {
      id: 'rp_iso',
      userId: U,
      dailyLossLimitCents: 25_000, // $250
      riskPerTradeCents: 10_000,   // $100
      maxTradesPerDay: 3,
      maxConsecutiveLosses: 2,
      cooldownMinutes: 10,
      closeOutMinutesBeforeClose: 15,
    },
  })
}

async function seedEvent(db, id, symbol, { entry = 100, stop = 95, qty = 20, state = 'done' } = {}) {
  const v = {
    id: `v_${id}`,
    eventId: id,
    version: 1,
    author: 'user',
    entryPrice: entry,
    stopPrice: stop,
    goalPrice: entry + 10,
    windowStartAt: new Date('2026-12-22T14:35:00.000Z'),
    windowEndAt: new Date('2026-12-22T16:00:00.000Z'),
    sizedQty: qty,
    sizingInputs: { riskCents: 10_000, riskStop: stop },
    createdAt: new Date('2026-12-22T14:00:00.000Z'),
  }
  await db.calendarEvent.create({
    data: { id, userId: U, session: S, symbol, kind: 'trade', state, currentVersionId: v.id, versions: [v] },
  })
}

describe('Paper vs. Live risk isolation', () => {
  let db

  beforeEach(async () => {
    db = createMemoryPrisma()
    await db.user.create({
      data: { id: U, email: 'iso@example.test', fullName: 'Iso User', role: 'user', status: 'active', passwordHash: 'x', emailVerifiedAt: NOW },
    })
    await seedRiskProfile(db)
  })

  it('registry identifies live vs paper connections accurately (excluding pending_account)', () => {
    const paper = { id: 'c_paper', provider: 'alpaca', authMode: 'api_key', environment: 'alpaca_paper', status: 'active', syncStatus: 'ok' }
    const schwabPending = { id: 'c_sw_p', provider: 'schwab', authMode: 'oauth2', environment: 'schwab_live', status: 'active', syncStatus: 'pending_account' }
    const schwabReady = { id: 'c_sw', provider: 'schwab', authMode: 'oauth2', environment: 'schwab_live', status: 'active', syncStatus: 'ok' }
    expect(isPaperConnection(paper)).toBe(true)
    expect(isLiveSyncConnection(paper)).toBe(false)
    expect(isLiveSyncConnection(schwabPending)).toBe(false)
    expect(isLiveSyncConnection(schwabReady)).toBe(true)

    expect(paperIsolationFromConnections([paper, schwabPending]).hasLiveBroker).toBe(false)
    const dual = paperIsolationFromConnections([paper, schwabReady])
    expect(dual.hasLiveBroker).toBe(true)
    expect(dual.paperConnectionIds.has('c_paper')).toBe(true)
    expect(dual.paperConnectionIds.has('c_sw')).toBe(false)
  })

  it('Paper-only users keep counting Alpaca Paper fills toward RiskDayState and daily loss lock', async () => {
    await db.brokerConnection.create({
      data: { id: 'c_paper', userId: U, provider: 'alpaca', authMode: 'api_key', environment: 'alpaca_paper', status: 'active', syncStatus: 'ok' },
    })
    await seedEvent(db, 'e_p1', 'SPY', { entry: 500, stop: 495, qty: 100 })
    await db.tradeFill.create({
      data: { id: 'f1', userId: U, eventId: 'e_p1', session: S, side: 'buy', price: 500, qty: 100, filledAt: new Date('2026-12-22T14:40:00Z'), source: 'broker', brokerConnectionId: 'c_paper' },
    })
    await db.tradeFill.create({
      data: { id: 'f2', userId: U, eventId: 'e_p1', session: S, side: 'sell', price: 495, qty: 100, filledAt: new Date('2026-12-22T14:50:00Z'), source: 'broker', brokerConnectionId: 'c_paper' },
    })

    const day = await rebuildDay(db, U, S)
    expect(day.realizedPnlCents).toBe(-50_000)
    expect(day.tradesTaken).toBe(1)
    expect(day.lockedAt).not.toBeNull()
    expect(day.lockReason).toBe('daily_loss')
  })

  it('dual-broker (Schwab Live + Alpaca Paper) isolates Paper losses, trades, and reservations from live RiskDayState', async () => {
    await db.brokerConnection.create({
      data: { id: 'c_paper', userId: U, provider: 'alpaca', authMode: 'api_key', environment: 'alpaca_paper', status: 'active', syncStatus: 'ok', accountSnapshot: { equity: 25000, buyingPower: 50000 } },
    })
    await db.brokerConnection.create({
      data: { id: 'c_schwab', userId: U, provider: 'schwab', authMode: 'oauth2', environment: 'schwab_live', status: 'active', syncStatus: 'ok', accountSnapshot: { equity: 70000, buyingPower: 140000, accountLabel: 'Margin · ••••3334' } },
    })

    // -$500 Alpaca Paper loss + open Alpaca Paper position + Paper reservation
    await seedEvent(db, 'e_paper_loss', 'SPY', { entry: 500, stop: 495, qty: 100, state: 'done' })
    await db.tradeFill.create({
      data: { id: 'fp1', userId: U, eventId: 'e_paper_loss', session: S, side: 'buy', price: 500, qty: 100, filledAt: new Date('2026-12-22T14:40:00Z'), source: 'broker', brokerConnectionId: 'c_paper' },
    })
    await db.tradeFill.create({
      data: { id: 'fp2', userId: U, eventId: 'e_paper_loss', session: S, side: 'sell', price: 495, qty: 100, filledAt: new Date('2026-12-22T14:50:00Z'), source: 'broker', brokerConnectionId: 'c_paper' },
    })
    await seedEvent(db, 'e_paper_open', 'QQQ', { entry: 400, stop: 395, qty: 20, state: 'in_trade' })
    await db.tradeFill.create({
      data: { id: 'fp3', userId: U, eventId: 'e_paper_open', session: S, side: 'buy', price: 400, qty: 20, filledAt: new Date('2026-12-22T15:00:00Z'), source: 'broker', brokerConnectionId: 'c_paper' },
    })
    await db.brokerOrder.create({
      data: { id: 'bo_paper', userId: U, session: S, mode: 'paper', leg: 'entry', reservedRiskCents: 10_000, reservationReleasedAt: null },
    })

    // Pure helpers
    const iso = await loadPaperIsolation(db, U)
    expect(isPaperIsolatedFill({ source: 'broker', brokerConnectionId: 'c_paper' }, iso)).toBe(true)
    expect(isPaperIsolatedFill({ source: 'broker', brokerConnectionId: 'c_schwab' }, iso)).toBe(false)
    expect(filterRiskFills([{ source: 'broker', brokerConnectionId: 'c_paper' }], iso)).toEqual([])

    // Live RiskDayState stays completely clean!
    const riskDay = await rebuildDay(db, U, S)
    expect(riskDay).toMatchObject({
      realizedPnlCents: 0,
      tradesTaken: 0,
      consecutiveLosses: 0,
      lockedAt: null,
      lockReason: null,
      cooldownUntil: null,
    })

    // Now add a real -$80 Schwab live trade (and confirm exposure ignores Paper)
    await seedEvent(db, 'e_live', 'NVDA', { entry: 140, stop: 136, qty: 20, state: 'done' })
    await db.tradeFill.create({
      data: { id: 'fs1', userId: U, eventId: 'e_live', session: S, side: 'buy', price: 140, qty: 20, filledAt: new Date('2026-12-22T15:05:00Z'), source: 'broker', brokerConnectionId: 'c_schwab' },
    })
    await db.tradeFill.create({
      data: { id: 'fs2', userId: U, eventId: 'e_live', session: S, side: 'sell', price: 136, qty: 20, filledAt: new Date('2026-12-22T15:10:00Z'), source: 'broker', brokerConnectionId: 'c_schwab' },
    })

    const exposure = await loadExposure(db, { userId: U, session: S })
    expect(exposure.day.realizedPnlCents).toBe(-8_000)
    expect(exposure.day.tradesTaken).toBe(1)
    expect(exposure.day.lockedAt).toBeNull()
    expect(exposure.budget.realizedLossCents).toBe(8_000)
    expect(exposure.budget.openTradeRiskCents).toBe(0) // QQQ paper open trade excluded
    expect(exposure.budget.reservedRiskCents).toBe(0) // bo_paper excluded
    expect(exposure.budget.exposureHeadroomCents).toBe(17_000) // $250 - $80

    const dayView = await loadDay(db, { userId: U, session: S, now: NOW, loadEarnings: async () => ({ items: [] }) })
    expect(dayView.broker.paperRiskIsolated).toBe(true)
    const spyEv = dayView.events.find((e) => e.id === 'e_paper_loss')
    const nvdaEv = dayView.events.find((e) => e.id === 'e_live')
    expect(spyEv.fills.every((f) => f.paperIsolated)).toBe(true)
    expect(nvdaEv.fills.every((f) => !f.paperIsolated)).toBe(true)
    expect(dayView.riskBudget.openTradeRiskCents).toBe(0)
  })

  it('recalibrates today RiskDayState when selecting live Schwab account and when disconnecting it', async () => {
    await db.brokerConnection.create({
      data: { id: 'c_paper', userId: U, provider: 'alpaca', authMode: 'api_key', environment: 'alpaca_paper', status: 'active', syncStatus: 'ok' },
    })
    await seedEvent(db, 'e_p_lock', 'SPY', { entry: 500, stop: 495, qty: 100 })
    await db.tradeFill.create({
      data: { id: 'fl1', userId: U, eventId: 'e_p_lock', session: S, side: 'buy', price: 500, qty: 100, filledAt: new Date('2026-12-22T14:40:00Z'), source: 'broker', brokerConnectionId: 'c_paper' },
    })
    await db.tradeFill.create({
      data: { id: 'fl2', userId: U, eventId: 'e_p_lock', session: S, side: 'sell', price: 495, qty: 100, filledAt: new Date('2026-12-22T14:50:00Z'), source: 'broker', brokerConnectionId: 'c_paper' },
    })

    // Schwab pending_account -> Paper loss still locks the day
    const schwabConn = await db.brokerConnection.create({
      data: {
        id: 'c_sw_pending',
        userId: U,
        provider: 'schwab',
        authMode: 'oauth2',
        environment: 'schwab_live',
        externalAccountId: 'HASH_MAIN',
        status: 'active',
        syncStatus: 'pending_account',
        encryptedApiKey: '',
        encryptedApiSecret: '',
        encryptedAccessToken: encrypt('TOK'),
        encryptedRefreshToken: encrypt('REF'),
        accessExpiresAt: new Date(NOW.getTime() + 20 * 60_000),
        refreshExpiresAt: new Date(NOW.getTime() + 5 * 24 * 3600_000),
        accountSnapshot: {
          availableAccounts: [{ hashValue: 'HASH_MAIN', masked: '••••3334', accountType: 'MARGIN', label: 'Margin · ••••3334' }],
        },
      },
    })
    expect((await rebuildDay(db, U, S)).lockReason).toBe('daily_loss')

    // Finishing account selection activates live Schwab and clears the Paper loss lock
    await selectSchwabAccount(db, {
      userId: U,
      connectionId: schwabConn.id,
      accountHash: 'HASH_MAIN',
      env: ENV,
      now: NOW,
      makeAdapter: () => ({
        getAccount: async () => ({ equity: 50000, buyingPower: 100000, cash: 25000, currency: 'USD', status: 'active' }),
      }),
    })
    const afterSelect = await db.riskDayState.findUnique({ where: { userId_session: { userId: U, session: S } } })
    expect(afterSelect.realizedPnlCents).toBe(0)
    expect(afterSelect.lockedAt).toBeNull()

    // Disconnecting Schwab restores Paper-only risk accounting
    await disconnectConnection(db, U, schwabConn.id, { now: NOW })
    const afterDisconnect = await db.riskDayState.findUnique({ where: { userId_session: { userId: U, session: S } } })
    expect(afterDisconnect.realizedPnlCents).toBe(-50_000)
    expect(afterDisconnect.lockReason).toBe('daily_loss')
  })
})
