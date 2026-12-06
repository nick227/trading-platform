import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StockTraderDashboard from '../StockTraderDashboard'
import { get } from '../../../api/client'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
const authState = { user: null, sessionLoading: false }
vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => authState }))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))
vi.mock('../PersonalAiTraderCard', () => ({ default: () => <div data-testid="personal-config">Personal setup</div> }))

beforeEach(() => {
  vi.clearAllMocks()
  authState.user = null
  authState.sessionLoading = false
  get.mockResolvedValue({ status: 'not_initialized', simulated: true })
})

describe('authenticated AI Trader experience', () => {
  it('lets guests preview Research Partner CTA without requesting private account data', async () => {
    render(<MemoryRouter><StockTraderDashboard /></MemoryRouter>)
    expect(await screen.findByTestId('flagship-uninitialized')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Your research partner' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Sign in/ })).toHaveAttribute('href', '/auth?mode=login')
    expect(screen.queryByTestId('personal-config')).not.toBeInTheDocument()
    expect(get).not.toHaveBeenCalledWith('/ai/personal-trader')
  })

  it('shows Research Partner workspace access and personal controls for signed-in users', async () => {
    authState.user = { id: 'u' }
    render(<MemoryRouter><StockTraderDashboard /></MemoryRouter>)
    expect(await screen.findByTestId('personal-config')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open Research Partner' })).toHaveAttribute('href', '/research-partners')
    expect(screen.queryByRole('link', { name: /Sign in/ })).not.toBeInTheDocument()
  })
})
