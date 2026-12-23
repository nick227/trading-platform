import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { logoutFromServer, resetSessionCache } from '../../api/profileClient.js'
import { buildApiUrl } from '../../api/shellClient.js'
import { AuthProvider } from '../../v2/auth.jsx'
import { ShellAuthProvider } from '../../shell/shellAuth.jsx'
import { safeNextPath } from '../../shell/authUtils.js'
import {
  TRACK_START_X,
  TRACK_END_X,
  TRACK_WIDTH,
  SESSION_MINUTES,
  CLOSE_OUT_MINUTE,
  xForMinute,
} from '../../shell/sessionRulerMath.js'
import { closeOutExample } from '../onboarding/onboardingUtils.js'
import {
  FIRST_STAGE_X,
  STAGE_STEP_X,
  BROKER_BOUNDARY_X,
  LIFECYCLE_STAGES,
  xForStage,
} from '../../shell/lifecycleSchematicMath.js'
import { WELCOME_DISMISSED_KEY } from '../../shell/welcomeState.js'
import { BRAND } from '../../config/brand.js'
import { AppRoutes } from '../../App.jsx'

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
      return {
        ok: status < 400,
        status,
        statusText: '',
        json: async () => payload,
      }
    }
    return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({ error: 'Not Found' }) }
  })
  return calls
}

function renderAt(path) {
  return render(
    <AuthProvider>
      <ShellAuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </ShellAuthProvider>
    </AuthProvider>
  )
}

beforeEach(() => {
  resetSessionCache()
})

afterEach(async () => {
  resetSessionCache()
  await logoutFromServer().catch(() => {})
  window.localStorage.removeItem(WELCOME_DISMISSED_KEY)
  vi.restoreAllMocks()
  delete process.env.VITE_API_URL
})

describe('CadenceDesk app shell polish utilities', () => {
  it('computes true linear SessionRuler coordinates including 15:55 close-out', () => {
    expect(xForMinute(0)).toBe(TRACK_START_X)
    expect(xForMinute(SESSION_MINUTES)).toBe(TRACK_END_X)
    expect(xForMinute(CLOSE_OUT_MINUTE)).toBeCloseTo(TRACK_END_X - (5 / SESSION_MINUTES) * TRACK_WIDTH, 5)
    expect(xForMinute(195)).toBeCloseTo(TRACK_START_X + TRACK_WIDTH / 2, 5)
  })

  it('computes DST-safe closeOutExample for EST, EDT, and non-DST America/Phoenix', () => {
    const winter = new Date('2026-12-22T15:00:00Z') // EST (-05:00)
    const summer = new Date('2026-07-15T15:00:00Z') // EDT (-04:00)
    expect(closeOutExample('America/Chicago', 5, winter)).toBe('2:55 PM CT')
    expect(closeOutExample('America/Chicago', 5, summer)).toBe('2:55 PM CT')
    // Phoenix stays UTC-7 year round: 16:00 EST (21:00 UTC) -> 1:55 PM; 16:00 EDT (20:00 UTC) -> 12:55 PM
    expect(closeOutExample('America/Phoenix', 5, winter)).toContain('1:55 PM')
    expect(closeOutExample('America/Phoenix', 5, summer)).toContain('12:55 PM')
  })

  it('computes API URLs honoring VITE_API_URL for deleteAccount', () => {
    process.env.VITE_API_URL = 'https://api.example.test/api/'
    expect(buildApiUrl('/account')).toBe('https://api.example.test/api/account')
    expect(buildApiUrl('account')).toBe('https://api.example.test/api/account')
  })

  it('computes even LifecycleSchematic stage coordinates and midpoint broker boundary', () => {
    expect(LIFECYCLE_STAGES).toHaveLength(5)
    expect(LIFECYCLE_STAGES.map((_, i) => xForStage(i))).toEqual([
      FIRST_STAGE_X,
      FIRST_STAGE_X + STAGE_STEP_X,
      FIRST_STAGE_X + STAGE_STEP_X * 2,
      FIRST_STAGE_X + STAGE_STEP_X * 3,
      FIRST_STAGE_X + STAGE_STEP_X * 4,
    ])
    expect(BROKER_BOUNDARY_X).toBe((xForStage(2) + xForStage(3)) / 2)
  })
})

