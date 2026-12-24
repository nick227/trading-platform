// Slice 1 read-only broker sync on the desk: badges, the missing-stop banner, the short caveat, reassign, the pill.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { TradeSection } from '../TradeSection.jsx'
import { BrokerBanner } from '../BrokerBanner.jsx'
import { syncBadge, brokerPill, reassignTargets, SHORT_CAVEAT } from '../brokerSync.js'
import { buildBlocks } from '../blocks.js'

const S = '2026-12-21'
const f = (side, price, qty, hhmm, over = {}) => ({ id: `f-${side}-${hhmm}`, side, price, qty, filledAt: `${S}T${hhmm}:00Z`, source: 'broker', matchStatus: 'auto', ...over })
const input = { symbol: 'NVDA', kind: 'trade', entry: 100, stop: 99, goal: 102, riskCents: 10000, live: { state: 'LIVE', price: 101 } }
const broker = { connected: true, environment: 'alpaca_paper', syncStatus: 'ok', lastSyncedAt: `${S}T14:59:50Z`, positions: [] }
const day = { session: S, today: S, now: `${S}T15:00:00Z`, risk: {}, broker, events: [] }
const v = { windowStartAt: `${S}T14:35:00Z`, windowEndAt: `${S}T15:35:00Z`, entryPrice: 100, stopPrice: 99, goalPrice: 102, sizedQty: 100 }

describe('sync badges', () => {
  it('names where a block’s fills came from', () => {
    expect(syncBadge({ fills: [f('buy', 100, 10, '14:40', { source: 'manual', matchStatus: null })] })).toBeNull()
    expect(syncBadge({ fills: [f('buy', 100, 10, '14:40')] }).text).toBe('Confirmed · Alpaca')
    expect(syncBadge({ origin: 'unplanned_broker', fills: [f('buy', 100, 10, '14:40', { matchStatus: 'unplanned' })] }).text).toBe('Unplanned')
    expect(syncBadge({ fills: [f('buy', 100, 10, '14:40', { matchStatus: 'ambiguous' })] }).text).toBe('Check this match')
    expect(syncBadge({ shortUntracked: true, fills: [f('sell', 100, 10, '14:40', { matchStatus: 'short_untracked' })] }).text).toBe('Short — not tracked')
  })

  it('DayGrid blocks carry the badge; an unplanned block has no plan to explain', () => {
    const events = [
      { id: 'e1', kind: 'trade', symbol: 'NVDA', state: 'in_trade', origin: 'planned', current: v, fills: [f('buy', 100, 100, '14:40')] },
      { id: 'e2', kind: 'trade', symbol: 'AMD', state: 'in_trade', origin: 'unplanned_broker', title: 'Unplanned AMD', current: { ...v, stopPrice: null, goalPrice: null }, fills: [f('buy', 250, 10, '14:50', { matchStatus: 'unplanned' })] },
    ]
    const { blocks } = buildBlocks({ ...day, events, calendar: {}, feed: { symbols: [] } })
    expect(blocks.find((b) => b.id === 'event:e1').sync.text).toBe('Confirmed · Alpaca')
    expect(blocks.find((b) => b.id === 'event:e2')).toMatchObject({ title: 'Unplanned AMD', subtitle: 'From your broker', sync: { key: 'unplanned' } })
  })
})

describe('trade card with a broker connected', () => {
  it('shows the badge, folds hand entry away, and hides undo for broker fills', () => {
    const event = { id: 'e1', kind: 'trade', state: 'in_trade', current: v, fills: [f('buy', 100, 100, '14:40')] }
    render(<TradeSection event={event} input={input} day={day} actions={{ fill: vi.fn(), undoFill: vi.fn() }} />)
    expect(screen.getByText('Confirmed · Alpaca')).toBeTruthy()
    expect(screen.getByText('Record a fill by hand (another broker)')).toBeTruthy()
    expect(screen.queryByText(/Undo buy fill/)).toBeNull()
  })

  it('a short reads "not tracked" and says the loss lock can’t see it', () => {
    const event = { id: 'e1', kind: 'trade', state: 'done', origin: 'unplanned_broker', shortUntracked: true, current: { ...v, stopPrice: null }, fills: [f('sell', 100, 10, '14:40', { matchStatus: 'short_untracked' })] }
    render(<TradeSection event={event} input={{ ...input, stop: null }} day={day} actions={{}} />)
    expect(screen.getByText(SHORT_CAVEAT)).toBeTruthy()
    expect(SHORT_CAVEAT).toMatch(/daily loss lock can’t see/)
  })

  it('"Check this match" moves the broker fill to another block', async () => {
    const reassignFill = vi.fn(async () => {})
    const other = { id: 'e2', kind: 'trade', symbol: 'NVDA', state: 'watching', title: 'NVDA breakout', current: { ...v, windowStartAt: `${S}T15:00:00Z` }, fills: [] }
    const event = { id: 'e1', kind: 'trade', symbol: 'NVDA', state: 'in_trade', current: v, fills: [f('buy', 100, 100, '14:40', { id: 'fill_9', matchStatus: 'ambiguous' })] }
    render(<TradeSection event={event} input={input} day={{ ...day, events: [event, other] }} actions={{ fill: vi.fn(), undoFill: vi.fn(), reassignFill }} />)
    expect(screen.getByText('Check this match')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Move broker fill to'), { target: { value: 'e2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Move fill' }))
    await waitFor(() => expect(reassignFill).toHaveBeenCalledWith('fill_9', 'e2'))
    expect(reassignTargets({ events: [event, other, { ...other, id: 'e3', symbol: 'AMD' }] }, event).map((x) => x.id)).toEqual(['e2'])
  })
})

describe('missing-stop banner', () => {
  it('shows after the grace period with "I use a mental stop", which calls the action', async () => {
    const mentalStop = vi.fn(async () => {})
    const position = { id: 'bpos_1', symbol: 'NVDA', qty: 100, protection: 'none', bannerDue: true, banner: 'No stop at your broker for 100 NVDA shares.' }
    render(<BrokerBanner position={position} actions={{ mentalStop }} />)
    expect(screen.getByRole('alert').textContent).toContain('No stop at your broker for 100 NVDA shares.')
    fireEvent.click(screen.getByRole('button', { name: 'I use a mental stop' }))
    await waitFor(() => expect(mentalStop).toHaveBeenCalledWith('bpos_1'))
  })
  it('renders nothing during the grace period, and no button once a mental stop is noted', () => {
    const { container, rerender } = render(<BrokerBanner position={{ id: 'p', banner: null }} actions={{ mentalStop: vi.fn() }} />)
    expect(container.textContent).toBe('')
    rerender(<BrokerBanner position={{ id: 'p', banner: 'Mental stop noted for NVDA.', mentalStopAt: `${S}T15:00:00Z` }} actions={{ mentalStop: vi.fn() }} />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('TopBar broker pill', () => {
  it('reads freshness, unprotected positions, and errors', () => {
    const now = `${S}T15:00:00Z`
    expect(brokerPill(null)).toBeNull()
    expect(brokerPill(broker, now).text).toBe('Alpaca · Paper practice · 10s ago')
    expect(brokerPill({ ...broker, positions: [{ bannerDue: true }] }, now)).toMatchObject({ text: 'Alpaca · Paper practice · 1 without stop', tone: 'warn' })
    expect(brokerPill({ ...broker, syncStatus: 'error', lastError: 'HTTP 401' }, now)).toMatchObject({ tone: 'down' })
  })
})
