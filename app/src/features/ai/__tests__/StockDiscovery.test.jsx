import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StockDiscoveryPanel from '../StockDiscoveryPanel'
import AssetsIndex from '../../AssetsIndex'
import { get } from '../../../api/client'
import { alphaFetch } from '../../../api/services/alphaEngineService.js'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))
vi.mock('../../../api/services/alphaEngineService.js', () => ({ alphaFetch: vi.fn() }))

beforeEach(() => {
  vi.clearAllMocks()
  alphaFetch.mockResolvedValue([])
})

const sampleDiscovery = {
  sectors: [
    { sector: 'Healthcare' },
    { sector: 'Technology' }
  ],
  discoveries: [
    {
      symbol: 'LLY',
      name: 'Eli Lilly & Co.',
      sector: 'Healthcare',
      indicators: { price: 812.4 }
    },
    {
      symbol: 'NVDA',
      name: 'NVIDIA Corp.',
      sector: 'Technology',
      indicators: { price: 144 }
    }
  ]
}

describe('Stocks directory', () => {
  it('lists company, price, and daily change, and filters by sector', () => {
    render(
      <MemoryRouter>
        <StockDiscoveryPanel
          rows={sampleDiscovery.discoveries}
          sectors={sampleDiscovery.sectors}
          sector="all"
          quotes={{ LLY: { price: 812.4, dailyChangePct: 1.2 }, NVDA: { price: 144, dailyChangePct: -0.5 } }}
          onSector={() => {}}
        />
      </MemoryRouter>
    )

    expect(screen.getByTestId('stock-row-LLY')).toHaveTextContent('Eli Lilly & Co.')
    expect(screen.getByTestId('stock-row-LLY')).toHaveTextContent('$812.40')
    expect(screen.getByTestId('stock-row-LLY')).toHaveTextContent('+1.20%')
    expect(screen.getByRole('link', { name: 'LLY' })).toHaveAttribute('href', '/assets/LLY')
    expect(screen.queryByRole('link', { name: /Strategies/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/strategy/i)).not.toBeInTheDocument()
  })

  it('loads discovery and searches companies by name', async () => {
    get.mockResolvedValue(sampleDiscovery)
    alphaFetch.mockImplementation(url => {
      if (String(url).includes('/api/tickers')) return Promise.resolve([{ ticker: 'AAPL', name: 'Apple Inc.' }])
      if (String(url).includes('/api/quotes')) return Promise.resolve([{ symbol: 'AAPL', price: 190.5, dailyChangePct: 0.4 }])
      return Promise.resolve([])
    })
    render(<MemoryRouter><AssetsIndex /></MemoryRouter>)

    expect(await screen.findByTestId('stock-row-LLY')).toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/public/ai-stock-trader/discovery?limit=30')
    fireEvent.click(screen.getByRole('tab', { name: 'Healthcare' }))
    expect(screen.getByTestId('stock-row-LLY')).toBeInTheDocument()
    expect(screen.queryByTestId('stock-row-NVDA')).not.toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText('Search company or symbol'), { target: { value: 'Apple' } })
    expect(await screen.findByTestId('stock-row-AAPL')).toHaveTextContent('Apple Inc.')
    expect(screen.getByTestId('stock-row-AAPL')).toHaveTextContent('$190.50')
  })

  it('finds a company by name when the ticker service returns only a symbol', async () => {
    get.mockResolvedValue({
      ...sampleDiscovery,
      discoveries: [
        ...sampleDiscovery.discoveries,
        { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology', indicators: { price: 190.5 } }
      ]
    })
    alphaFetch.mockImplementation(url => {
      if (String(url).includes('/api/tickers')) return Promise.resolve({ tickers: ['AAPL'] })
      if (String(url).includes('/api/quotes')) return Promise.resolve([{ symbol: 'AAPL', price: 190.5, dailyChangePct: 0.4 }])
      return Promise.resolve([])
    })
    render(<MemoryRouter><AssetsIndex /></MemoryRouter>)
    await screen.findByTestId('stock-row-LLY')
    fireEvent.change(screen.getByPlaceholderText('Search company or symbol'), { target: { value: 'apple' } })
    expect(await screen.findByTestId('stock-row-AAPL')).toHaveTextContent('Apple Inc.')
    expect(screen.getByTestId('stock-row-AAPL')).toHaveTextContent('$190.50')
  })
})