describe('CadenceDesk app shell', () => {
  it('renders homepage with brand, linear ruler, skip link, theme sync, and Escape mobile menu close', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401] })
    const { unmount } = renderAt('/')
    expect(await screen.findByRole('heading', { name: /A calmer way\s*to day trade\./i })).toBeInTheDocument()
    await waitFor(() => {
      expect(document.documentElement.dataset.shellTheme).toBe('light')
      expect(document.title).toBe(BRAND.name)
    })
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main-content')
    expect(screen.getByText('A daily planner built around the market session.')).toBeInTheDocument()
    expect(screen.getByText(/No trade recommendations\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: BRAND.name })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /9:30 and 16:00 ET/i })).toBeInTheDocument()

    // Mobile menu opens and closes cleanly on Escape
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
    expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).toBeNull()

    unmount()
    expect(document.documentElement.dataset.shellTheme).toBeUndefined()
  })

  it('redirects /methodology to /disclosures and updates document.title', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401] })
    renderAt('/methodology')
    expect(await screen.findByRole('heading', { name: 'How data, setups, and boundaries work.' })).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe(`Methodology · ${BRAND.name}`))
    expect(screen.getByText(/Matches your rules \/ Check caution \/ Conflicts with your rules/)).toBeInTheDocument()
    expect(screen.getAllByText(/Pending securities counsel review/).length).toBeGreaterThanOrEqual(2)
  })

  it('shows Loading state on /status before resolving data and sets route title', async () => {
    let resolveStatus
    mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
      'GET /api/public/status': () =>
        new Promise((resolve) => {
          resolveStatus = () =>
            resolve([{
              data: {
                session: { date: '2026-12-22', state: 'Regular session', nextOpen: '2026-12-23 09:30' },
                components: [{ name: 'Web App and API', state: 'Operational', note: 'Healthy' }],
                incidents: [],
              },
            }])
        }),
    })

    const { unmount } = renderAt('/pricing')
    expect(await screen.findByText(`${BRAND.plannedMonthlyPrice} / month`)).toBeInTheDocument()
    await waitFor(() => expect(document.title).toBe(`Pricing · ${BRAND.name}`))
    unmount()

    renderAt('/status')
    expect(await screen.findByRole('heading', { name: 'Service and market session status' })).toBeInTheDocument()
    expect(screen.getAllByText('Loading…').length).toBeGreaterThanOrEqual(1)
    resolveStatus()
    expect(await screen.findByText(/2026-12-22 · Regular session/)).toBeInTheDocument()
    expect(screen.getByText('Operational')).toBeInTheDocument()
    expect(screen.getByText('No active incidents.')).toBeInTheDocument()
  })

  it('redirects /request-access to /signup and rejects unsafe next redirects', async () => {
    expect(safeNextPath('/live?ticker=SPY')).toBe('/live?ticker=SPY')
    expect(safeNextPath('//evil.example')).toBe('/schedule')
    expect(safeNextPath('https://evil.example')).toBe('/schedule')

    mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
    })
    renderAt('/request-access')
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/Rule you want most help keeping/)).toBeNull()
    expect(screen.queryByLabelText(/Typical trading hours/)).toBeNull()
  })

  it('creates an account from /signup without requiring an invite code', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
      'POST /api/auth/signup': () => [{
        id: 'u-new', email: 'trader@example.test', role: 'user',
        emailVerifiedAt: '2026-12-22T00:00:00Z', onboardingCompletedAt: null,
      }, 201],
    })
    renderAt('/signup')
    fireEvent.change(await screen.findByLabelText('Full name'), { target: { value: 'New Trader' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'trader@example.test' } })
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'correct-horse-battery' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(calls.find((c) => c.key === 'POST /api/auth/signup')?.body?.email).toBe('trader@example.test'))
    expect(calls.find((c) => c.key === 'POST /api/auth/signup')?.body?.inviteCode).toBeUndefined()
  })

  it('handles login 2FA challenge step', async () => {
    mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
      'POST /api/auth/login': () => [{ requiresTwoFactor: true, challengeToken: 'ch_123' }],
      'POST /api/auth/login/2fa': () => [{
        id: 'u1',
        email: 'trader@example.test',
        role: 'user',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: null,
      }],
    })
    renderAt('/login')
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'trader@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'super-secret-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByLabelText('Verification code')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify and continue' }))
    expect(await screen.findByRole('heading', { name: 'Choose your display time zone' })).toBeInTheDocument()
  })

  it('redirects unverified user to /verify-email and un-onboarded user to /onboarding', async () => {
    mockFetch({
      'GET /api/auth/me': () => [{
        id: 'u2',
        email: 'new@example.test',
        role: 'user',
        emailVerifiedAt: null,
        onboardingCompletedAt: null,
      }],
    })
    const { unmount } = renderAt('/schedule')
    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument()
    unmount()
    await logoutFromServer().catch(() => {})

    mockFetch({
      'GET /api/auth/me': () => [{
        id: 'u3',
        email: 'verified@example.test',
        role: 'user',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: null,
      }],
    })
    renderAt('/schedule')
    expect(await screen.findByRole('heading', { name: 'Choose your display time zone' })).toBeInTheDocument()
  })

  it('completes 3-step onboarding sending explicit cooldownMinutes: 10', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': () => [{
        id: 'u3',
        email: 'verified@example.test',
        role: 'user',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: null,
      }],
      'GET /api/v2/settings': () => [{ data: null }],
      'PUT /api/v2/settings/preferences': () => [{ data: { ok: true } }],
      'PUT /api/v2/settings/risk': () => [{ data: { ok: true } }],
      'PUT /api/v2/settings/watchlist': () => [{ data: { ok: true } }],
      'POST /api/auth/onboarding/complete': () => [{ data: { onboardingCompletedAt: '2026-12-22T12:00:00Z' } }],
    })

    renderAt('/onboarding')
    fireEvent.click(await screen.findByRole('button', { name: 'Central (CT)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue to risk caps' }))

    expect(await screen.findByRole('heading', { name: 'Set your session rules' })).toBeInTheDocument()
    expect(screen.getByText(/Configured session rules: \$100 planned risk per trade, \$250 daily loss limit, up to 3 trades per day, stop after 2 consecutive losses, 10-minute post-loss cooldown/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))

    expect(await screen.findByRole('heading', { name: 'Confirm your watchlist' })).toBeInTheDocument()
    expect(screen.getAllByText('Morning ideas included').length).toBe(10)
    fireEvent.change(screen.getByLabelText('Add symbol'), { target: { value: 'COIN' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByText('Custom plans only — no morning ideas')).toBeInTheDocument()

    const riskCall = calls.find((c) => c.key === 'PUT /api/v2/settings/risk')
    expect(riskCall?.body?.cooldownMinutes).toBe(10)
    expect(riskCall?.body?.riskPerTradeCents).toBe(10000)

    fireEvent.click(screen.getByRole('button', { name: 'Finish setup' }))
    expect(await screen.findByRole('heading', { name: `How ${BRAND.name} operates` })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Five-stage lifecycle trace/i })).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Open the desk' })[0])
    expect(window.localStorage.getItem(WELCOME_DISMISSED_KEY)).toBe('1')
    const banner = await screen.findByRole('banner')
    fireEvent.click(within(banner).getByRole('button', { name: /Account/ }))
    expect(within(banner).getByRole('menuitem', { name: 'Manual' })).toHaveAttribute('href', '/welcome')
  })

  it('does not redirect dismissed users back to /welcome and keeps /welcome reachable directly', async () => {
    window.localStorage.setItem(WELCOME_DISMISSED_KEY, '1')
    mockFetch({
      'GET /api/auth/me': () => [{
        id: 'u3',
        email: 'verified@example.test',
        role: 'user',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: '2026-12-22T12:00:00Z',
      }],
    })
    const { unmount } = renderAt('/schedule')
    const banner = await screen.findByRole('banner')
    fireEvent.click(within(banner).getByRole('button', { name: /Account/ }))
    expect(within(banner).getByRole('menuitem', { name: 'Manual' })).toHaveAttribute('href', '/welcome')
    unmount()

    renderAt('/welcome')
    expect(await screen.findByRole('heading', { name: `How ${BRAND.name} operates` })).toBeInTheDocument()
  })

  it('shows Schwab 48h expiry warning and revokes connection on /settings/connections', async () => {
    const soon = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    const calls = mockFetch({
      'GET /api/auth/me': () => [{ id: 'u4', email: 'pro@example.test', role: 'user' }],
      'GET /api/connections': () => [{
        data: {
          connections: [{ id: 'c_schwab', provider: 'schwab', status: 'active', refreshExpiresAt: soon }],
        },
      }],
      'DELETE /api/connections/c_schwab': () => [{ data: { ok: true } }],
    })

    renderAt('/settings/connections')
    expect(await screen.findByText(/Schwab refresh token expires within 48 hours/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke and disconnect' }))
    await waitFor(() => expect(calls.some((c) => c.key === 'DELETE /api/connections/c_schwab')).toBe(true))
    expect(await screen.findByText(/Tokens cleared and live stream closed\./)).toBeInTheDocument()
  })

  it('blocks non-admin on /admin and renders X / 30 IEX slots for admin', async () => {
    mockFetch({
      'GET /api/auth/me': () => [{ id: 'u5', email: 'regular@example.test', role: 'user' }],
    })
    const { unmount } = renderAt('/admin')
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
    unmount()
    await logoutFromServer().catch(() => {})

    mockFetch({
      'GET /api/auth/me': () => [{ id: 'a1', email: 'admin@example.test', role: 'admin' }],
      'GET /api/admin/overview': () => [{
        data: {
          invites: [{ id: 'i1', code: 'BETA-01', note: 'Cohort 1', usesCount: 0, maxUses: 1, expiresAt: null, revokedAt: null }],
          waitlist: [],
          iexSlots: {
            used: 14,
            limit: 30,
            corePinned: 10,
            dynamicUsed: 4,
            overflowCount: 2,
            symbols: [{ symbol: 'SPY', tier: 'core', priorityReason: 'pinned', feedState: 'LIVE', watcherCount: 7 }],
          },
          backfill: {
            ratePerMin: 24,
            rateLimit: 120,
            counts: { queued: 1, warming: 1, ready: 12, failed: 0 },
            rows: [],
          },
          workers: {
            total: 1,
            activeCount: 1,
            staleCount: 0,
            avgQueueLagMs: 12,
            list: [{ id: 'worker-1', queueLagMs: 12, lastSeen: '2026-12-22T15:00:00Z', isActive: true }],
          },
        },
      }],
    })
    renderAt('/admin')
    expect(await screen.findByText('14 / 30 slots active')).toBeInTheDocument()
    expect(screen.getByText('Rate limit bucket: 24 / 120 req/min')).toBeInTheDocument()
    expect(screen.getByText('BETA-01')).toBeInTheDocument()
    expect(screen.getByText('worker-1')).toBeInTheDocument()
    expect(screen.getByText('Active')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Settings' })
    expect(within(nav).getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Desk & Trading', 'Account & Access', 'Platform'])
    expect(within(nav).getByRole('link', { name: 'Risk limits' })).toHaveAttribute('href', '/settings/risk')
  })

  it('signs out cleanly from desk TopBar after login override and routes to /login', async () => {
    window.localStorage.setItem(WELCOME_DISMISSED_KEY, '1')
    const calls = mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
      'POST /api/auth/login': () => [{
        id: 'u9',
        email: 'desk@example.test',
        role: 'user',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: '2026-12-21T00:00:00Z',
      }],
      'POST /api/auth/logout': () => [{ ok: true }],
    })
    renderAt('/login')
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'desk@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-pass-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    const banner = await screen.findByRole('banner')
    fireEvent.click(within(banner).getByRole('button', { name: /Account/ }))
    const signOutBtn = await screen.findByRole('menuitem', { name: 'Sign out' })
    fireEvent.click(signOutBtn)
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/auth/logout')).toBe(true))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('surfaces billing and connections API errors instead of fallback $0 BETA / Not connected', async () => {
    mockFetch({
      'GET /api/auth/me': () => [{ id: 'u6', email: 'err@example.test', role: 'user' }],
      'GET /api/billing/summary': () => [{ error: { message: 'Billing service offline' } }, 503],
    })
    const { unmount } = renderAt('/settings/billing')
    expect(await screen.findByRole('alert')).toHaveTextContent('Billing service offline')
    expect(screen.queryByText('$0 / month')).toBeNull()
    unmount()
    await logoutFromServer().catch(() => {})

    mockFetch({
      'GET /api/auth/me': () => [{ id: 'u6', email: 'err@example.test', role: 'user' }],
      'GET /api/connections': () => [{ error: { message: 'Connections unavailable' } }, 503],
    })
    renderAt('/settings/connections')
    expect(await screen.findByRole('alert')).toHaveTextContent('Connections unavailable')
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Not connected')).toBeNull()
  })

  it('renders NotFoundPage for unknown routes and returns from Manual to prior desk URL', async () => {
    window.localStorage.setItem(WELCOME_DISMISSED_KEY, '1')
    mockFetch({
      'GET /api/auth/me': () => [{
        id: 'u7',
        email: 'nav@example.test',
        role: 'user',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: '2026-12-21T00:00:00Z',
      }],
    })
    const { unmount } = renderAt('/no-such-page')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    unmount()
    await logoutFromServer().catch(() => {})

    mockFetch({
      'GET /api/auth/me': () => [{
        id: 'u7',
        email: 'nav@example.test',
        role: 'user',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: '2026-12-21T00:00:00Z',
      }],
    })
    window.history.replaceState(null, '', '/live?view=live&ticker=QQQ')
    renderAt('/live?view=live&ticker=QQQ')
    const banner = await screen.findByRole('banner')
    fireEvent.click(within(banner).getByRole('button', { name: /Account/ }))
    const manual = await screen.findByRole('menuitem', { name: 'Manual' })
    fireEvent.click(manual)
    expect(await screen.findByRole('heading', { name: `How ${BRAND.name} operates` })).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'Open the desk' })[0])
    expect(await screen.findByRole('region', { name: 'Live' })).toBeInTheDocument()
    window.history.replaceState(null, '', '/')
  })

  it('shows Open desk on public pages when signed in and Live/News links in SettingsLayout', async () => {
    mockFetch({
      'GET /api/auth/me': () => [{
        id: 'u10',
        email: 'pub@example.test',
        role: 'admin',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: '2026-12-21T00:00:00Z',
      }],
    })
    const { unmount } = renderAt('/pricing')
    expect(await screen.findByRole('link', { name: 'Open desk' })).toHaveAttribute('href', '/schedule')
    expect(within(document.querySelector('header.cd-topnav')).queryByRole('link', { name: 'Request access' })).toBeNull()
    unmount()
    await logoutFromServer().catch(() => {})

    mockFetch({
      'GET /api/auth/me': () => [{
        id: 'u10',
        email: 'pub@example.test',
        role: 'admin',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: '2026-12-21T00:00:00Z',
      }],
      'GET /api/billing/summary': () => [{ data: { plan: 'BETA', aiUsage: { spentCents: 0, budgetCents: 2500 } } }],
    })
    renderAt('/settings/billing')
    expect(await screen.findByRole('link', { name: 'Live' })).toHaveAttribute('href', '/live')
    expect(screen.getByRole('link', { name: 'News' })).toHaveAttribute('href', '/news')
  })

  it('does not attach role="status" to StepRiskCaps summary note', async () => {
    mockFetch({
      'GET /api/auth/me': () => [{
        id: 'u8',
        email: 'ob@example.test',
        role: 'user',
        emailVerifiedAt: '2026-12-20T00:00:00Z',
        onboardingCompletedAt: null,
      }],
      'GET /api/v2/settings': () => [{ data: null }],
      'PUT /api/v2/settings/preferences': () => [{ data: { ok: true } }],
    })
    renderAt('/onboarding')
    fireEvent.click(await screen.findByRole('button', { name: 'Continue to risk caps' }))
    const note = await screen.findByText(/Configured session rules:/)
    expect(note.closest('[role="status"]')).toBeNull()
  })
})

