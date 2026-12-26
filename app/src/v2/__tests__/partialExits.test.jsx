// #17: the trade card after a partial sale, the Half / All shortcuts, split buy fills, and Open Heat on shares still held.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { openHeat } from '../phase.js'
import { TradeScreen } from '../TradeScreen.jsx'

const day = { session: '2026-12-21', today: '2026-12-21', now: '2026-12-21T15:00:00Z', risk: {} }
const f = (side, price, qty, hhmm) => ({ side, price, qty, filledAt: `2026-12-21T${hhmm}:00Z` })

describe('Trade screen with scale-outs', () => {
  const event = { id: 'e1', kind: 'trade', symbol: 'NVDA', state: 'in_trade', title: 'NVDA · Above $100.00',
    current: { id: 'v1', entryPrice: '100', stopPrice: '99', goalPrice: '102', sizedQty: 88 },
    fills: [{ id: 'b', ...f('buy', 100, 88, '14:40'), source: 'manual' }, { id: 's', ...f('sell', 101, 44, '14:50'), source: 'manual' }] }

  it('shows what is still held after a partial sale, and Half / All fill the share count', async () => {
    const actions = { fill: vi.fn(async () => {}), undoFill: vi.fn() }
    render(<TradeScreen item={{ kind: 'event', event }} day={{ ...day, feed: { symbols: [{ symbol: 'NVDA', state: 'LIVE', lastPrice: 101 }] } }} actions={actions} />)
    expect(screen.getByText('44 shares at $100.00')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'I sold' }))
    fireEvent.click(screen.getByRole('button', { name: 'Half' }))
    expect(screen.getByLabelText('Sale shares')).toHaveValue('22')
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save sale' }))
    await waitFor(() => expect(actions.fill).toHaveBeenCalledWith('e1', { side: 'sell', price: 101, qty: 44 }))
  })
})

describe('Open Heat', () => {
  it('counts only the shares still held', () => {
    const e = (fills) => ({ state: 'in_trade', current: { stopPrice: 99 }, fills })
    expect(openHeat({ events: [e([f('buy', 100, 88, '14:40')])] }).cents).toBe(8800)
    expect(openHeat({ events: [e([f('buy', 100, 88, '14:40'), f('sell', 101, 44, '14:50')])] }).cents).toBe(4400)
  })
})
