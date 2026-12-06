import { describe, expect, it, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Asset from '../Asset'
import { get } from '../../api/client'
import { alphaFetch } from '../../api/services/alphaEngineService.js'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../api/client', () => ({ get: vi.fn(), getPage: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }))
vi.mock('../../api/services/alphaEngineService.js', () => ({ alphaFetch: vi.fn() }))

// Alpha Engine company file for LLY, in the shape of /api/research/stocks/{ticker}/dossier (alpha-engine-stock-dossier/v1).
const dossier = {
  identity: { ticker: 'LLY', name: 'Eli Lilly & Co.', sector: 'Healthcare', industry: 'Pharmaceuticals' },
  plain_summary: ['Eli Lilly (LLY) last filed quarterly SEC numbers on 2026-10-30. Revenue grew +37.6% year over year with an operating margin of 44.1%.', 'Within its sector, the company shows higher operating margin than 92% of tracked Healthcare peers.', 'Calibrated 1-month uncertainty spans 700 to 900 (80% expected interval around 812).'],
  fundamentals: { latest_quarterly: { form: '10-Q', period_end: '2026-09-30', filed: '2026-10-30', derived: { revenue_yoy_pct: 0.376, operating_margin: 0.441, net_margin: 0.31 } }, history: [] },
  industry_comparison: { company: { sector_percentiles: { operating_margin: 92 } }, sector_benchmark: { benchmarks: {} } },
  uncertainty_and_behavior: { price_range: { horizons: { 21: { lower80: 700, upper80: 900, lower50: 760, upper50: 860 } } } }
}

beforeEach(() => {
  vi.clearAllMocks()
  get.mockImplementation(url => (String(url).includes('/dossier') ? Promise.resolve(dossier) : new Promise(() => {})))
})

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
    expect(screen.getByLabelText('Price chart')).toBeInTheDocument()
    expect(screen.getByText('Loading chart data…')).toBeInTheDocument()
    expect(screen.getAllByRole('status', { name: 'Loading' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'Trade' })).toHaveAttribute('href', '/auth?next=%2Ftrade%2FLLY')
    expect(screen.queryByRole('region', { name: 'Buy or sell' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Schedule' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Your holding' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument()
    expect(calls('/dashboard')).toHaveLength(1)
    expect(calls('/accuracy')).toHaveLength(0)
    expect(calls('/history/')).toHaveLength(1)
    expect(get.mock.calls.map(c => c[0]).filter(u => !u.startsWith('/public/research/symbols/'))).toEqual(['/alpha-engine/public/stocks/LLY/dossier'])

    await act(async () => {
      pending.dashboard.resolve({
        quote: { price: 812.4, dailyChangePct: 1.2 },
        stats: { marketCap: 7.2e11, avgVolume: 3200000, high52: 900, low52: 600 },
        company: { name: 'Eli Lilly & Co.', sector: 'Healthcare', industry: 'Biopharmaceuticals' },
        regime: { regime: 'constructive' },
        recommendation: { action: 'WATCH', confidence: 0.7, thesis: ['Demand remains broad.'] }
      })
      pending.history.resolve({ points: Array.from({ length: 10 }, (_, i) => ({ t: `2026-11-${String(i + 10).padStart(2, '0')}`, o: 800, h: 820, l: 790, c: 790 + i, v: 1000 })) })
    })

    expect(screen.getByRole('heading', { name: 'Eli Lilly & Co.' })).toBeInTheDocument()
    expect(screen.getByText('LLY · Healthcare · Pharmaceuticals')).toBeInTheDocument()
    expect(screen.getByText('$812.40')).toBeInTheDocument()
    expect(screen.getByText('+1.20%')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Stocks/ })).toHaveAttribute('href', '/assets')
    // The company file: plain summary (without the range sentence, which the chart draws), figures, sector rank, a link to the full file.
    expect(screen.getByText(/higher operating margin than 92% of tracked Healthcare peers/)).toBeInTheDocument()
    expect(screen.queryByText(/Calibrated 1-month uncertainty/)).not.toBeInTheDocument()
    expect(screen.getByText('+37.6%')).toBeInTheDocument()
    expect(screen.getByText('44.1%')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Full file on Alpha Engine' })).toHaveAttribute('href', '/alpha-engine/stocks/LLY')
    expect(screen.getByText(/Alpha Engine’s 80% range for the next month/)).toBeInTheDocument()
    expect(screen.getByText('Market value $720b; about 3,200,000 shares traded a day.')).toBeInTheDocument()
    expect(screen.queryByText('—')).not.toBeInTheDocument()
    expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Strategies/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Automate/ })).not.toBeInTheDocument()
    expect(calls('/dashboard')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: '1 month' }))
    await waitFor(() => expect(calls('range=1M')).toHaveLength(1))
    expect(calls('/dashboard')).toHaveLength(1)
    expect(get.mock.calls.filter(c => String(c[0]).includes('/dossier'))).toHaveLength(1)
  })
})
