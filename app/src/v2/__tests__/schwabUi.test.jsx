import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TopBar } from '../TopBar.jsx'
import { brokerPill, formatSchwabAccountShort, syncBadge } from '../brokerSync.js'
import { BrokerBanner } from '../BrokerBanner.jsx'
import { stopOrderTicket } from '../../../../server/src/v2/brokers/guard.js'
import { PlanTradeModal } from '../PlanTradeModal.jsx'
import { DetailsPanel } from '../DetailsPanel.jsx'
import { TradeSection } from '../TradeSection.jsx'
import { SettingsConnectionsPage } from '../../pages/SettingsConnectionsPage.jsx'

const mockListConnections = vi.fn()
const mockStartConnectionOAuth = vi.fn()
const mockSelectConnectionAccount = vi.fn()
const mockSyncConnectionNow = vi.fn()
const mockRevokeConnection = vi.fn()
const mockConnectAlpacaKeys = vi.fn()

vi.mock('../../api/shellClient.js', () => ({
  listConnections: (...args) => mockListConnections(...args),
  startConnectionOAuth: (...args) => mockStartConnectionOAuth(...args),
  selectConnectionAccount: (...args) => mockSelectConnectionAccount(...args),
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

  it('brokerPill and syncBadge distinguish Schwab from Alpaca', () => {
    const pill = brokerPill({
      connected: true,
      provider: 'schwab',
      syncStatus: 'ok',
      lastSyncedAt: '2026-12-22T14:59:30.000Z',
      positions: [],
    }, new Date('2026-12-22T15:00:00.000Z'))
    expect(pill.text).toBe('Schwab · 30s ago')
    expect(formatSchwabAccountShort('Margin · ••••1234')).toBe('Margin ••••1234')
    expect(brokerPill({
      connected: true,
      provider: 'schwab',
      accountLabel: 'Margin · ••••1234',
      syncStatus: 'ok',
      lastSyncedAt: '2026-12-22T14:59:30.000Z',
      positions: [],
    }, new Date('2026-12-22T15:00:00.000Z')).text).toBe('Schwab · Margin ••••1234 · 30s ago')
    expect(brokerPill({
      connected: true,
      provider: 'schwab',
      accountLabel: 'Roth IRA · ••••5678',
      syncStatus: 'ok',
      lastSyncedAt: '2026-12-22T14:59:30.000Z',
      positions: [],
    }, new Date('2026-12-22T15:00:00.000Z')).text).toBe('Schwab · Roth IRA ••••5678 · 30s ago')
    expect(syncBadge({ fills: [{ source: 'broker', brokerProvider: 'schwab' }] }).text).toBe('Confirmed · Schwab')
    expect(syncBadge({ fills: [{ source: 'broker', brokerProvider: 'alpaca' }] }).text).toBe('Confirmed · Alpaca')
    expect(syncBadge({ fills: [{ source: 'broker' }] }).text).toBe('Confirmed · Alpaca')
  })

  it('PlanTradeModal checks provider === alpaca and DetailsPanel removes false disclaimer when connected', () => {
    const schwabDay = {
      ...BASE_DAY,
      today: '2026-12-22',
      session: '2026-12-22',
      watchlist: ['NVDA'],
      calendar: { openAt: '2026-12-22T14:30:00.000Z', closeAt: '2026-12-22T21:00:00.000Z' },
      events: [],
      plan: { predictions: [] },
      broker: {
        connected: true,
        provider: 'schwab',
        positions: [],
        alpaca: { connected: false },
        schwab: { connected: true, configured: true },
      },
    }
    const { unmount } = render(
      <MemoryRouter>
        <PlanTradeModal day={schwabDay} session="2026-12-22" onSchedule={vi.fn()} onSaveDraft={vi.fn()} onClose={vi.fn()} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('radio', { name: /Route to Schwab/ })).toBeDisabled()
    expect(screen.getByText(/Connect paper sync/)).toBeInTheDocument()
    expect(screen.getByText(/Fill sync connected/)).toBeInTheDocument()
    unmount()

    render(
      <MemoryRouter>
        <DetailsPanel
          selected={{ id: 'report:day', kind: 'report' }}
          day={schwabDay}
          today={schwabDay}
          onSelect={() => {}}
          onClose={() => {}}
          actions={{}}
        />
      </MemoryRouter>,
    )
    expect(screen.queryByText(/does not connect to your brokerage account/i)).toBeNull()
    expect(screen.getByText(/confirmed brokerage activity/i)).toBeInTheDocument()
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
    expect(schwabReadyRow).toHaveTextContent('Read-only broker confirmation ready · Routing disabled')
    expect(within(schwabReadyRow).getByRole('link', { name: 'Connect' })).toHaveAttribute('href', '/settings/connections')

    rerender(
      <MemoryRouter>
        <TopBar
          today={{
            ...BASE_DAY,
            broker: {
              connected: true,
              provider: 'schwab',
              accountLabel: 'Margin · ••••1234',
              syncStatus: 'ok',
              lastSyncedAt: '2026-12-22T14:59:30.000Z',
              positions: [],
              schwab: { connected: true, configured: true, accountLabel: 'Margin · ••••1234', reconnectWarning: true, account: { equity: 52300 } },
            },
          }}
          view="schedule"
          onView={() => {}}
          onBrokerRefresh={onBrokerRefresh}
        />
      </MemoryRouter>,
    )
    expect(within(screen.getByRole('banner')).getByRole('button', { name: /Schwab · Margin ••••1234/ })).toBeInTheDocument()
    drawer = screen.getByRole('region', { name: 'Feed and broker status' })
    expect(within(drawer).getByText('Charles Schwab').closest('li')).toHaveTextContent('Margin · ••••1234')
    expect(drawer).toHaveTextContent('Account value $52,300 · Routing disabled')
    expect(drawer).toHaveTextContent('Reconnect')
    expect(within(drawer).getByRole('link', { name: 'Manage' })).toHaveAttribute('href', '/settings/connections')
    expect(drawer).toHaveTextContent('Paper practice confirmation ready · Routing disabled')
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

  it('SettingsConnectionsPage puts Schwab & Alpaca first, tucks Coming later, and supports multi-account picker', async () => {
    mockListConnections.mockResolvedValue({
      connections: [
        {
          id: 'bcn_multi',
          provider: 'schwab',
          kind: 'sync',
          authMode: 'oauth2',
          status: 'active',
          needsAccountSelection: true,
          accountHash: null,
          accountLabel: null,
          accounts: [
            { hashValue: 'HASH_MAIN', masked: '••••3334', accountType: 'MARGIN', label: 'Margin · ••••3334' },
            { hashValue: 'HASH_ROTH', masked: '••••7778', accountType: 'ROTH_IRA', label: 'Roth IRA · ••••7778' },
          ],
          sync: { status: 'pending_account', lastSyncedAt: null, lastError: null, account: null },
        },
      ],
      providers: [{ id: 'schwab', kind: 'sync', enabled: true }],
      keySync: { alpaca: { enabled: true, environments: ['alpaca_paper'] } },
      health: null,
    })
    mockSelectConnectionAccount.mockResolvedValue({
      connections: [
        {
          id: 'bcn_multi',
          provider: 'schwab',
          kind: 'sync',
          authMode: 'oauth2',
          status: 'active',
          needsAccountSelection: false,
          accountHash: 'HASH_ROTH',
          accountLabel: 'Roth IRA · ••••7778',
          accounts: [
            { hashValue: 'HASH_MAIN', masked: '••••3334', accountType: 'MARGIN', label: 'Margin · ••••3334' },
            { hashValue: 'HASH_ROTH', masked: '••••7778', accountType: 'ROTH_IRA', label: 'Roth IRA · ••••7778' },
          ],
          sync: { status: 'idle', lastSyncedAt: null, lastError: null, account: { equity: 18000, buyingPower: 18000 } },
        },
      ],
      providers: [{ id: 'schwab', kind: 'sync', enabled: true }],
      keySync: { alpaca: { enabled: true, environments: ['alpaca_paper'] } },
      health: null,
    })

    render(
      <MemoryRouter initialEntries={['/settings/connections?schwab=select_account&connectionId=bcn_multi']}>
        <SettingsConnectionsPage />
      </MemoryRouter>,
    )
    expect(await screen.findByText('Schwab authorized — pick which trading account CadenceDesk should sync.')).toBeInTheDocument()
    const picker = screen.getByRole('form', { name: 'Choose Schwab account' })
    fireEvent.click(within(picker).getByRole('radio', { name: 'Roth IRA · ••••7778' }))
    fireEvent.click(within(picker).getByRole('button', { name: 'Use selected account' }))
    expect(mockSelectConnectionAccount).toHaveBeenCalledWith('bcn_multi', 'HASH_ROTH')
    expect(await screen.findByText('Schwab syncing Roth IRA · ••••7778.')).toBeInTheDocument()

    // Coming later disclosure starts collapsed
    const disclosure = screen.getByText(/Coming later/i).closest('details')
    expect(disclosure).not.toHaveAttribute('open')
    expect(within(disclosure).getByText('Tradier Partner OAuth')).toBeInTheDocument()
    expect(within(disclosure).getByText('SnapTrade (20+ retail brokers)')).toBeInTheDocument()
  })

  it('shows Paper isolation copy in TopBar and TradeSection when Schwab Live is active', () => {
    const dualDay = {
      ...BASE_DAY,
      today: '2026-12-22',
      session: '2026-12-22',
      broker: {
        connected: true,
        provider: 'schwab',
        paperRiskIsolated: true,
        positions: [],
        alpaca: { connected: true, account: { equity: 25000 } },
        schwab: { connected: true, configured: true, account: { equity: 72000 } },
      },
    }
    const { unmount } = render(
      <MemoryRouter>
        <TopBar today={dualDay} view="schedule" onView={() => {}} />
      </MemoryRouter>,
    )
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: /Closed.*Schwab/ }))
    const drawer = screen.getByRole('region', { name: 'Feed and broker status' })
    expect(drawer).toHaveTextContent('Paper practice isolated from real-money limits · Routing disabled')
    unmount()

    render(
      <MemoryRouter>
        <TradeSection
          event={{
            id: 'e_paper',
            symbol: 'SPY',
            kind: 'trade',
            state: 'done',
            current: { id: 'v1', version: 1, entryPrice: 500, stopPrice: 495, goalPrice: 510, sizedQty: 20 },
            fills: [
              { id: 'f1', side: 'buy', price: 500, qty: 20, filledAt: '2026-12-22T14:40:00Z', source: 'broker', brokerProvider: 'alpaca', paperIsolated: true },
            ],
          }}
          input={{ symbol: 'SPY', entry: 500, stop: 495, goal: 510, qty: 20 }}
          day={dualDay}
          actions={{}}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('Paper test fill — excluded from your live daily loss limit and trade count.')).toBeInTheDocument()
  })

  it('BrokerBanner renders 1-click Copy stop order ticket for thinkorswim/Schwab and handles partial & short positions', () => {
    expect(stopOrderTicket({ symbol: 'NVDA', qty: 50, planStop: 139, protection: 'none' }))
      .toBe('SELL 50 NVDA @ $139.00 STOP DAY')
    expect(stopOrderTicket({ symbol: 'NVDA', qty: 50, coveredQty: 20, planStop: 139, protection: 'partial' }))
      .toBe('SELL 30 NVDA @ $139.00 STOP DAY')
    expect(stopOrderTicket({ symbol: 'TSLA', qty: -25, short: true, planStop: 410, protection: 'none' }))
      .toBe('BUY TO COVER 25 TSLA @ $410.00 STOP DAY')
    expect(stopOrderTicket({ symbol: 'AAPL', qty: 10, protection: 'none' }))
      .toBe('SELL 10 AAPL STOP DAY')

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

    const { rerender } = render(
      <BrokerBanner
        position={{
          id: 'bp_1',
          provider: 'schwab',
          symbol: 'NVDA',
          qty: 50,
          coveredQty: 0,
          protection: 'none',
          planStop: 139,
          banner: 'No stop order at your broker for 50 NVDA shares.',
        }}
        actions={{ mentalStop: vi.fn() }}
      />,
    )
    expect(screen.getByText(/thinkorswim \/ Schwab/i)).toBeInTheDocument()
    expect(screen.getByText('SELL 50 NVDA @ $139.00 STOP DAY')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Copy stop order' }))
    expect(writeText).toHaveBeenCalledWith('SELL 50 NVDA @ $139.00 STOP DAY')

    rerender(
      <BrokerBanner
        position={{
          id: 'bp_1',
          provider: 'schwab',
          symbol: 'NVDA',
          qty: 50,
          protection: 'none',
          planStop: 139,
          mentalStopAt: '2026-12-22T15:10:00Z',
          banner: 'Mental stop noted for 50 NVDA shares.',
        }}
        actions={{ mentalStop: vi.fn() }}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Copy stop order' })).toBeNull()
  })
})
