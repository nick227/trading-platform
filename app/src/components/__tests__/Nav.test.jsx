import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Nav from '../Nav'
import { getTradingMode } from '../ModeBadge'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../app/pagePrefetch', () => ({ prefetchByPath: vi.fn() }))

const authState = { user: null, sessionLoading: false, brokerStatus: null }
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => authState }))

const renderNav = (path = '/') =>
  render(<MemoryRouter initialEntries={[path]}><Nav /></MemoryRouter>)

beforeEach(() => {
  authState.user = { fullName: 'Ada' }
  authState.sessionLoading = false
  authState.brokerStatus = { connected: true, paper: true }
})

describe('Nav', () => {
  it('keeps authenticated navigation focused on workspaces while discovery remains public', () => {
    renderNav()
    const links = screen.getAllByRole('link').filter((a) => a.classList.contains('tl-nav-link'))
    expect(links.map((a) => a.textContent)).toEqual(['Portfolio', 'Research', 'Stocks', 'Community', 'Alpha Engine'])
    expect(screen.getByRole('link', { name: 'Stocks' })).toHaveAttribute('href', '/assets')
    expect(screen.getByRole('link', { name: 'Your profile' })).toHaveAttribute('href', '/profile/public')
    for (const removed of ['Home', 'Orders', 'Opportunities', 'Templates', 'Profile', 'Research Partner']) {
      expect(screen.queryByRole('link', { name: removed })).not.toBeInTheDocument()
    }
  })

  it('renders Admin destination link when user has admin or operator role', () => {
    authState.user = { fullName: 'Admin User', role: 'admin' }
    renderNav()
    const links = screen.getAllByRole('link').filter((a) => a.classList.contains('tl-nav-link'))
    expect(links.map((a) => a.textContent)).toEqual(['Portfolio', 'Research', 'Stocks', 'Community', 'Alpha Engine', 'Admin'])
    expect(screen.getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin')

    cleanup()
    authState.user = { fullName: 'Op User', role: 'operator' }
    renderNav()
    expect(screen.getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin')
  })

  it('marks canonical automation and portfolio destinations', () => {
    // Programs sit with the account; Portfolio is the paper account.
    renderNav('/bots/bot_1')
    expect(screen.getByRole('link', { name: 'Portfolio' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Your profile' })).toHaveClass('is-active')
    cleanup()
    renderNav('/portfolio')
    expect(screen.getByRole('link', { name: 'Portfolio' })).toHaveAttribute('aria-current', 'page')
    cleanup()
    renderNav('/ai-stock-trader')
    expect(screen.queryByRole('link', { name: 'AI Trader' })).not.toBeInTheDocument()
    cleanup()
    renderNav('/strategies/tmpl_spy_trend_filter')
    expect(screen.getByRole('link', { name: 'Community' })).toHaveAttribute('href', '/profiles')
    expect(screen.getByRole('link', { name: 'Community' })).toHaveAttribute('aria-current', 'page')
    cleanup()
    renderNav('/assets/AAPL')
    expect(screen.getByRole('link', { name: 'Stocks' })).toHaveAttribute('aria-current', 'page')
  })

  it('does not flash guest discovery links while the session is loading', () => {
    authState.user = null
    authState.sessionLoading = true
    renderNav('/strategies')
    expect(screen.getByRole('link', { name: 'TradeLoom home' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Community' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'AI Trader' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
  })

  it('keeps public discovery links accessible on their own pages after sign-out', () => {
    authState.user = null
    renderNav('/ai-stock-trader')
    expect(screen.getByRole('link', { name: 'AI Trader' })).toHaveAttribute('href', '/ai-stock-trader')
    expect(screen.getByRole('link', { name: 'Community' })).toHaveAttribute('href', '/profiles')
  })

  it('always shows paper/live status', () => {
    renderNav()
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Paper trading')
  })

  it('flags a live account as trading disabled', () => {
    authState.brokerStatus = { connected: true, paper: false }
    renderNav()
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Live account — trading disabled')
  })

  it('shows Community, AI Trader, Sign in and no mode badge when signed out', () => {
    authState.user = null
    renderNav()
    expect(screen.getByRole('link', { name: 'Stocks' })).toHaveAttribute('href', '/assets')
    expect(screen.getByRole('link', { name: 'Community' })).toHaveAttribute('href', '/profiles')
    expect(screen.getByRole('link', { name: 'AI Trader' })).toHaveAttribute('href', '/ai-stock-trader')
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth')
    expect(screen.queryByRole('link', { name: 'Alpha Engine' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Tasks' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('mode-badge')).not.toBeInTheDocument()
  })

  it('shows Admin link when user possesses admin role', () => {
    authState.user = { fullName: 'Ada Admin', role: 'admin' }
    renderNav()
    const adminLink = screen.getByRole('link', { name: 'Admin' })
    expect(adminLink).toBeInTheDocument()
    expect(adminLink).toHaveAttribute('href', '/admin')
  })

  it('shows Admin link when user possesses operator role', () => {
    authState.user = { fullName: 'Sam Operator', role: 'operator' }
    renderNav()
    const adminLink = screen.getByRole('link', { name: 'Admin' })
    expect(adminLink).toBeInTheDocument()
    expect(adminLink).toHaveAttribute('href', '/admin')
  })

  it('always points the TradeLoom masthead to / and does not mark Portfolio active at /', () => {
    authState.user = null
    renderNav('/')
    expect(screen.getByRole('link', { name: 'TradeLoom home' })).toHaveAttribute('href', '/')
    cleanup()

    authState.user = { fullName: 'Ada Lovelace' }
    renderNav('/')
    expect(screen.getByRole('link', { name: 'TradeLoom home' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Portfolio' })).not.toHaveAttribute('aria-current')
    cleanup()

    renderNav('/portfolio')
    expect(screen.getByRole('link', { name: 'TradeLoom home' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'Portfolio' })).toHaveAttribute('aria-current', 'page')
  })
})

describe('getTradingMode', () => {
  it('maps broker status to a mode', () => {
    expect(getTradingMode(null)).toBe('none')
    expect(getTradingMode({ connected: false })).toBe('none')
    expect(getTradingMode({ connected: true, paper: true })).toBe('paper')
    expect(getTradingMode({ connected: true })).toBe('paper')
    expect(getTradingMode({ connected: true, paper: false })).toBe('live-disabled')
  })
})

describe('simulator badge', () => {
  it('labels the internal historical-replay simulator distinctly while staying paper-like for checks', () => {
    authState.brokerStatus = { connected: true, paper: true, simulated: true, mode: 'historical_replay', session: '2026-11-19' }
    expect(getTradingMode(authState.brokerStatus)).toBe('paper')
    renderNav()
    const badge = screen.getByTestId('mode-badge')
    expect(badge).toHaveAttribute('aria-label', 'Simulated · Nov 19 replay')
    expect(badge).toHaveTextContent('Simulated · Nov 19 replay')
  })
})
