import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AdminDashboard from '../AdminDashboard'
import * as adminClient from '../../../api/adminClient'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../app/AuthProvider', () => ({
  useAuth: () => ({ user: { id: 'usr_adm', email: 'admin@tradeloom.com', fullName: 'Admin', role: 'admin' }, sessionLoading: false }),
}))

const bot = (o) => ({
  templateId: 'tmpl_x', botType: 'rule_based', userId: 'usr_platform_x', enabled: true, state: 'active', stateReason: null,
  startedAt: '2026-11-29T03:00:00Z', portfolio: { cash: 10000 }, lastEvaluation: null, lastError: null, lastFill: null,
  recentExecutions: [], pendingOrders: 0, fillCount: 0, realizedPnl: 0, openPositions: {}, ...o,
})
const fleet = (overrides = {}) => ({
  total: 3,
  counts: { blocked: 1, waiting: 1, paused: 1 },
  emergencyStop: { active: false, accounts: 7, accountsStopped: 0 },
  aiSpend: { period: '2026-11', providerConfigured: false, paidCallsEnabled: false, flagshipEnabled: false,
    flagship: { budgetCents: null, spentCents: 0 }, momentum: { cyclesLast30Days: 1, estimatedUsdLast30Days: 0.0005 } },
  bots: [
    bot({ botId: 'bot_platform_spy_trend_filter', name: 'Trend hold (TradeLoom paper)', state: 'waiting', stateReason: 'trend_filter_regime_mismatch' }),
    bot({ botId: 'bot_platform_momentum_buy', name: 'Price trigger (TradeLoom paper)', state: 'blocked', stateReason: 'execution_moderate',
      recentExecutions: [{ id: 'e1', direction: 'buy', quantity: 1, ticker: 'SPY', simSession: '2026-11-27', status: 'refused', refusalReason: 'execution_moderate' }] }),
    bot({ botId: 'bot_platform_loss_guard', name: 'Buy with a stop (TradeLoom paper)', enabled: false, state: 'paused' }),
  ],
  ...overrides,
})

function renderFleet() {
  return render(
    <MemoryRouter initialEntries={['/admin/fleet']}>
      <Routes><Route path="/admin/*" element={<AdminDashboard />} /></Routes>
    </MemoryRouter>
  )
}

describe('Admin Fleet page', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(adminClient, 'fetchAdminOverview').mockResolvedValue({ emergencyStop: { active: false } })
    vi.spyOn(adminClient, 'fetchAdminBrokerFleetStatus').mockResolvedValue(null)
  })

  it('lists every platform bot by severity with state, reason and AI spend', async () => {
    vi.spyOn(adminClient, 'fetchAdminPlatformFleet').mockResolvedValue({ success: true, data: fleet() })
    renderFleet()
    await waitFor(() => expect(screen.getByTestId('admin-fleet-page')).toBeInTheDocument())
    const rows = screen.getAllByTestId(/^fleet-row-/).map((r) => r.getAttribute('data-testid'))
    expect(rows).toEqual(['fleet-row-bot_platform_momentum_buy', 'fleet-row-bot_platform_loss_guard', 'fleet-row-bot_platform_spy_trend_filter'])
    const blocked = screen.getByTestId('fleet-row-bot_platform_momentum_buy')
    expect(within(blocked).getByText('Blocked by risk')).toBeInTheDocument()
    expect(within(blocked).getByText('execution_moderate')).toBeInTheDocument()
    expect(within(screen.getByTestId('admin-fleet-ai-spend')).getByText(/AI Momentum ≈ \$0\.0005/)).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Admin workspaces' })).getByRole('link', { name: /Fleet/ })).toBeInTheDocument()
  })

  it('expands a bot to show its recent orders and refusal reasons', async () => {
    vi.spyOn(adminClient, 'fetchAdminPlatformFleet').mockResolvedValue({ data: fleet() })
    renderFleet()
    fireEvent.click(await screen.findByRole('button', { name: 'Price trigger (TradeLoom paper)' }))
    expect(screen.getByText('buy 1 SPY')).toBeInTheDocument()
    expect(screen.getByText('refused')).toBeInTheDocument()
  })

  it('pauses the whole fleet after confirmation, and disables resume during an emergency stop', async () => {
    vi.spyOn(adminClient, 'fetchAdminPlatformFleet').mockResolvedValue({ data: fleet({ emergencyStop: { active: true, accounts: 7, accountsStopped: 7, reason: 'drill' } }) })
    const pause = vi.spyOn(adminClient, 'pauseAdminPlatformFleet').mockResolvedValue({ data: { changed: 2 } })
    renderFleet()
    await screen.findByText(/Emergency stop active on 7 of 7 platform accounts/)
    expect(screen.getByRole('button', { name: 'Resume all' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Pause all' }))
    const dialog = await screen.findByRole('dialog', { name: 'Pause all platform bots' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pause all' }))
    await waitFor(() => expect(pause).toHaveBeenCalled())
  })
})
