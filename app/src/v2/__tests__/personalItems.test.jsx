// Reminders and price alerts in the cockpit: plain words, their own card, a page in the right rail with Remove.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { itemText } from '../itemCopy.js'
import { ItemScreen, AddItemModal } from '../PersonalItems.jsx'
import { buildBlocks } from '../blocks.js'

const day = { session: '2026-12-21', today: '2026-12-21', now: '2026-12-21T14:00:00Z', calendar: null, feed: { symbols: [{ symbol: 'NVDA', lastPrice: 143.2 }] } }
const alert = (over = {}) => ({ id: 'a1', kind: 'alert', symbol: 'NVDA', state: 'watching', alerts: [],
  current: { side: 'above', entryPrice: '145', windowStartAt: '2026-12-21T15:30:00Z', windowEndAt: '2026-12-21T21:00:00Z' }, ...over })
const reminder = (over = {}) => ({ id: 'r1', kind: 'reminder', symbol: null, state: 'watching', title: 'Check the jobs number', alerts: [],
  current: { windowStartAt: '2026-12-21T14:25:00Z', windowEndAt: '2026-12-21T14:40:00Z' }, ...over })

afterEach(() => { vi.restoreAllMocks() })

describe('item words', () => {
  it('a price alert says what it waits for, then what happened', () => {
    expect(itemText(alert())).toMatchObject({ type: 'Price alert', title: 'NVDA · Above $145.00', status: 'Waiting' })
    expect(itemText(alert()).detail).toMatch(/once when a live NVDA trade is at or above \$145\.00, until the close/)
    const fired = alert({ state: 'done', alerts: [{ kind: 'price_alert', price: 145.02, firedAt: '2026-12-21T15:42:00Z' }] })
    expect(itemText(fired)).toMatchObject({ status: 'Went off' })
    expect(itemText(fired).detail).toMatch(/NVDA traded at \$145\.02 at 9:42 AM/)
    expect(itemText(alert({ state: 'done', alerts: [{ kind: 'alert_expired' }] }))).toMatchObject({ status: 'Didn’t happen' })
  })
  it('a reminder says when', () => {
    expect(itemText(reminder())).toMatchObject({ type: 'Reminder', title: 'Check the jobs number', status: 'Set' })
    expect(itemText(reminder()).detail).toMatch(/^We remind you once at 8:25 AM/)
  })
})

describe('on the grid', () => {
  it('items get their own cards; a removed one disappears', () => {
    const { blocks } = buildBlocks({ ...day, events: [alert(), reminder(), alert({ id: 'a2', state: 'cancelled' })] })
    expect(blocks.map((b) => [b.kind, b.title])).toEqual(expect.arrayContaining([['price-alert', 'NVDA · Alert above $145.00'], ['reminder', 'Reminder · Check the jobs number']]))
    expect(blocks.find((b) => b.id === 'event:a2')).toBeUndefined()
  })
})

describe('in the right rail', () => {
  it('Remove deletes a waiting item; a finished one has no Remove', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'content-type': 'application/json' } }))
    const onChanged = vi.fn(); const onClose = vi.fn()
    const { rerender } = render(<ItemScreen event={alert()} day={day} onChanged={onChanged} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/v2\/items\/a1$/)
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE')
    rerender(<ItemScreen event={reminder({ state: 'done' })} day={day} />)
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
  })
})

describe('adding', () => {
  it('a price alert starts at the live price and posts symbol, price and direction', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'content-type': 'application/json' } }))
    const onClose = vi.fn()
    render(<AddItemModal mode="alert" day={day} symbols={['NVDA', 'SPY']} onClose={onClose} />)
    expect(screen.getByLabelText('Price')).toHaveValue(143.2)
    fireEvent.click(screen.getByRole('button', { name: 'At or below' }))
    fireEvent.change(screen.getByLabelText('Price'), { target: { value: '140' } })
    fireEvent.click(screen.getByRole('button', { name: 'Set alert' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/v2\/price-alerts$/)
    expect(JSON.parse(init.body)).toMatchObject({ symbol: 'NVDA', price: 140, direction: 'below', session: '2026-12-21' })
  })
})

describe('starting price', () => {
  it('with no live price (weekend), the alert starts at the previous close from the day plan', () => {
    const weekend = { ...day, feed: { symbols: [{ symbol: 'SPY', lastPrice: null }] }, plan: { predictions: [{ symbol: 'SPY', staticLevels: { prevClose: 740.11 } }] } }
    render(<AddItemModal mode="alert" day={weekend} symbols={['SPY']} onClose={() => {}} />)
    expect(screen.getByLabelText('Price')).toHaveValue(740.11)
  })
})

describe('editing', () => {
  it('Edit opens the form filled in, and Save sends the change to the same item', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'content-type': 'application/json' } }))
    const onChanged = vi.fn()
    render(<ItemScreen event={alert()} day={day} symbols={['NVDA', 'SPY']} onChanged={onChanged} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText('Price')).toHaveValue(145)
    fireEvent.change(within(dialog).getByLabelText('Price'), { target: { value: '146.5' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/v2\/items\/a1$/)
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body)).toMatchObject({ symbol: 'NVDA', price: 146.5, direction: 'above' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
