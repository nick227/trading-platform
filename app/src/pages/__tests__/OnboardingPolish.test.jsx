import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { logoutFromServer, resetSessionCache } from '../../api/profileClient.js'
import { AuthProvider } from '../../v2/auth.jsx'
import { ShellAuthProvider } from '../../shell/shellAuth.jsx'
import { WELCOME_DISMISSED_KEY } from '../../shell/welcomeState.js'
import { AppRoutes } from '../../App.jsx'
import { formatSizingExample, matchRiskPreset } from '../onboarding/onboardingUtils.js'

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
  it('matches risk presets and returns null for custom configurations', () => {
    expect(matchRiskPreset({
      riskPerTrade: '100',
      dailyLossLimit: '250',
      maxTradesPerDay: '3',
      maxConsecutiveLosses: '2',
      cooldownMinutes: '10',
      closeOutMinutes: '5',
    })).toBe('standard')
    expect(matchRiskPreset({
      riskPerTrade: '50',
      dailyLossLimit: '150',
      maxTradesPerDay: '2',
      maxConsecutiveLosses: '2',
      cooldownMinutes: '15',
      closeOutMinutes: '5',
    })).toBe('conservative')
    expect(matchRiskPreset({
      riskPerTrade: '200',
      dailyLossLimit: '500',
      maxTradesPerDay: '5',
      maxConsecutiveLosses: '3',
      cooldownMinutes: '10',
      closeOutMinutes: '5',
    })).toBe('active')
    expect(matchRiskPreset({
      riskPerTrade: '75',
      dailyLossLimit: '250',
      maxTradesPerDay: '3',
      maxConsecutiveLosses: '2',
      cooldownMinutes: '10',
      closeOutMinutes: '5',
    })).toBeNull()
  })

  it('formats live share-sizing examples and hides invalid values', () => {
    expect(formatSizingExample('100')).toBe('Example sizing: $100 risk with a $2.00 stop → 50 shares · $1.00 stop → 100 shares')
    expect(formatSizingExample('50')).toBe('Example sizing: $50 risk with a $2.00 stop → 25 shares · $1.00 stop → 50 shares')
    expect(formatSizingExample('9')).toBeNull()
    expect(formatSizingExample('')).toBeNull()
    expect(formatSizingExample('abc')).toBeNull()
  })
})

