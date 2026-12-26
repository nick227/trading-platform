import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { TradeScreen } from '../TradeScreen.jsx'
import { PortfolioDetail } from '../PortfolioDetail.jsx'

const day = { session: '2026-12-28', today: '2026-12-28', feed: { symbols: [] }, plan: { predictions: [] } }
const holding = (fills) => ({
  id: 'ev1', kind: 'trade', symbol: 'SPY', state: 'in_trade', title: 'SPY · Above $600.00',
  current: { id: 'v1', entryPrice: '600', stopPrice: '598', goalPrice: '604', sizedQty: 10 },
  fills,
})
const buy = { id: 'f1', side: 'buy', qty: '10', price: '600.10', filledAt: '2026-12-28T15:01:00Z', source: 'manual' }

describe('Trade screen: buys and sells', () => {
  it('lists each buy and sell and lets you undo the last one you typed in, after a confirm', async () => {
    const actions = { undoFill: vi.fn(async () => {}) }
    render(<TradeScreen item={{ kind: 'event', event: holding([buy]) }} day={day} actions={actions} />)
    expect(screen.getByRole('region', { name: 'Buys and sells' })).toHaveTextContent('Bought 10 at $600.10')
    expect(screen.getByRole('region', { name: 'Buys and sells' })).toHaveTextContent('entered by you')
    fireEvent.click(screen.getByRole('button', { name: 'Undo last entry' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove it' }))
    await waitFor(() => expect(actions.undoFill).toHaveBeenCalledWith('ev1'))
  })

  it('never offers undo for a fill that came from the broker', () => {
    render(<TradeScreen item={{ kind: 'event', event: holding([{ ...buy, source: 'broker' }]) }} day={day} actions={{ undoFill: vi.fn() }} />)
    expect(screen.getByText(/from your broker/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Undo last entry' })).toBeNull()
  })
})

describe('Portfolio detail', () => {
  it('a broker position shows plain facts and says paper vs real money', () => {
    render(<PortfolioDetail position={{ symbol: 'NVDA', qty: 5, avgEntryPrice: 140, currentPrice: 142, unrealizedPnlCents: 1000, protection: 'none', environment: 'paper' }} onClose={() => {}} />)
    expect(screen.getByRole('region', { name: 'Position' })).toHaveTextContent('Paper account (practice money)')
    expect(screen.getByText('None at your broker')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Position' })).toHaveTextContent(/\+\$10/)
  })

  it('a planned trade opens the same Trade screen as the Schedule, with no chart', () => {
    const detail = { session: '2026-12-28', event: { ...holding([buy]), state: 'done', fills: [buy, { ...buy, id: 'f2', side: 'sell', price: '603', filledAt: '2026-12-28T16:00:00Z' }] } }
    const { container } = render(<PortfolioDetail detail={detail} day={day} actions={{ checkIn: vi.fn() }} onClose={() => {}} />)
    expect(screen.getByText('Closed')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Did you follow the plan?' })).toBeInTheDocument()
    expect(container.querySelector('svg.chart, canvas')).toBeNull()
  })

  it('a trade that only exists at the broker says it was not on your schedule', () => {
    const detail = { session: '2026-12-28', classification: { environment: 'live' }, event: { id: 'ev9', symbol: 'AAPL', fills: [{ ...buy, source: 'broker' }] } }
    render(<PortfolioDetail detail={detail} onClose={() => {}} />)
    expect(screen.getByText(/Real-money account · Not on your schedule/)).toBeInTheDocument()
  })
})

describe('Morning Breakout scheduled before 8:35', () => {
  const pred = { id: 'p1', symbol: 'NVDA', setupId: 'orb', windowStartAt: '2026-12-28T14:35:00Z', windowEndAt: '2026-12-28T19:30:00Z', rules: { entry: null, stop: null, goal: null } }
  const event = { id: 'ev2', kind: 'trade', symbol: 'NVDA', state: 'planned', predictionId: 'p1', title: 'NVDA · Above first 5-min high', current: { id: 'v1', entryPrice: null, stopPrice: null, goalPrice: null, sizedQty: null, windowStartAt: pred.windowStartAt, windowEndAt: pred.windowEndAt }, fills: [] }
  it('stays conditional with no price until the range is measured', () => {
    render(<TradeScreen item={{ kind: 'event', event }} day={{ ...day, plan: { predictions: [pred] } }} actions={{}} />)
    expect(screen.getByText(/first 5-minute high/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy order' })).toBeNull()
  })
  it('shows the measured prices once 8:35 has passed', () => {
    const resolved = { ...pred, resolved: { entry: 141.2, stop: 140.1, goal: 143.4 } }
    render(<TradeScreen item={{ kind: 'event', event }} day={{ ...day, plan: { predictions: [resolved] } }} actions={{}} />)
    expect(screen.getByText(/trades above \$141\.20/)).toBeInTheDocument()
    expect(screen.getByText('Sell if it falls to $140.10.')).toBeInTheDocument()
  })
})
