import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Nav from '../Nav'
import { getTradingMode } from '../ModeBadge'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const authState = { user: null, sessionLoading: false, brokerStatus: null, logout: vi.fn() }
vi.mock('../../app/AuthProvider', () => ({ useAuth: () => authState }))

const renderNav = (path = '/') =>
  render(<MemoryRouter initialEntries={[path]}><Nav /></MemoryRouter>)

beforeEach(() => {
  authState.user = { fullName: 'Ada' }
  authState.sessionLoading = false
  authState.brokerStatus = { connected: true, paper: true }
})

const navLinks = () => screen.getAllByRole('link').filter((a) => a.classList.contains('tl-nav-link') && a.textContent !== 'Sign in').map((a) => a.textContent)
const PUBLIC = ['Stocks', 'Analysts', 'Community', 'Alpha Engine']

describe('Nav', () => {
  it('hides Stocks, Analysts, Community, Alpha Engine for guests; sign-in reveals all destinations', () => {
    authState.user = null
    renderNav()
    expect(navLinks()).toEqual([])
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Menu' })).not.toBeInTheDocument()
    cleanup()
    authState.user = { fullName: 'Ada' }
    renderNav()
    expect(navLinks()).toEqual(['Dashboard', 'Portfolio', ...PUBLIC])
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/dashboard')
    expect(screen.getByRole('link', { name: 'Analysts' })).toHaveAttribute('href', '/analysts')
    expect(screen.getByRole('link', { name: 'Alpha Engine' })).toHaveAttribute('href', '/alpha-engine')
    for (const removed of ['AI Trader', 'Admin', 'Research Partner', 'Sign in']) {
      expect(screen.queryByRole('link', { name: removed })).not.toBeInTheDocument()
    }
  })

  it('marks Dashboard as the current destination', () => {
    renderNav('/dashboard')
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
  })

  it('marks the current destination', () => {
    renderNav('/portfolio')
    expect(screen.getByRole('link', { name: 'Portfolio' })).toHaveAttribute('aria-current', 'page')
    cleanup()
    renderNav('/ai-stock-trader')
    expect(screen.getByRole('link', { name: 'Analysts' })).toHaveAttribute('aria-current', 'page')
    cleanup()
    renderNav('/strategies/tmpl_spy_trend_filter')
    expect(screen.getByRole('link', { name: 'Community' })).toHaveAttribute('aria-current', 'page')
    cleanup()
    renderNav('/assets/AAPL')
    expect(screen.getByRole('link', { name: 'Stocks' })).toHaveAttribute('aria-current', 'page')
    cleanup()
    renderNav('/bots/bot_1')
    expect(screen.getByRole('link', { name: 'Portfolio' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('button', { name: 'Account menu' })).toHaveClass('is-active')
  })

  it('does not flash links while the session is loading', () => {
    authState.user = null
    authState.sessionLoading = true
    renderNav('/strategies')
    expect(screen.getByRole('link', { name: 'TradeLoom home' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Community' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
  })

  it('always shows paper/live status when signed in', () => {
    renderNav()
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Paper trading')
  })

  it('flags a live account as trading disabled', () => {
    authState.brokerStatus = { connected: true, paper: false }
    renderNav()
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Live account — trading disabled')
  })

  it('signed out: Sign in returns to the current page, no mode badge', () => {
    authState.user = null
    renderNav('/research')
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth?next=%2Fresearch')
    expect(screen.queryByTestId('mode-badge')).not.toBeInTheDocument()
    cleanup()
    renderNav('/')
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth')
  })

  it('opens an account menu with Research Partner, Bots, Lists, settings and sign out', () => {
    renderNav()
    const button = screen.getByRole('button', { name: 'Account menu' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    const account = screen.getByRole('list', { name: 'Your account' })
    expect(within(account).getAllByRole('link').map((a) => a.textContent)).toEqual(['Your profile', 'Research Partner', 'Bots', 'Lists', 'Account settings'])
    expect(within(account).getByRole('link', { name: 'Research Partner' })).toHaveAttribute('href', '/research-partners')
    expect(within(account).getByRole('link', { name: 'Bots' })).toHaveAttribute('href', '/profile/bots')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
  })

  it('signs out from the menu', async () => {
    renderNav('/portfolio')
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(authState.logout).toHaveBeenCalled())
  })

  it('does not render a guest menu button when signed out, and lists destinations inside the menu when signed in', () => {
    authState.user = null
    renderNav()
    expect(screen.queryByRole('button', { name: 'Menu' })).not.toBeInTheDocument()
    cleanup()
    authState.user = { fullName: 'Ada' }
    renderNav()
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    const main = screen.getByRole('list', { name: 'Main destinations' })
    expect(within(main).getAllByRole('link').map((a) => a.textContent)).toEqual(['Dashboard', 'Portfolio', ...PUBLIC])
  })

  it.each(['admin', 'operator'])('puts Admin in the account menu for %s', (role) => {
    authState.user = { fullName: 'Staff', role }
    renderNav()
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(within(screen.getByRole('list', { name: 'Your account' })).getByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin')
  })

  it('keeps the home page one click away when signed in', () => {
    renderNav('/portfolio')
    expect(screen.getByRole('link', { name: 'TradeLoom home' })).toHaveAttribute('href', '/')
    cleanup()
    renderNav('/')
    expect(screen.getByRole('link', { name: 'Portfolio' })).not.toHaveAttribute('aria-current')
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
