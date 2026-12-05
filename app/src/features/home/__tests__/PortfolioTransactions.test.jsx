import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi } from 'vitest'
import { loadTransactions } from '../homeApi'
import PortfolioTransactions from '../PortfolioTransactions'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

vi.mock('../homeApi', () => ({ loadTransactions: vi.fn() }))

describe('portfolio transactions', () => {
  it('merges trade reasons into one row and retains blocked decisions without inventing fills', async () => {
    loadTransactions.mockResolvedValue({ items: [{ id: 'x1', botId: 'b1', symbol: 'SPY', side: 'buy', quantity: 2, filledQuantity: 2, filledPrice: 100, status: 'filled', createdAt: '2026-11-20T12:00:00Z' }], hasMore: false })
    render(<MemoryRouter><PortfolioTransactions bots={[{ id: 'b1', name: 'My bot' }]} decisions={[
      { id: 'signal', botId: 'b1', executionId: 'x1', category: 'signal', title: 'Buy signal', explanation: 'Research supports entry', at: '2026-11-20T12:00:00Z' },
      { id: 'fill', botId: 'b1', executionId: 'x1', category: 'fill', title: 'Bought SPY', at: '2026-11-20T12:01:00Z' },
      { id: 'blocked', botId: 'b1', category: 'risk', title: 'Risk limit', explanation: 'Exposure cap reached', at: '2026-11-21T12:00:00Z' },
      { id: 'routine', botId: 'b1', category: 'evaluation', title: 'Waiting', at: '2026-11-21T13:00:00Z' },
    ]} /></MemoryRouter>)
    const table = await screen.findByTestId('portfolio-transactions')
    expect(await within(table).findByText('Buy SPY')).toBeInTheDocument()
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(table).toHaveTextContent('Research supports entry')
    expect(table).toHaveTextContent('$200.00')
    expect(table).toHaveTextContent('Exposure cap reached')
    expect(table).toHaveTextContent('No trade')
    expect(table).not.toHaveTextContent('Waiting')
  })
})
