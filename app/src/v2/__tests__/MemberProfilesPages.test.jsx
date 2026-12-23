import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../auth.jsx'
import { ShellAuthProvider } from '../../shell/shellAuth.jsx'
import { resetSessionCache } from '../../api/profileClient.js'
import { MemberProfilePage } from '../../pages/MemberProfilePage.jsx'
import { SettingsAccountPage } from '../../pages/SettingsAccountPage.jsx'

const VIEWER = {
  id: 'u_bob',
  email: 'bob@example.test',
  fullName: 'Bob',
  emailVerifiedAt: '2026-12-01T00:00:00Z',
  onboardingCompletedAt: '2026-12-01T00:00:00Z',
}

const PUBLIC_PROFILE = {
  handle: 'alex_day',
  displayName: 'Alex',
  headline: 'Morning breakout setups.',
  philosophy: 'Two trades max.',
  methodologyTags: ['orb'],
  visibility: 'public',
  isOwner: false,
  isFollowing: false,
  followerCount: 3,
  verification: {
    tier: 'paper_verified',
    provider: 'alpaca',
    environment: 'alpaca_paper',
    label: 'Paper broker-synced · Alpaca Paper',
    verifiedTrades: 2,
    totalClosedTrades: 3,
  },
  stats: {
    period: '30d',
    trades: 3,
    processScore: { pct: 100, cleanDays: 3 },
    streak: { current: 3, longest: 3 },
    avgR: 0.75,
  },
  capabilities: {
    showClosedRecaps: true,
    recapDelayMode: 'next_session',
    showDollarPnl: false,
  },
}

function mockFetch(handlers) {
  const calls = []
  globalThis.fetch = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init.method ?? 'GET'
    const key = `${method} ${url.pathname}`
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ key, body, search: url.search })
    const res = handlers[key]
    if (res) {
      const [payload, status = 200] = typeof res === 'function' ? res(body, url) : res
      return { ok: status < 400, status, statusText: '', json: async () => payload }
    }
    return { ok: false, status: 404, statusText: 'Not Found', json: async () => ({ error: { code: 'NOT_FOUND', message: 'not found' } }) }
  })
  return calls
}

beforeEach(() => resetSessionCache())
afterEach(() => {
  resetSessionCache()
  vi.restoreAllMocks()
})

describe('MemberProfilePage (/profiles/:handle)', () => {
  it('renders MemberProfileCard with paper badge, closed recaps, redacted $, and toggles follow/unfollow', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': [VIEWER],
      'GET /api/v2/profiles/alex_day': [{ data: PUBLIC_PROFILE }],
      'GET /api/v2/profiles/alex_day/recaps': [{
        data: {
          enabled: true,
          items: [{
            id: 'r1',
            session: '2026-12-18',
            symbol: 'NVDA',
            setupId: 'orb',
            closed: true,
            processState: 'clean',
            rMultiple: 1.5,
            fillSource: 'broker',
            verificationTier: 'paper_verified',
          }],
        },
      }],
      'POST /api/v2/profiles/alex_day/follow': [{ data: { following: true, followerCount: 4 } }],
      'DELETE /api/v2/profiles/alex_day/follow': [{ data: { following: false, followerCount: 3 } }],
    })

    render(
      <AuthProvider>
        <ShellAuthProvider>
          <MemoryRouter initialEntries={['/profiles/alex_day']}>
            <Routes>
              <Route path="/profiles/:handle" element={<MemberProfilePage />} />
            </Routes>
          </MemoryRouter>
        </ShellAuthProvider>
      </AuthProvider>,
    )

    expect(await screen.findByText('Alex')).toBeInTheDocument()
    await waitFor(() => expect(calls.some((c) => c.key === 'GET /api/auth/me')).toBe(true))
    expect(screen.getByTestId('broker-verified-badge')).toHaveTextContent('Paper broker-synced · Alpaca Paper')
    expect(screen.queryByTestId('stat-realized-pnl')).toBeNull()
    expect(screen.getByText('NVDA')).toBeInTheDocument()
    expect(screen.getByText('+1.50R')).toBeInTheDocument()

    fireEvent.click(await screen.findByRole('button', { name: 'Follow' }))
    expect(await screen.findByRole('button', { name: 'Following' })).toBeInTheDocument()
    expect(screen.getByText('4 followers')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Following' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Follow' })).toBeInTheDocument())
    expect(calls.some((c) => c.key === 'POST /api/v2/profiles/alex_day/follow')).toBe(true)
    expect(calls.some((c) => c.key === 'DELETE /api/v2/profiles/alex_day/follow')).toBe(true)
  })

  it('shows a calm not-found state for private or missing profiles', async () => {
    mockFetch({
      'GET /api/auth/me': [null, 401],
      'GET /api/v2/profiles/secret_trader': [{ error: { code: 'PROFILE_NOT_FOUND', message: 'Profile not found' } }, 404],
    })

    render(
      <ShellAuthProvider>
        <MemoryRouter initialEntries={['/profiles/secret_trader']}>
          <Routes>
            <Route path="/profiles/:handle" element={<MemberProfilePage />} />
          </Routes>
        </MemoryRouter>
      </ShellAuthProvider>,
    )

    expect(await screen.findByText('Profile not found')).toBeInTheDocument()
    expect(screen.getByText(/doesn’t exist or is kept private/i)).toBeInTheDocument()
  })
})

