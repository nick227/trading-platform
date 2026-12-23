// #17: the trade card after a partial sale, the Half / All shortcuts, split buy fills, and Open Heat on shares still held.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { TradeSection } from '../TradeSection.jsx'
import { openHeat } from '../phase.js'

const input = { symbol: 'NVDA', kind: 'trade', entry: 100, stop: 99, goal: 102, riskCents: 10000, live: { state: 'LIVE', price: 101 } }
const day = { session: '2026-12-21', today: '2026-12-21', now: '2026-12-21T15:00:00Z', risk: {} }
const f = (side, price, qty, hhmm) => ({ side, price, qty, filledAt: `2026-12-21T${hhmm}:00Z` })

describe('trade card with scale-outs', () => {
  it('shows what is still held, what the partial sale made, and Half / All fill the share count', async () => {
    const fill = vi.fn(async () => {})
    const event = { id: 'e1', kind: 'trade', state: 'in_trade', current: { sizedQty: 88 }, fills: [f('buy', 100, 88, '14:40'), f('sell', 101, 44, '14:50')] }
    render(<TradeSection event={event} input={input} day={day} actions={{ fill, undoFill: vi.fn() }} />)
    expect(screen.getByText(/Holding 44 shares at \$100/)).toBeTruthy()
    expect(screen.getByText('Sold 44 of 88 at $101.00 · +$44 · 44 still open')).toBeTruthy()
    const shares = screen.getAllByLabelText('Shares')[0]
    expect(shares.value).toBe('44')
    expect(shares.disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Half' }))
    expect(shares.value).toBe('22')
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(shares.value).toBe('44')
    fireEvent.change(shares, { target: { value: '45' } })
    expect(screen.getByText('You hold 44 shares.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Log exit fill' }).disabled).toBe(true)
    fireEvent.change(shares, { target: { value: '22' } })
    fireEvent.click(screen.getByRole('button', { name: 'Log exit fill' }))
    await waitFor(() => expect(fill).toHaveBeenCalledWith('e1', { side: 'sell', price: 101, qty: 22 }))
  })

  it('offers another buy fill while the order is short of the planned shares and nothing is sold yet', () => {
    const event = { id: 'e1', kind: 'trade', state: 'in_trade', current: { sizedQty: 88 }, fills: [f('buy', 100, 50, '14:40')] }
    render(<TradeSection event={event} input={input} day={day} actions={{ fill: vi.fn(), undoFill: vi.fn() }} />)
    expect(screen.getByText(/Record another buy fill/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Record buy fill' })).toBeTruthy()
  })

  it('a closed scale-out reads as one trade', () => {
    const event = { id: 'e1', kind: 'trade', state: 'done', current: { sizedQty: 88 }, fills: [f('buy', 100, 88, '14:40'), f('sell', 101, 44, '14:50'), f('sell', 99, 44, '15:00')] }
    render(<TradeSection event={event} input={input} day={day} actions={{ fill: vi.fn(), undoFill: vi.fn() }} />)
    expect(screen.getByText(/Sold 88 at \$100\.00 average, in 2 parts · \$0/)).toBeTruthy()
  })
})

describe('Open Heat', () => {
  it('counts only the shares still held', () => {
    const e = (fills) => ({ state: 'in_trade', current: { stopPrice: 99 }, fills })
    expect(openHeat({ events: [e([f('buy', 100, 88, '14:40')])] }).cents).toBe(8800)
    expect(openHeat({ events: [e([f('buy', 100, 88, '14:40'), f('sell', 101, 44, '14:50')])] }).cents).toBe(4400)
  })
})