describe('#16 canonical routes, ?next=, onboarding steps, welcome on the account', () => {
  const VERIFIED = { id: 'u16', email: 'n@example.test', role: 'user', emailVerifiedAt: '2026-12-20T00:00:00Z' }
  afterEach(() => window.sessionStorage.clear())

  it('helpers: next rides along only when it is a safe, non-default desk path', async () => {
    const { withNext, carriedNext } = await import('../../shell/authUtils.js')
    expect(withNext('/verify-email', '/live?ticker=SPY')).toBe('/verify-email?next=%2Flive%3Fticker%3DSPY')
    expect(withNext('/onboarding', '/schedule')).toBe('/onboarding')
    expect(withNext('/onboarding', '//evil.test')).toBe('/onboarding')
    expect(carriedNext('/login?next=/x')).toBeNull()
  })

  it('a deep link survives verify → onboarding: the guard carries ?next= and onboarding keeps it with ?step=', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ ...VERIFIED, onboardingCompletedAt: null }], 'GET /api/v2/settings': () => [{ data: null }],
      'PUT /api/v2/settings/preferences': () => [{ data: { ok: true } }] })
    renderAt('/live?ticker=SPY')
    expect(await screen.findByRole('heading', { name: 'Choose your display time zone' })).toBeInTheDocument()
    // Time zone is a validated select now, US zones first.
    const zone = screen.getByRole('combobox', { name: 'Time zone' })
    expect(within(zone).getByRole('option', { name: /Central \(CT\) · America\/Chicago/ })).toBeInTheDocument()
    expect(window.sessionStorage.getItem('cadencedesk.next')).toBe('/live?ticker=SPY')
    fireEvent.click(screen.getByRole('button', { name: 'Continue to risk caps' }))
    expect(await screen.findByRole('heading', { name: 'Set your session rules' })).toBeInTheDocument()
  })

  it('the onboarding step is in the URL: /onboarding?step=2 reopens the risk step', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ ...VERIFIED, onboardingCompletedAt: null }], 'GET /api/v2/settings': () => [{ data: null }] })
    renderAt('/onboarding?step=2')
    expect(await screen.findByRole('heading', { name: 'Set your session rules' })).toBeInTheDocument()
  })

  it('unverified users keep the deep link on the way to /verify-email', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ ...VERIFIED, emailVerifiedAt: null, onboardingCompletedAt: null }] })
    renderAt('/news?ticker=QQQ')
    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument()
    await waitFor(() => expect(window.sessionStorage.getItem('cadencedesk.next')).toBe('/news?ticker=QQQ'))
  })

  it('/welcome shows on /live too (not only /schedule) and is skipped once the account remembers it', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ ...VERIFIED, onboardingCompletedAt: '2026-12-22T12:00:00Z', welcomeDismissedAt: null }] })
    const { unmount } = renderAt('/live?ticker=SPY')
    expect(await screen.findByRole('heading', { name: `How ${BRAND.name} operates` })).toBeInTheDocument()
    unmount()
    await logoutFromServer().catch(() => {})

    mockFetch({ 'GET /api/auth/me': () => [{ ...VERIFIED, onboardingCompletedAt: '2026-12-22T12:00:00Z', welcomeDismissedAt: '2026-12-22T13:00:00Z' }] })
    renderAt('/live?ticker=SPY')
    expect(await screen.findByRole('banner')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: `How ${BRAND.name} operates` })).toBeNull()
  })

  it('Open the desk saves the dismissal to the account and returns to the deep link', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': () => [{ ...VERIFIED, onboardingCompletedAt: '2026-12-22T12:00:00Z', welcomeDismissedAt: null }],
      'POST /api/auth/welcome/dismiss': () => [{ ok: true, user: { ...VERIFIED, onboardingCompletedAt: '2026-12-22T12:00:00Z', welcomeDismissedAt: '2026-12-22T13:00:00Z' } }],
    })
    renderAt('/welcome?next=%2Fnews%3Fticker%3DQQQ')
    fireEvent.click((await screen.findAllByRole('button', { name: 'Open the desk' }))[0])
    await waitFor(() => expect(calls.some((c) => c.key === 'POST /api/auth/welcome/dismiss')).toBe(true))
    expect(await screen.findByRole('region', { name: 'News' })).toBeInTheDocument()
  })

  it('a browser that dismissed it before the account remembered tells the account once', async () => {
    window.localStorage.setItem(WELCOME_DISMISSED_KEY, '1')
    const calls = mockFetch({
      'GET /api/auth/me': () => [{ ...VERIFIED, onboardingCompletedAt: '2026-12-22T12:00:00Z', welcomeDismissedAt: null }],
      'POST /api/auth/welcome/dismiss': () => [{ ok: true }],
    })
    renderAt('/schedule')
    expect(await screen.findByRole('banner')).toBeInTheDocument()
    await waitFor(() => expect(calls.filter((c) => c.key === 'POST /api/auth/welcome/dismiss').length).toBeGreaterThanOrEqual(1))
  })
})

