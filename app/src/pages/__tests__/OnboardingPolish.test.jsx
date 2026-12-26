import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { logoutFromServer, resetSessionCache } from '../../api/profileClient.js'
import { AuthProvider } from '../../v2/auth.jsx'
import { ShellAuthProvider } from '../../shell/shellAuth.jsx'
import { WELCOME_DISMISSED_KEY } from '../../shell/welcomeState.js'
import { AppRoutes } from '../../App.jsx'
import { parseHoldingsCsv } from '../onboarding/onboardingUtils.js'

const ONBOARDING_USER = {
  id: 'u-onboard',
  email: 'newbie@example.test',
  fullName: 'New Trader',
  role: 'user',
  emailVerifiedAt: '2026-12-20T12:00:00Z',
  onboardingCompletedAt: null,
  welcomeDismissedAt: null,
}

const READY_USER = {
  ...ONBOARDING_USER,
  onboardingCompletedAt: '2026-12-22T12:00:00Z',
  welcomeDismissedAt: null,
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe">{location.pathname}{location.search}</div>
}

function mockFetch(handlers = {}) {
  const calls = []
  globalThis.fetch = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init.method ?? 'GET'
    const key = `${method} ${url.pathname}`
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ key, search: url.search, body })

    const fn = handlers[key]
    if (fn) {
      const [payload, status = 200] = await fn({ url, body })
      return { ok: status < 400, status, statusText: '', json: async () => payload }
    }
    return { ok: true, status: 200, statusText: '', json: async () => ({ data: {} }) }
  })
  return calls
}

function dayPayload(session = '2026-12-22') {
  return {
    session,
    today: session,
    previousSession: '2026-12-21',
    now: `${session}T15:15:00.000Z`,
    marketOpen: true,
    calendar: { openAt: `${session}T14:30:00.000Z`, closeAt: `${session}T21:00:00.000Z`, earlyClose: false },
    feed: { overall: 'LIVE', symbols: [] },
    plan: { published: false, predictions: [] },
    events: [],
    unscheduled: [],
    risk: {
      riskPerTradeCents: 10_000,
      dailyLossLimitCents: 25_000,
      maxTradesPerDay: 3,
      maxConsecutiveLosses: 2,
      autoFlattenAtCt: '14:55',
      closeOutMinutesBeforeClose: 5,
      realizedPnlCents: 0,
      lossBudgetLeftCents: 25_000,
      tradesTaken: 0,
      tradesLeft: 3,
      consecutiveLosses: 0,
      locked: false,
      lockReason: null,
      usingDefaults: true,
    },
  }
}

function renderAt(path) {
  return render(
    <AuthProvider>
      <ShellAuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
          <LocationProbe />
        </MemoryRouter>
      </ShellAuthProvider>
    </AuthProvider>
  )
}

beforeEach(() => {
  window.localStorage.clear()
  window.sessionStorage.clear()
  resetSessionCache()
})

afterEach(async () => {
  resetSessionCache()
  await logoutFromServer().catch(() => {})
  window.localStorage.clear()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
})

describe('onboardingUtils helpers', () => {
  it('reads holdings from a broker CSV export, whatever the header row is called', () => {
    const csv = 'Account summary,,\n\nSymbol,Description,Quantity,Average Cost\nAAPL,Apple,"1,200",$185.20\nmsft,Microsoft,10,400\nAccount Total,,,\nAAPL,dup,1,1\n'
    expect(parseHoldingsCsv(csv)).toEqual([
      { symbol: 'AAPL', qty: 1200, avg: 185.2 },
      { symbol: 'MSFT', qty: 10, avg: 400 },
    ])
    expect(parseHoldingsCsv('Ticker\nSPY\n')).toEqual([{ symbol: 'SPY', qty: null, avg: null }])
    expect(parseHoldingsCsv('no,header\n1,2')).toEqual([])
  })
})

