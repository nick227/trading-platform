import { describe, it, expect } from 'vitest'
import { loadFeed } from '../../src/v2/deskFeed.js'
import {
  allowedActions, QA, TEMPLATES, CHECKLIST, marketOpenMessage, stopGuardMessage, lossLockMessage, schwabReconnectMessage, endOfDayMessage,
} from '../../src/v2/deskTemplates.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const U = 'u1'
const S = '2026-12-21' // Monday: open 14:30Z, close 21:00Z
const at = (hhmm, day = S) => new Date(`${day}T${hhmm}:00Z`)
const events = (feed) => feed.items.filter((i) => ['market_open', 'stop_guard', 'loss_lock', 'schwab_reconnect', 'eod_summary'].includes(i.templateKey))
const one = (feed, key) => feed.items.find((i) => i.templateKey === key)

function db0({ day = null, profile = null } = {}) {
  const t = new Date('2026-12-01T00:00:00Z')
  const db = memoryPrisma({ riskDays: day ? [{ userId: U, session: S, realizedPnlCents: 0, tradesTaken: 0, consecutiveLosses: 0, lockedAt: null, lockReason: null, cooldownUntil: null, ...day }] : [],
    profiles: profile ? [{ userId: U, createdAt: t, updatedAt: t, ...profile }] : [] })
  return db
}

describe('market open', () => {
  it('before the open, then open, with the money and trades left and what is scheduled; one card a day', async () => {
    const db = db0({ day: { realizedPnlCents: -4000, tradesTaken: 1 } })
    db.calendarEvent.rows.push({ id: 'e1', userId: U, session: S, kind: 'trade', state: 'planned' }, { id: 'e2', userId: U, session: S, kind: 'trade', state: 'done' })
    const pre = one(await loadFeed(db, { userId: U, session: S, now: at('13:00') }), 'market_open')
    expect(pre.title).toBe('Before the market opens')
    expect(pre.body).toBe('You can lose up to $210.00 more today before the desk locks trading, and you have 2 of 3 trades left. You have 1 trade on today’s schedule.')
    expect(pre.actions.map((a) => a.label)).toEqual(['Review risk limits'])
    const open = one(await loadFeed(db, { userId: U, session: S, now: at('15:00') }), 'market_open')
    expect(open.title).toBe('The market is open')
    expect(open.id).toBe(pre.id)
    expect(db.deskMessage.rows.filter((r) => r.templateKey === 'market_open')).toHaveLength(1)
    const closed = one(await loadFeed(db, { userId: U, session: S, now: at('21:30') }), 'market_open')
    expect(closed).toMatchObject({ resolved: true, resolvedText: 'The market is closed for today.' })
  })

  it('offers Ideas when nothing is scheduled; nothing on a weekend, a future day or a past day', async () => {
    const db = db0()
    const card = one(await loadFeed(db, { userId: U, session: S, now: at('15:00') }), 'market_open')
    expect(card.body).toContain('You have no trades on today’s schedule yet.')
    expect(card.actions.map((a) => a.label)).toEqual(['Open Ideas', 'Review risk limits'])
    expect(one(await loadFeed(db, { userId: U, session: '2026-12-19', now: at('15:00', '2026-12-19') }), 'market_open')).toBeUndefined() // Saturday
    expect(events(await loadFeed(db, { userId: U, session: '2026-12-22', now: at('15:00') }))).toEqual([])
    expect(one(await loadFeed(db, { userId: U, session: S, now: at('15:00', '2026-12-22') }), 'market_open')).toBeUndefined()
  })
})

