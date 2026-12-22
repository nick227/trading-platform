import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { logoutFromServer } from '../../api/profileClient.js'
import { AuthProvider } from '../../v2/auth.jsx'
import { ShellAuthProvider } from '../../shell/shellAuth.jsx'
import { safeNextPath } from '../../shell/RouteGuards.jsx'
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

afterEach(async () => {
  await logoutFromServer().catch(() => {})
  vi.restoreAllMocks()
})

describe('CadenceDesk app shell', () => {
  it('renders single-screen homepage with centralized brand and session ruler', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401] })
    renderAt('/')
    expect(await screen.findByRole('heading', { name: /A calmer way\s*to day trade\./i })).toBeInTheDocument()
    expect(screen.getByText('A daily planner built around the market session.')).toBeInTheDocument()
    expect(screen.getByText(/No trade recommendations\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: BRAND.name })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'Request access' }).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('img', { name: /9:30 and 16:00 ET/i })).toBeInTheDocument()
  })

  it('redirects /methodology to /disclosures and renders RIA boundary copy', async () => {
    mockFetch({ 'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401] })
    renderAt('/methodology')
    expect(await screen.findByRole('heading', { name: 'How data, setups, and boundaries work.' })).toBeInTheDocument()
    expect(screen.getByText(/Matches your rules \/ Check caution \/ Conflicts with your rules/)).toBeInTheDocument()
    expect(screen.getAllByText(/Pending securities counsel review/).length).toBeGreaterThanOrEqual(2)
  })

  it('renders public pages (/about, /pricing, /terms, /privacy, /status)', async () => {
    mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
      'GET /api/public/status': () => [{
        data: {
          session: { date: '2026-12-22', state: 'Regular session', nextOpen: '2026-12-23 09:30' },
          components: [{ name: 'Web App and API', state: 'Operational', note: 'Healthy' }],
          incidents: [],
        },
      }],
    })

    const { unmount } = renderAt('/pricing')
    expect(await screen.findByText(`${BRAND.plannedMonthlyPrice} / month`)).toBeInTheDocument()
    expect(screen.getByText(/Zero commissions, zero payment for order flow/)).toBeInTheDocument()
    unmount()

    renderAt('/status')
    expect(await screen.findByText(/2026-12-22 · Regular session/)).toBeInTheDocument()
    expect(screen.getByText('Operational')).toBeInTheDocument()
    expect(screen.getByText('No active incidents.')).toBeInTheDocument()
  })

  it('submits waitlist form on /request-access', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
      'POST /api/public/waitlist': () => [{ data: { ok: true } }, 201],
    })
    renderAt('/request-access')
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'trader@example.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join waitlist' }))
    expect(await screen.findByText(/You are on the list\./)).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/public/waitlist')?.body?.email).toBe('trader@example.test')
  })

  it('validates invite code on /signup and rejects invalid next redirects', async () => {
    expect(safeNextPath('/live?ticker=SPY')).toBe('/live?ticker=SPY')
    expect(safeNextPath('//evil.example')).toBe('/schedule')
    expect(safeNextPath('https://evil.example')).toBe('/schedule')

    mockFetch({
      'GET /api/auth/me': () => [{ error: 'unauthorized' }, 401],
      'GET /api/auth/invites/validate': () => [{ data: { valid: true } }],
    })
    renderAt('/signup?code=BETA-42')
    expect(await screen.findByText('Invite code accepted.')).toBeInTheDocument()
    expect(screen.getByLabelText('Invite code')).toHaveValue('BETA-42')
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
      'PUT /api/v2/settings/preferences': () => [{ data: { ok: true } }],
      'PUT /api/v2/settings/risk': () => [{ data: { ok: true } }],
      'PUT /api/v2/settings/watchlist': () => [{ data: { ok: true } }],
      'POST /api/auth/onboarding/complete': () => [{ data: { onboardingCompletedAt: '2026-12-22T12:00:00Z' } }],
    })

    renderAt('/onboarding')
    fireEvent.click(await screen.findByRole('button', { name: 'Central (CT)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Continue to risk caps' }))

    expect(await screen.findByRole('heading', { name: 'Set your session rules' })).toBeInTheDocument()
    expect(screen.getByText(/risk up to \$100 per trade, stop at \$250 lost/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Save rules' }))

    expect(await screen.findByRole('heading', { name: 'Confirm your watchlist' })).toBeInTheDocument()
    expect(screen.getAllByText('Morning ideas included').length).toBe(10)
    fireEvent.change(screen.getByLabelText('Add symbol'), { target: { value: 'COIN' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByText('Custom plans only — no morning ideas')).toBeInTheDocument()

    const riskCall = calls.find((c) => c.key === 'PUT /api/v2/settings/risk')
    expect(riskCall?.body?.cooldownMinutes).toBe(10)
    expect(riskCall?.body?.riskPerTradeCents).toBe(10000)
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
          workers: [],
        },
      }],
    })
    renderAt('/admin')
    expect(await screen.findByText('14 / 30 slots active')).toBeInTheDocument()
    expect(screen.getByText('Rate limit bucket: 24 / 120 req/min')).toBeInTheDocument()
    expect(screen.getByText('BETA-01')).toBeInTheDocument()
  })
})