describe('MemberProfileSettingsSection inside SettingsAccountPage', () => {
  it('loads member profile privacy panel, toggles process score, and saves to /api/v2/profiles/me/privacy', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': [VIEWER],
      'GET /api/account/2fa': [{ data: { enabled: false } }],
      'GET /api/account/sessions': [{ data: { sessions: [] } }],
      'GET /api/v2/profiles/me': [{
        data: {
          profile: { handle: 'bob_trades', displayName: 'Bob', visibility: 'private' },
          privacy: {
            showDollarPnl: false,
            showProcessScore: false,
            showRuleStreak: false,
            showRMultiples: false,
            showClosedRecaps: false,
            recapDelayMode: 'next_session',
            showBrokerVerified: true,
          },
          verification: { tier: 'none' },
        },
      }],
      'PUT /api/v2/profiles/me/privacy': (body) => [{ data: { privacy: body } }],
    })

    render(
      <ShellAuthProvider>
        <MemoryRouter initialEntries={['/settings/account']}>
          <SettingsAccountPage />
        </MemoryRouter>
      </ShellAuthProvider>,
    )

    expect(await screen.findByText('@bob_trades')).toBeInTheDocument()
    const scoreBox = screen.getByRole('checkbox', { name: /Process score/i })
    expect(scoreBox).not.toBeChecked()
    fireEvent.click(scoreBox)
    fireEvent.click(screen.getByRole('button', { name: 'Save privacy settings' }))

    expect(await screen.findByText('Privacy settings saved.')).toBeInTheDocument()
    const putCall = calls.find((c) => c.key === 'PUT /api/v2/profiles/me/privacy')
    expect(putCall?.body).toMatchObject({ showProcessScore: true, showDollarPnl: false })
  })

  it('shows profile creation form when profile is null and posts to /api/v2/profiles/me', async () => {
    const calls = mockFetch({
      'GET /api/auth/me': [VIEWER],
      'GET /api/account/2fa': [{ data: { enabled: false } }],
      'GET /api/account/sessions': [{ data: { sessions: [] } }],
      'GET /api/v2/profiles/me': [{ data: { profile: null, privacy: {}, verification: { tier: 'none' } } }],
      'POST /api/v2/profiles/me': (body) => [{ data: { profile: { ...body, visibility: 'private' }, privacy: { showDollarPnl: false, showProcessScore: false, showRuleStreak: false, showRMultiples: false, showClosedRecaps: false, recapDelayMode: 'next_session', showBrokerVerified: true } } }, 201],
    })

    render(
      <ShellAuthProvider>
        <MemoryRouter initialEntries={['/settings/account']}>
          <SettingsAccountPage />
        </MemoryRouter>
      </ShellAuthProvider>,
    )

    fireEvent.change(await screen.findByLabelText('Handle'), { target: { value: 'bob_new' } })
    fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Bob New' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create member profile' }))

    expect(await screen.findByText('@bob_new')).toBeInTheDocument()
    expect(calls.find((c) => c.key === 'POST /api/v2/profiles/me')?.body).toMatchObject({
      handle: 'bob_new',
      displayName: 'Bob New',
    })
  })
})
