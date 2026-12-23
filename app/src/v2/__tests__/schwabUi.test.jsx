import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TopBar } from '../TopBar.jsx'
import { brokerPill } from '../brokerSync.js'
import { SettingsConnectionsPage } from '../../pages/SettingsConnectionsPage.jsx'

const mockListConnections = vi.fn()
const mockStartConnectionOAuth = vi.fn()
const mockSyncConnectionNow = vi.fn()
const mockRevokeConnection = vi.fn()
const mockConnectAlpacaKeys = vi.fn()

vi.mock('../../api/shellClient.js', () => ({
  listConnections: (...args) => mockListConnections(...args),
  startConnectionOAuth: (...args) => mockStartConnectionOAuth(...args),
  syncConnectionNow: (...args) => mockSyncConnectionNow(...args),
  revokeConnection: (...args) => mockRevokeConnection(...args),
  connectAlpacaKeys: (...args) => mockConnectAlpacaKeys(...args),
}))

vi.mock('../../shell/shellAuthContext.js', () => ({
  useShellAuth: () => ({ user: { id: 'u1', email: 'u1@example.test', role: 'user' }, logout: vi.fn() }),
}))

const BASE_DAY = {
  now: '2026-12-22T15:00:00.000Z',
  marketOpen: false,
  feed: { overall: 'NO_FEED', symbols: [] },
  risk: { lossBudgetLeftCents: 25000, tradesLeft: 3, locked: false },
  broker: { connected: false, positions: [] },
}

describe('Schwab UI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('brokerPill formats Schwab label cleanly', () => {
    const pill = brokerPill({
      connected: true,
      provider: 'schwab',
      syncStatus: 'ok',
      lastSyncedAt: '2026-12-22T14:59:30.000Z',
      positions: [],
    }, new Date('2026-12-22T15:00:00.000Z'))
    expect(pill.text).toBe('Schwab · 30s ago')
  })

  it('TopBar shows pending, ready, and connected Schwab states with Routing disabled', () => {
    const onBrokerRefresh = vi.fn()
    const { rerender } = render(
      <MemoryRouter>
        <TopBar today={{ ...BASE_DAY, broker: { connected: false, positions: [], schwab: { connected: false, configured: false } } }} view="schedule" onView={() => {}} onBrokerRefresh={onBrokerRefresh} />
      </MemoryRouter>,
    )

    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /Closed.*Reminders/ }))
    let drawer = screen.getByRole('region', { name: 'Feed and broker status' })
    expect(drawer).toHaveTextContent('Charles Schwab')
    expect(drawer).toHaveTextContent('Commercial OAuth pending · Routing disabled')
    expect(drawer).toHaveTextContent('Soon')

    rerender(
      <MemoryRouter>
        <TopBar today={{ ...BASE_DAY, broker: { connected: false, positions: [], schwab: { connected: false, configured: true } } }} view="schedule" onView={() => {}} onBrokerRefresh={onBrokerRefresh} />
      </MemoryRouter>,
    )
    drawer = screen.getByRole('region', { name: 'Feed and broker status' })
    const schwabReadyRow = within(drawer).getByText('Charles Schwab').closest('li')
    expect(schwabReadyRow).toHaveTextContent('Read-only fill sync ready · Routing disabled')
    expect(within(schwabReadyRow).getByRole('link', { name: 'Connect' })).toHaveAttribute('href', '/settings/connections')

    rerender(
      <MemoryRouter>
        <TopBar
          today={{
            ...BASE_DAY,
            broker: {
              connected: true,
              provider: 'schwab',
              syncStatus: 'ok',
              lastSyncedAt: '2026-12-22T14:59:30.000Z',
              positions: [],
              schwab: { connected: true, configured: true, reconnectWarning: true, account: { equity: 52300 } },
            },
          }}
          view="schedule"
          onView={() => {}}
          onBrokerRefresh={onBrokerRefresh}
        />
      </MemoryRouter>,
    )
    drawer = screen.getByRole('region', { name: 'Feed and broker status' })
    expect(drawer).toHaveTextContent('Equity $52,300 · Routing disabled')
    expect(drawer).toHaveTextContent('Reconnect')
    expect(within(drawer).getByRole('link', { name: 'Manage' })).toHaveAttribute('href', '/settings/connections')
    expect(drawer).toHaveTextContent('Paper fill sync ready · Routing disabled')
    fireEvent.click(within(drawer).getByRole('button', { name: 'Refresh' }))
    expect(onBrokerRefresh).toHaveBeenCalledTimes(1)
  })

  it('SettingsConnectionsPage shows OAuth callback banners and 48h Schwab reconnect warning', async () => {
    const soon = new Date(Date.now() + 12 * 3600_000).toISOString()
    mockListConnections.mockResolvedValue({
      connections: [
        {
          id: 'bcn_1',
          provider: 'schwab',
          kind: 'sync',
          authMode: 'oauth2',
          status: 'active',
          refreshExpiresAt: soon,
          sync: { status: 'ok', lastSyncedAt: new Date().toISOString(), lastError: null, account: { equity: 45000, buyingPower: 90000 } },
        },
      ],
      providers: [{ id: 'schwab', kind: 'sync', enabled: true }],
      keySync: { alpaca: { enabled: true, environments: ['alpaca_paper'] } },
      health: null,
    })

    const { unmount } = render(
      <MemoryRouter initialEntries={['/settings/connections?schwab=connected']}>
        <SettingsConnectionsPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Schwab connected for read-only fill sync.')).toBeInTheDocument()
    expect(await screen.findByText(/Schwab refresh token expires within 48 hours/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Reconnect' })).toBeInTheDocument()
    expect(screen.getByText(/\$45,000/)).toBeInTheDocument()
    unmount()

    render(
      <MemoryRouter initialEntries={['/settings/connections?schwab=error&reason=invalid_state']}>
        <SettingsConnectionsPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Schwab sign-in session did not match. Please try connecting again.')).toBeInTheDocument()
  })
})
