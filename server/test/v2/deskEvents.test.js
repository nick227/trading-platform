import { describe, it, expect } from 'vitest'
import { loadFeed } from '../../src/v2/deskFeed.js'
import { allowedRows, allowedPreview } from '../../src/v2/deskTemplates.js'
import {
  allowedActions, QA, TEMPLATES, CHECKLIST, budgetCardMessage, stopGuardMessage, lossLockMessage, schwabReconnectMessage, endOfDayMessage,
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

describe('pinned budget card (replaces the one-off market-open message)', () => {
  it('reads the money and trades left and open positions in plain sentences, before and during the session only', () => {
    const base = { lossBudgetLeftCents: 21000, riskPerTradeCents: 10000, tradesTaken: 1, maxTradesPerDay: 3, openPositions: 1, locked: false }
    expect(budgetCardMessage({ ...base, phase: 'pre' })).toEqual({ title: 'Today’s limits', tone: 'normal',
      body: 'You can lose up to $210.00 more today before the desk locks trading. You have taken 1 of 3 trades today and you have 1 open position.' })
    expect(budgetCardMessage({ ...base, phase: 'open', openPositions: 0 }).body).toMatch(/and you have no open positions\.$/)
    expect(budgetCardMessage({ ...base, phase: 'closed' })).toBeNull()
    expect(budgetCardMessage({ ...base, phase: null })).toBeNull()
  })

  it('turns to near when less than one trade’s loss or one trade is left, and to locked when trading is locked', () => {
    const base = { phase: 'open', lossBudgetLeftCents: 21000, riskPerTradeCents: 10000, tradesTaken: 1, maxTradesPerDay: 3, openPositions: 0, locked: false }
    const thin = budgetCardMessage({ ...base, lossBudgetLeftCents: 6000 })
    expect(thin.tone).toBe('near')
    expect(thin.body).toMatch(/^You can lose up to \$60\.00 more today before the desk locks trading, which is less than one full trade’s planned loss\./)
    expect(budgetCardMessage({ ...base, tradesTaken: 2 }).tone).toBe('near')
    const full = budgetCardMessage({ ...base, tradesTaken: 3, openPositions: 2 })
    expect(full.body).toMatch(/You have taken 3 of 3 trades today, which is your limit, and you have 2 open positions\.$/)
    const locked = budgetCardMessage({ ...base, locked: true, lossBudgetLeftCents: 0, tradesTaken: 2 })
    expect(locked).toMatchObject({ tone: 'locked' })
    expect(locked.body).toBe('Trading is locked for the rest of today, so no new trade can start watching. You have taken 2 of 3 trades today and you have no open positions.')
  })

  it('the feed no longer writes a market-open row, and an old one stays hidden', async () => {
    const db = db0()
    db.deskMessage.rows.push({ id: 'old', userId: U, kind: 'event', templateKey: 'market_open', dedupeKey: `market_open:${S}`, session: S, body: '', actions: [], params: {}, dismissedAt: null, createdAt: at('13:00') })
    const feed = await loadFeed(db, { userId: U, session: S, now: at('15:00') })
    expect(one(feed, 'market_open')).toBeUndefined()
    expect(db.deskMessage.rows.filter((r) => r.templateKey === 'market_open')).toHaveLength(1)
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
    expect(card.body).toBe('The market is closed. Here is how today went.')
    expect(card.rows).toEqual([
      { label: 'Closed trades', value: 'Made $45.20' },
      { label: 'Trades taken', value: '2 of 3' },
      { label: 'Daily limit', value: 'Not reached' },
    ])
    expect(card.at).toEqual(at('21:00'))
    expect(card.actions.map((a) => a.label)).toEqual(['Open the day’s review', 'Review my week'])
    const past = one(await loadFeed(db, { userId: U, session: S, now: at('15:00', '2026-12-22') }), 'eod_summary')
    expect(past).toMatchObject({ id: card.id, title: 'Day summary' })
    expect(past.body).toBe('The market is closed. Here is how that day went.')
    const quiet = db0()
    expect(one(await loadFeed(quiet, { userId: U, session: S, now: at('21:15') }), 'eod_summary')).toBeUndefined()
  })

  it('reads a loss and a lock plainly', () => {
    expect(endOfDayMessage({ tradesTaken: 1, maxTradesPerDay: 3, realizedPnlCents: -10000, locked: true, lockReason: 'daily_loss', isToday: true }).rows)
      .toEqual([{ label: 'Closed trades', value: 'Lost $100.00' }, { label: 'Trades taken', value: '1 of 3' }, { label: 'Daily limit', value: 'Reached, trading locked' }])
    expect(endOfDayMessage({ tradesTaken: 2, realizedPnlCents: 0, locked: true, lockReason: 'consecutive_losses', isToday: true }).rows.map((r) => r.value))
      .toEqual(['Broke even', '2', 'Locked after losses in a row'])
    expect(endOfDayMessage({ tradesTaken: 3, maxTradesPerDay: 3, realizedPnlCents: 500, locked: true, lockReason: 'max_trades', isToday: true }).rows[2].value).toBe('Trade limit reached')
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
    expect(stopGuardMessage({ symbol: 'NVDA', ticket: 'SELL 30 NVDA @ $139.00 STOP DAY', position: { ...base, protection: 'partial' } }))
      .toMatchObject({ preview: 'SELL 30 NVDA @ $139.00 STOP DAY', previewLabel: 'Stop order to place at your broker', previewNote: null })
    expect(stopGuardMessage({ symbol: 'NVDA', ticket: 'SELL 30 NVDA STOP DAY', position: { ...base, protection: 'none' } }))
      .toMatchObject({ preview: 'SELL 30 NVDA STOP DAY', previewNote: 'Add your stop price to this order before you send it.' })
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

  it('rows are short strings and a preview is only a stop ticket', () => {
    expect(allowedRows([{ label: 'A', value: 'B' }, { label: 'x', value: 5 }, null, { label: 'y'.repeat(41), value: 'z' }])).toEqual([{ label: 'A', value: 'B' }])
    expect(allowedPreview('SELL 10 NVDA @ $1.00 STOP DAY')).toBe('SELL 10 NVDA @ $1.00 STOP DAY')
    expect(allowedPreview('<script>')).toBeNull()
  })

  it('every message is plain, complete sentences with at most three buttons', () => {
    const banned = /\b(RTH|bps|R-multiple|1R|cooldown|flat|ASAP|naked|tripped|stand down)\b|!/i
    const samples = [
      ...Object.values(TEMPLATES).flatMap((t) => [t.body, t.doneBody]).filter(Boolean),
      ...QA.map((q) => q.answer),
      ...CHECKLIST.flatMap((c) => [c.label, c.done]),
      budgetCardMessage({ phase: 'open', lossBudgetLeftCents: 25000, riskPerTradeCents: 10000, tradesTaken: 0, maxTradesPerDay: 3, openPositions: 0, locked: false }).body,
      budgetCardMessage({ phase: 'pre', lossBudgetLeftCents: 5000, riskPerTradeCents: 10000, tradesTaken: 3, maxTradesPerDay: 3, openPositions: 2, locked: false }).body,
      budgetCardMessage({ phase: 'open', lossBudgetLeftCents: 0, riskPerTradeCents: 10000, tradesTaken: 2, maxTradesPerDay: 3, openPositions: 1, locked: true }).body,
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
      stopGuardMessage({ symbol: 'NVDA', ticket: 'SELL 10 NVDA STOP DAY', position: { id: 'p', qty: 10, protection: 'none', mentalStopAt: null } }),
      lossLockMessage({ locked: true, lockReason: 'daily_loss', realizedPnlCents: -1, dailyLossLimitCents: 1, isToday: true }),
      schwabReconnectMessage({ current: true, expired: true }),
      endOfDayMessage({ tradesTaken: 1, realizedPnlCents: 1, locked: false, isToday: true }),
      TEMPLATES.welcome,
    ]
    for (const c of cards) expect(c.actions.length).toBeLessThanOrEqual(3)
  })
})