describe('daily loss lock', () => {
  it('explains what tripped it, links to the day’s trades, sorts at the lock time, and shrinks if the lock is lifted', async () => {
    const db = db0({ day: { realizedPnlCents: -26240, tradesTaken: 2, consecutiveLosses: 2, lockedAt: at('16:10'), lockReason: 'daily_loss' } })
    const card = one(await loadFeed(db, { userId: U, session: S, now: at('16:20') }), 'loss_lock')
    expect(card.title).toBe('Trading is locked')
    expect(card.body).toBe('You reached your daily loss limit of $250.00: your closed trades lost $262.40 today. No new trade can start watching for the rest of today, but you can still plan and review.')
    expect(card.at).toEqual(at('16:10'))
    expect(card.actions.map((a) => [a.label, a.handler ?? a.to])).toEqual([['See the day’s trades', 'open_evening_review'], ['Review risk limits', '/settings/risk']])
    db.riskDayState.rows[0].lockedAt = null
    expect(one(await loadFeed(db, { userId: U, session: S, now: at('16:30') }), 'loss_lock')).toMatchObject({ resolved: true })
  })

  it('names losing trades in a row and a manual stop plainly', () => {
    expect(lossLockMessage({ locked: true, lockReason: 'consecutive_losses', consecutiveLosses: 2, realizedPnlCents: -9000, dailyLossLimitCents: 25000, isToday: true }).body)
      .toMatch(/^You had 2 losing trades in a row today, which is the most your risk limits allow in one day\./)
    expect(lossLockMessage({ locked: true, lockReason: 'manual', isToday: false, realizedPnlCents: 0, dailyLossLimitCents: 25000 }).body)
      .toBe('You chose to stop trading for the rest of that day. No new trade could start watching after that.')
  })
})

describe('Schwab sign-in', () => {
  const conn = (expires, extra = {}) => ({ id: 'sch1', userId: U, provider: 'schwab', authMode: 'oauth2', status: 'active', refreshExpiresAt: expires, lastError: null, ...extra })

  it('warns in the last 24 hours, once per sign-in, and shrinks after reconnecting', async () => {
    const db = db0()
    db.brokerConnection.rows.push(conn(at('20:00', '2026-12-22')))
    expect(one(await loadFeed(db, { userId: U, session: S, now: at('15:00') }), 'schwab_reconnect')).toBeUndefined() // 29 hours left
    const card = one(await loadFeed(db, { userId: U, session: S, now: at('21:00') }), 'schwab_reconnect')
    expect(card.body).toBe('Your connection to Charles Schwab ends within the next 24 hours. Sign in again so your Schwab trades keep syncing.')
    expect(card.actions).toEqual([expect.objectContaining({ label: 'Reconnect Schwab', type: 'route', to: '/settings/connections' })])
    db.brokerConnection.rows[0].refreshExpiresAt = at('21:00', '2026-12-28')
    const feed = await loadFeed(db, { userId: U, session: S, now: at('21:05') })
    expect(feed.items.filter((i) => i.templateKey === 'schwab_reconnect')).toEqual([expect.objectContaining({ resolved: true, resolvedText: 'Your Schwab connection was renewed.' })])
  })

  it('says plainly when the sign-in has ended', async () => {
    const db = db0()
    db.brokerConnection.rows.push(conn(null, { lastError: 'schwab_refresh_expired' }))
    expect(one(await loadFeed(db, { userId: U, session: S, now: at('15:00') }), 'schwab_reconnect').body).toMatch(/^Your connection to Charles Schwab has ended/)
  })
})

describe('end of day', () => {
  it('summarises trades, closed-trade result and the lock after the close; nothing on a day without trades', async () => {
    const db = db0({ day: { realizedPnlCents: 4520, tradesTaken: 2 } })
    expect(one(await loadFeed(db, { userId: U, session: S, now: at('20:00') }), 'eod_summary')).toBeUndefined()
    const card = one(await loadFeed(db, { userId: U, session: S, now: at('21:15') }), 'eod_summary')
    expect(card.title).toBe('Today’s summary')
    expect(card.body).toBe('The market is closed. You took 2 trades today, and your closed trades made $45.20. Trading was not locked.')
    expect(card.at).toEqual(at('21:00'))
    expect(card.actions.map((a) => a.label)).toEqual(['Open the day’s review', 'Review my week'])
    const past = one(await loadFeed(db, { userId: U, session: S, now: at('15:00', '2026-12-22') }), 'eod_summary')
    expect(past).toMatchObject({ id: card.id, title: 'Day summary' })
    expect(past.body).toContain('You took 2 trades that day')
    const quiet = db0()
    expect(one(await loadFeed(quiet, { userId: U, session: S, now: at('21:15') }), 'eod_summary')).toBeUndefined()
  })

  it('reads a loss and a lock plainly', () => {
    expect(endOfDayMessage({ tradesTaken: 1, realizedPnlCents: -10000, locked: true, isToday: true }).body)
      .toBe('The market is closed. You took 1 trade today, and your closed trades lost $100.00. Trading was locked by your risk limits.')
  })
})