describe('Onboarding polish', () => {
  it('supports risk presets, live sizing preview, and clears active preset on manual edit', async () => {
    mockFetch({
      'GET /api/auth/me': () => [ONBOARDING_USER],
      'GET /api/v2/settings': () => [{ data: null }],
    })
    renderAt('/onboarding?step=2')
    expect(await screen.findByRole('heading', { name: 'Set your session rules' })).toBeInTheDocument()

    const group = screen.getByRole('group', { name: 'Risk presets' })
    const conservativeBtn = within(group).getByRole('button', { name: /Conservative/ })
    const standardBtn = within(group).getByRole('button', { name: /Standard/ })
    const activeBtn = within(group).getByRole('button', { name: /Active/ })

    expect(standardBtn).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Example sizing: $100 risk with a $2.00 stop → 50 shares · $1.00 stop → 100 shares')).toBeInTheDocument()

    fireEvent.click(conservativeBtn)
    expect(conservativeBtn).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Risk per trade ($)')).toHaveValue(50)
    expect(screen.getByLabelText('Daily loss limit ($)')).toHaveValue(150)
    expect(screen.getByLabelText('Max trades per day')).toHaveValue(2)
    expect(screen.getByLabelText('Cooldown after a loss (min)')).toHaveValue(15)
    expect(screen.getByText('Example sizing: $50 risk with a $2.00 stop → 25 shares · $1.00 stop → 50 shares')).toBeInTheDocument()

    fireEvent.click(activeBtn)
    expect(activeBtn).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Risk per trade ($)')).toHaveValue(200)
    expect(screen.getByLabelText('Daily loss limit ($)')).toHaveValue(500)
    expect(screen.getByLabelText('Max trades per day')).toHaveValue(5)

    fireEvent.change(screen.getByLabelText('Risk per trade ($)'), { target: { value: '125' } })
    expect(conservativeBtn).toHaveAttribute('aria-pressed', 'false')
    expect(standardBtn).toHaveAttribute('aria-pressed', 'false')
    expect(activeBtn).toHaveAttribute('aria-pressed', 'false')
  })

  it('lets users jump back to a completed step via the step roadmap', async () => {
    mockFetch({
      'GET /api/auth/me': () => [ONBOARDING_USER],
      'GET /api/v2/settings': () => [{ data: null }],
    })
    renderAt('/onboarding?step=2')
    expect(await screen.findByRole('heading', { name: 'Set your session rules' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '1. Time zone & alerts' }))
    expect(await screen.findByRole('heading', { name: 'Choose your display time zone' })).toBeInTheDocument()
  })

  it('offers quick-add chips, Reset core 10, and optional broker sync guidance on Step 3', async () => {
    mockFetch({
      'GET /api/auth/me': () => [ONBOARDING_USER],
      'GET /api/v2/settings': () => [{ data: null }],
    })
    renderAt('/onboarding?step=3')
    expect(await screen.findByRole('heading', { name: 'Confirm your watchlist' })).toBeInTheDocument()
    expect(screen.getByText('Alerts work right away · broker sync is optional')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset core 10' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '+ COIN' }))
    expect(screen.getByText('Custom plans only — no morning ideas')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ COIN' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Remove SPY' }))
    expect(screen.getByText(/Watchlist \(10 \/ 15\)/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reset core 10' }))
    expect(screen.getAllByText('Morning ideas included').length).toBe(10)
    expect(screen.queryByRole('button', { name: 'Reset core 10' })).toBeNull()
  })

  it('updates WelcomePage copy and routes Connect broker cleanly', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': () => [READY_USER],
      'POST /api/auth/welcome/dismiss': () => [{ ok: true, user: { ...READY_USER, welcomeDismissedAt: '2026-12-22T13:00:00Z' } }],
      'GET /api/connections': () => [{ data: { connections: [] } }],
    })
    renderAt('/welcome')
    expect(await screen.findByText((_c, node) => node?.tagName === 'P' && /start\s*Watching\s*automatically/i.test(node.textContent ?? ''))).toBeInTheDocument()
    expect(screen.getByText('Log fill')).toBeInTheDocument()
    expect(screen.getByText('Alpaca Paper')).toBeInTheDocument()
    expect(screen.getByText('Charles Schwab')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Connect broker' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/auth/welcome/dismiss')).toBe(true))
    expect(await screen.findByTestId('location-probe')).toHaveTextContent('/settings/connections')
    expect(window.localStorage.getItem(WELCOME_DISMISSED_KEY)).toBe('1')
  })

  it('launches Sample Day mode directly from WelcomePage and strips ?sample=1', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': () => [READY_USER],
      'POST /api/auth/welcome/dismiss': () => [{ ok: true, user: { ...READY_USER, welcomeDismissedAt: '2026-12-22T13:00:00Z' } }],
      'GET /api/v2/day': () => [{ data: dayPayload('2026-12-22') }],
      'GET /api/v2/month': () => [{ data: { month: '2026-12', today: '2026-12-22', days: [] } }],
      'GET /api/v2/alerts': () => [{ data: { alerts: [], now: '2026-12-22T15:15:00.000Z' } }],
      'GET /api/v2/ai/usage': () => [{ data: { enabled: false, model: 'gpt-5.4-mini', budgetCents: 2500, spentCents: 0 } }],
      'GET /api/v2/settings': () => [{ data: { preferences: { displayTimezone: 'America/Chicago', soundEnabled: false, browserNotifications: false } } }],
    })
    renderAt('/welcome')
    fireEvent.click(await screen.findByRole('button', { name: 'Try a sample day' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/auth/welcome/dismiss')).toBe(true))
    expect(await screen.findByText(/Sample data/)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('location-probe')).toHaveTextContent('/schedule'))
    expect(screen.getByTestId('location-probe').textContent).not.toContain('sample=1')
  })
})