describe('Onboarding (cockpit lift)', () => {
  it('step 2 is Risk style: six cards, one click, and saving sends that style’s numbers', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': () => [ONBOARDING_USER],
      'GET /api/v2/settings': () => [{ data: null }],
      'PUT /api/v2/settings/risk': () => [{ data: { riskProfile: {} } }],
    })
    renderAt('/onboarding?step=2')
    expect(await screen.findByRole('heading', { name: 'Pick your trade size' })).toBeInTheDocument()
    const cards = screen.getAllByRole('radio')
    expect(cards.map((c) => c.querySelector('strong').textContent)).toEqual(['Micro', 'Small', 'Standard', 'Active', 'Large', 'Very large'])
    expect(screen.getByRole('radio', { name: /Standard/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.queryByText(/Cooldown/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/consecutive losses/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: /Large/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/v2/settings/risk')).toBe(true))
    expect(calls.find((c) => c.key === 'PUT /api/v2/settings/risk').body).toEqual({ riskPerTradeCents: 100_000, dailyLossLimitCents: 300_000, maxTradesPerDay: 4 })
  })

  it('step 3 is Your stocks: no core list to remove, no Reset core, autocomplete only adds real tickers', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': () => [ONBOARDING_USER],
      'GET /api/v2/settings': () => [{ data: null }],
      'GET /api/connections': () => [{ data: { connections: [], providers: [{ id: 'schwab', enabled: false }] } }],
      'GET /api/v2/symbols/search': ({ url }) => [{ data: url.searchParams.get('q') === 'coin' ? [{ symbol: 'COIN', name: 'Coinbase Global', exchange: 'NASDAQ', core: false }] : [] }],
      'PUT /api/v2/settings/watchlist': () => [{ data: [] }],
      'POST /api/auth/onboarding/complete': () => [{ ok: true, onboardingCompletedAt: '2026-12-25T12:00:00Z', user: { ...ONBOARDING_USER, onboardingCompletedAt: '2026-12-25T12:00:00Z' } }],
    })
    renderAt('/onboarding?step=3')
    expect(await screen.findByRole('heading', { name: 'Your stocks' })).toBeInTheDocument()
    expect(screen.queryByText(/Reset core/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Remove SPY/ })).not.toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Connect Alpaca Paper' })).toBeInTheDocument()
    const box = screen.getByRole('combobox', { name: 'Add a stock' })
    fireEvent.change(box, { target: { value: 'zzzz' } })
    expect(await screen.findByText(/No listed US stock or ETF matches/)).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'coin' } })
    fireEvent.mouseDown(await screen.findByRole('option', { name: /COIN/ }))
    expect(await screen.findByRole('button', { name: 'Remove COIN' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'PUT /api/v2/settings/watchlist')).toBe(true))
    expect(calls.find((c) => c.key === 'PUT /api/v2/settings/watchlist').body).toEqual({ symbols: ['COIN'] })
  })

  it('the welcome screen has one button, Start now', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': () => [READY_USER],
      'POST /api/auth/welcome/dismiss': () => [{ ok: true, user: { ...READY_USER, welcomeDismissedAt: '2026-12-22T13:00:00Z' } }],
      'GET /api/v2/day': () => [{ data: dayPayload('2026-12-22') }],
      'GET /api/v2/month': () => [{ data: { month: '2026-12', today: '2026-12-22', days: [] } }],
      'GET /api/v2/alerts': () => [{ data: { alerts: [], now: '2026-12-22T15:15:00.000Z' } }],
      'GET /api/v2/ai/usage': () => [{ data: { enabled: false, budgetCents: 2500, spentCents: 0 } }],
      'GET /api/v2/settings': () => [{ data: { preferences: { displayTimezone: 'America/Chicago', soundEnabled: false, browserNotifications: false } } }],
    })
    renderAt('/welcome')
    expect(await screen.findByRole('heading', { name: /Welcome to/ })).toBeInTheDocument()
    const main = screen.getByRole('main')
    expect(within(main).getAllByRole('button').map((b) => b.textContent)).toEqual(['Start now'])
    expect(screen.queryByText(/sample/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start now' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/auth/welcome/dismiss')).toBe(true))
    await waitFor(() => expect(screen.getByTestId('location-probe').textContent).toBe('/schedule'))
  })
})
