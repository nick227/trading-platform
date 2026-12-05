import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import TransactionPage from '../TransactionPage'
import { get } from '../../../api/client'
import { alphaFetch } from '../../../api/services/alphaEngineService.js'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn(), getPage: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }))
vi.mock('../../../api/services/alphaEngineService.js', () => ({ alphaFetch: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

describe('transaction page', () => {
  it('shows the asset and bankroll, and the spend follows the quantity', async () => {
    alphaFetch.mockResolvedValue({
      quote: { price: 812.4, dailyChangePct: 1.2 },
      company: { name: 'Eli Lilly & Co.' }
    })
    get.mockResolvedValue({ cash: 10000 })

    render(
      <MemoryRouter initialEntries={['/trade/LLY']}>
        <Routes>
          <Route path="/trade/:ticker" element={<TransactionPage />} />
        </Routes>
      </MemoryRouter>
    )

    expect(screen.getByRole('heading', { name: 'LLY' })).toBeInTheDocument()
    expect(screen.getByText(/Submitted now for the next eligible session opening/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Date')).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Eli Lilly & Co.' })).toBeInTheDocument()
    expect(screen.getByText('$10,000.00')).toBeInTheDocument()
    expect(alphaFetch).toHaveBeenCalledTimes(1)
    expect(String(alphaFetch.mock.calls[0][0])).toContain('/dashboard')
    expect(get).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Shares' }), { target: { value: '2' } })
    expect(screen.getByText('$1,624.80')).toBeInTheDocument()
    expect(screen.getByText('$8,375.20')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Target price' }))
    expect(screen.getByLabelText('Target price')).toBeInTheDocument()
    expect(screen.getByText(/Buys at an eligible opening at or below this price/)).toBeInTheDocument()
    expect(screen.getByText(/Confirmation waits for verified daily data after the session closes/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Conditional' }))
    expect(screen.getByText(/Triggers at an eligible opening at or above this price/)).toBeInTheDocument()
  })
})