describe('audit cleanup polish', () => {
  it('/status error fallback avoids alarming NO FEED default rows and offers Retry', async () => {
    let fail = true
    mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
      'GET /api/public/status': () => (
        fail
          ? [{ error: 'Service down' }, 503]
          : [{ data: { session: { date: '2026-12-22', state: 'Regular session' }, components: [{ name: 'Web App and API', state: 'Operational', note: 'Healthy' }], incidents: [] } }]
      ),
    })
    renderAt('/status')
    expect(await screen.findByText('Live status data could not be reached right now. Try again in a moment.')).toBeInTheDocument()
    expect(screen.queryByText('NO FEED')).toBeNull()
    expect(screen.getByText('US equity session (NYSE)')).toBeInTheDocument()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Operational')).toBeInTheDocument()
  })

  it('AccessDenied includes Back to desk and Sign out escape hatches', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ id: 'u-nonadmin', email: 'trader@example.test', fullName: 'Trader', role: 'USER', emailVerifiedAt: '2026-12-20T12:00:00Z', onboardingCompletedAt: '2026-12-20T12:05:00Z', welcomeDismissedAt: '2026-12-20T12:10:00Z' }] })
    renderAt('/admin')
    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to desk' })).toHaveAttribute('href', '/schedule')
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
  })

  it('LoginPage auto-focuses the 2FA verification code input', async () => {
    mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
      'POST /api/auth/login': () => [{ requiresTwoFactor: true, challengeToken: 'tok-123' }],
    })
    renderAt('/login')
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'trader@example.test' } })
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'supersecret123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    const codeInput = await screen.findByLabelText('Verification code')
    await waitFor(() => expect(codeInput).toHaveFocus())
  })

  it('PublicLayout mobile menu restores focus to Menu toggle on Escape', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401] })
    renderAt('/')
    const toggle = await screen.findByRole('button', { name: 'Menu' })
    fireEvent.click(toggle)
    expect(screen.getByRole('navigation', { name: 'Mobile navigation' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('navigation', { name: 'Mobile navigation' })).toBeNull()
    expect(toggle).toHaveFocus()
  })
})
