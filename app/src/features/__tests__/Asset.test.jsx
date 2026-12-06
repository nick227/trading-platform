import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Asset from '../Asset'
import { get } from '../../api/client'
import { alphaFetch } from '../../api/services/alphaEngineService.js'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../api/client', () => ({ get: vi.fn(), getPage: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }))
vi.mock('../../api/services/alphaEngineService.js', () => ({ alphaFetch: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

function renderStock() {
  return render(
    <MemoryRouter initialEntries={['/assets/LLY']}>
      <Routes>
        <Route path="/assets/:ticker" element={<Asset />} />
      </Routes>
    </MemoryRouter>
  )
}

function calls(part) {
  return alphaFetch.mock.calls.filter(call => String(call[0]).includes(part))
}

describe('stock detail', () => {
  it('shows the page at once and fills each figure from a single load', async () => {
    const pending = {}
    const defer = (name) => {
      pending[name] = {}
      pending[name].promise = new Promise(resolve => { pending[name].resolve = resolve })
      return pending[name].promise
    }
    alphaFetch.mockImplementation(url => {
      const path = String(url)
      if (path.includes('/history/')) return defer('history')
      if (path.includes('/accuracy')) return defer('accuracy')
      return defer('dashboard')
    })

    renderStock()

    expect(screen.getByRole('heading', { name: 'LLY' })).toBeInTheDocument()
    expect(screen.getByText('Market cap')).toBeInTheDocument()
    expect(screen.getByLabelText('Price chart')).toBeInTheDocument()
    expect(screen.getByText('Loading chart data…')).toBeInTheDocument()
    expect(screen.getAllByRole('status', { name: 'Loading' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Trade' })).toHaveAttribute('href', '/auth?next=%2Ftrade%2FLLY')
    expect(screen.queryByRole('region', { name: 'Buy or sell' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Schedule' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Your holding' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument()
    expect(calls('/dashboard')).toHaveLength(1)
    expect(calls('/accuracy')).toHaveLength(1)
    expect(calls('/history/')).toHaveLength(1)
    expect(get.mock.calls.map(c => c[0]).filter(u => !u.startsWith('/public/research/symbols/'))).toEqual([])

    await act(async () => {
      pending.dashboard.resolve({
        quote: { price: 812.4, dailyChangePct: 1.2 },
        stats: { marketCap: 7.2e11, avgVolume: 3200000, high52: 900, low52: 600 },
        company: { name: 'Eli Lilly & Co.', sector: 'Healthcare', industry: 'Biopharmaceuticals' },
        regime: { regime: 'constructive' },
        recommendation: { action: 'WATCH', confidence: 0.7, thesis: ['Demand remains broad.'] }
      })
      pending.accuracy.resolve({ hitRate: 0.62 })
      pending.history.resolve({ points: [
        { t: '2026-11-20', o: 800, h: 820, l: 790, c: 810, v: 1000 },
        { t: '2026-11-21', o: 810, h: 830, l: 800, c: 812.4, v: 1100 }
      ] })
    })

    expect(screen.getByRole('heading', { name: 'Eli Lilly & Co.' })).toBeInTheDocument()
    expect(screen.getByText('LLY · Healthcare · Biopharmaceuticals')).toBeInTheDocument()
    expect(screen.getByText('$812.40')).toBeInTheDocument()
    expect(screen.getByText('+1.20%')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Stocks/ })).toHaveAttribute('href', '/assets')
    expect(screen.getByRole('link', { name: 'Portfolio' })).toHaveAttribute('href', '/portfolio#holdings')
    expect(screen.getByTestId('stock-analysis')).toHaveTextContent('WATCH')
    expect(screen.getByTestId('stock-analysis')).toHaveTextContent('70%')
    expect(screen.getByTestId('stock-analysis')).toHaveTextContent('constructive')
    expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Strategies/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Automate/ })).not.toBeInTheDocument()
    expect(calls('/dashboard')).toHaveLength(1)
    expect(get.mock.calls.map(c => c[0]).filter(u => !u.startsWith('/public/research/symbols/'))).toEqual([])

    fireEvent.change(screen.getByRole('combobox', { name: 'Chart range' }), { target: { value: '1M' } })
    await waitFor(() => expect(calls('range=1M')).toHaveLength(1))
    expect(calls('/dashboard')).toHaveLength(1)
    expect(calls('/accuracy')).toHaveLength(1)
    expect(get.mock.calls.map(c => c[0]).filter(u => !u.startsWith('/public/research/symbols/'))).toEqual([])
  })
})