describe('missing stop', () => {
  it('partial and looser stops are described in full sentences; a closed position shrinks the card', () => {
    const base = { id: 'p1', qty: 50, short: false, coveredQty: 20, stopPrice: null, planStop: 139, mentalStopAt: null }
    expect(stopGuardMessage({ symbol: 'NVDA', ticket: 'SELL 30 NVDA @ $139.00 STOP DAY', position: { ...base, protection: 'partial' } }).body)
      .toMatch(/^The stop-loss order at your broker covers only 20 shares of your 50 shares of NVDA\./)
    expect(stopGuardMessage({ symbol: 'NVDA', ticket: null, position: { ...base, protection: 'wider', stopPrice: 137.5 } }).body)
      .toMatch(/is at \$137\.50, further away than your plan’s stop of \$139\.00\./)
    expect(stopGuardMessage({ symbol: 'NVDA', position: null })).toEqual({ resolved: true, resolvedText: 'Your NVDA position is closed.' })
  })
})

describe('buttons and copy rules', () => {
  it('a stop-order button carries only a stop ticket, an acknowledge button only a position id', () => {
    const kept = allowedActions([
      { label: 'ok', type: 'client', handler: 'copy_stop_order', text: 'SELL 50 NVDA @ $139.00 STOP DAY' },
      { label: 'ok', type: 'client', handler: 'copy_stop_order', text: 'BUY TO COVER 25 TSLA STOP DAY' },
      { label: 'bad', type: 'client', handler: 'copy_stop_order', text: 'BUY 50 NVDA MARKET' },
      { label: 'bad', type: 'client', handler: 'copy_stop_order' },
      { label: 'ok', type: 'client', handler: 'acknowledge_mental_stop', positionId: 'bpos_1' },
      { label: 'bad', type: 'client', handler: 'acknowledge_mental_stop' },
    ])
    expect(kept.map((a) => a.label)).toEqual(['ok', 'ok', 'ok'])
    expect(allowedActions([1, 2, 3, 4].map((n) => ({ label: `b${n}`, type: 'route', to: '/live' })))).toHaveLength(3)
  })

  it('every message is plain, complete sentences with at most three buttons', () => {
    const banned = /\b(RTH|bps|R-multiple|1R|cooldown|flat|ASAP|naked|tripped|stand down)\b|!/i
    const samples = [
      ...Object.values(TEMPLATES).flatMap((t) => [t.body, t.doneBody]).filter(Boolean),
      ...QA.map((q) => q.answer),
      ...CHECKLIST.flatMap((c) => [c.label, c.done]),
      marketOpenMessage({ phase: 'open', lossBudgetLeftCents: 25000, tradesLeft: 3, maxTradesPerDay: 3, windows: 0, locked: false }).body,
      marketOpenMessage({ phase: 'pre', lossBudgetLeftCents: 0, tradesLeft: 0, maxTradesPerDay: 3, windows: 2, locked: true }).body,
      stopGuardMessage({ symbol: 'NVDA', ticket: null, position: { id: 'p', qty: 10, protection: 'none', coveredQty: 0, mentalStopAt: null } }).body,
      lossLockMessage({ locked: true, lockReason: 'daily_loss', realizedPnlCents: -25000, dailyLossLimitCents: 25000, isToday: true }).body,
      schwabReconnectMessage({ current: true, expired: false }).body,
      endOfDayMessage({ tradesTaken: 0, realizedPnlCents: 0, locked: false, isToday: true }).body,
    ]
    for (const text of samples) {
      expect(text, text).not.toMatch(banned)
      if (text.length > 40) expect(text, text).toMatch(/[.]$/)
    }
    const cards = [
      marketOpenMessage({ phase: 'open', lossBudgetLeftCents: 1, tradesLeft: 1, maxTradesPerDay: 3, windows: 0, locked: false }),
      stopGuardMessage({ symbol: 'NVDA', ticket: 'SELL 10 NVDA STOP DAY', position: { id: 'p', qty: 10, protection: 'none', mentalStopAt: null } }),
      lossLockMessage({ locked: true, lockReason: 'daily_loss', realizedPnlCents: -1, dailyLossLimitCents: 1, isToday: true }),
      schwabReconnectMessage({ current: true, expired: true }),
      endOfDayMessage({ tradesTaken: 1, realizedPnlCents: 1, locked: false, isToday: true }),
      TEMPLATES.welcome,
    ]
    for (const c of cards) expect(c.actions.length).toBeLessThanOrEqual(3)
  })
})
