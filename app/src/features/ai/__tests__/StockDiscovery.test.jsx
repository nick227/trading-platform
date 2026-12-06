import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StockDiscoveryPanel from '../StockDiscoveryPanel'
import AssetsIndex from '../../AssetsIndex'
import { get } from '../../../api/client'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

const etfs = {
  items: [
    { symbol: 'SPY', name: 'SPDR S&P 500 ETF', kind: 'etf', price: 689.81, changePct: 0.4 },
    { symbol: 'QQQ', name: 'Invesco QQQ Trust', kind: 'etf', price: 608.45, changePct: -0.2 }
  ],
  total: 2,
  page: 1,
  pageSize: 20
}

describe('Stocks directory', () => {
  it('lists the core index ETFs with price and daily change', () => {
    render(
      <MemoryRouter>
        <StockDiscoveryPanel rows={etfs.items} status="ready" total={2} />
      </MemoryRouter>
    )
    expect(screen.getByTestId('stock-row-SPY')).toHaveTextContent('SPDR S&P 500 ETF')
    expect(screen.getByTestId('stock-row-SPY')).toHaveTextContent('$689.81')
    expect(screen.getByTestId('stock-row-SPY')).toHaveTextContent('+0.40%')
    expect(screen.getByRole('link', { name: 'SPY' })).toHaveAttribute('href', '/assets/SPY')
    expect(screen.queryByRole('tab', { name: 'Healthcare' })).not.toBeInTheDocument()
  })

  it('loads the core directory without discovery or a search box', async () => {
    get.mockImplementation((path, params) => {
      if (params?.group === 'stock') return Promise.resolve({ items: [{ symbol: 'AAPL', name: 'Apple Inc.', price: 190.5, changePct: 0.4 }], total: 1, page: 1, pageSize: 20 })
      return Promise.resolve(etfs)
    })
    render(<MemoryRouter><AssetsIndex /></MemoryRouter>)

    expect(await screen.findByTestId('stock-row-SPY')).toBeInTheDocument()
    expect(screen.queryByPlaceholderText('Search company or symbol')).not.toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/stocks', expect.objectContaining({ group: 'etf' }), expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(get.mock.calls.some(call => String(call[0]).includes('discovery'))).toBe(false)

    expect(screen.getByRole('button', { name: 'Last' })).toBeInTheDocument()
    // No quotes in view: Bid, Ask and Volume are left out rather than shown as columns of dashes.
    expect(screen.queryByRole('button', { name: 'Bid' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Volume' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Change' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Last' }))
    await waitFor(() => expect(get).toHaveBeenCalledWith('/stocks', expect.objectContaining({ sort: 'price', dir: 'desc' }), expect.objectContaining({ signal: expect.any(AbortSignal) })))

    fireEvent.click(screen.getByRole('tab', { name: 'Stocks' }))
    expect(await screen.findByTestId('stock-row-AAPL')).toBeInTheDocument()
    expect(screen.queryByTestId('stock-row-SPY')).not.toBeInTheDocument()
  })

  it('shows the saved watchlist without another list to maintain', async () => {
    localStorage.setItem('watchlist_v1', JSON.stringify(['AAPL']))
    get.mockResolvedValue({ items: [{ symbol: 'AAPL', name: 'Apple Inc.', price: 190.5, changePct: null }], total: 1, page: 1, pageSize: 20 })
    render(<MemoryRouter><AssetsIndex /></MemoryRouter>)
    fireEvent.click(screen.getByRole('tab', { name: 'Watchlist' }))
    expect(await screen.findByTestId('stock-row-AAPL')).toHaveTextContent('Apple Inc.')
    expect(get).toHaveBeenCalledWith('/stocks', expect.objectContaining({ group: 'watchlist', symbols: 'AAPL' }), expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(screen.getByTestId('stock-row-AAPL')).toHaveTextContent('—')
  })
})
