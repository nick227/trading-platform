import { describe, it, expect, vi } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { MemberProfileCard } from '../components/MemberProfileCard.jsx'
import { MemberProfilePrivacyPanel } from '../components/MemberProfilePrivacyPanel.jsx'

const BASE_PROFILE = {
  handle: 'alex_day',
  displayName: 'Alex',
  headline: 'Morning breakout setups, fixed risk.',
  philosophy: 'Two trades max before noon CT.',
  methodologyTags: ['orb', 'reclaim'],
  visibility: 'public',
  isOwner: false,
  isFollowing: false,
  followerCount: 14,
  accountSizeCents: 2500000, // $25,000 — must NEVER render publicly
  verification: {
    tier: 'paper_verified',
    label: 'Paper broker-synced · Alpaca Paper',
    verifiedTrades: 14,
    totalClosedTrades: 18,
  },
  stats: {
    period: '30d',
    trades: 18,
    realizedPnlCents: 145000, // +$1,450 — hidden unless showDollarPnl: true
    processScore: { pct: 83.33, cleanDays: 10 },
    streak: { current: 4, longest: 7 },
    avgR: 0.42,
  },
  capabilities: {
    showClosedRecaps: true,
    recapDelayMode: 'next_session',
  },
}

const SAMPLE_RECAPS = [
  {
    id: 'r1',
    session: '2026-12-18',
    symbol: 'NVDA',
    setupId: 'orb',
    closed: true,
    openQty: 0,
    sell: 138.4,
    qty: 200, // share count — must NEVER render
    processState: 'clean',
    rMultiple: 1.2,
    pnlCents: 45000, // +$450 — hidden unless showDollarPnl: true
    tiltTaxCents: 12000, // $120 — hidden unless showDollarPnl: true
    fillSource: 'broker',
    verificationTier: 'paper_verified',
    note: 'Held plan into target.',
  },
  {
    id: 'r2',
    session: '2026-12-22',
    symbol: 'TSLA',
    setupId: 'pd_reclaim',
    closed: false,
    openQty: 0,
    sell: null,
    processState: 'clean',
    rMultiple: 0.5,
  },
  {
    id: 'r3',
    session: '2026-12-22',
    symbol: 'AMD',
    setupId: 'vwap_reclaim',
    closed: true,
    openQty: 50,
    sell: 122.1,
    processState: 'minor_slip',
    rMultiple: -0.2,
  },
  {
    id: 'r4',
    session: '2026-12-22',
    symbol: 'META',
    setupId: 'orb',
    state: 'watching',
    closed: false,
    processState: 'clean',
  },
]

describe('MemberProfileCard', () => {
  it('redacts raw $ P&L, Tilt Tax, account size, and share quantities by default', () => {
    const { container, rerender } = render(
      <MemberProfileCard profile={BASE_PROFILE} recaps={SAMPLE_RECAPS} />,
    )
    expect(container.textContent).not.toContain('$1,450')
    expect(container.textContent).not.toContain('$450')
    expect(container.textContent).not.toContain('$120')
    expect(container.textContent).not.toContain('$25,000')
    expect(container.textContent).not.toContain('200')
    expect(screen.queryByTestId('stat-realized-pnl')).toBeNull()

    rerender(
      <MemberProfileCard
        profile={BASE_PROFILE}
        privacy={{ showDollarPnl: true, showClosedRecaps: true, showRMultiples: true }}
        recaps={SAMPLE_RECAPS}
      />,
    )
    expect(screen.getByTestId('stat-realized-pnl')).toHaveTextContent('+$1,450')
    expect(container.textContent).toContain('+$450')
    expect(container.textContent).toContain('$120 Tilt Tax')
    // Account size and share counts stay permanently hidden even when showDollarPnl is opted in.
    expect(container.textContent).not.toContain('$25,000')
    expect(container.textContent).not.toContain('200')
  })

  it('renders all 3 Broker-Verified badge states honestly and respects showBrokerVerified opt-out', () => {
    const { rerender } = render(
      <MemberProfileCard
        profile={{ ...BASE_PROFILE, verification: { tier: 'none' } }}
      />,
    )
    expect(screen.queryByTestId('broker-verified-badge')).toBeNull()

    rerender(<MemberProfileCard profile={BASE_PROFILE} />)
    const paperBadge = screen.getByTestId('broker-verified-badge')
    expect(paperBadge).toHaveAttribute('data-tier', 'paper_verified')
    expect(paperBadge).toHaveTextContent('Paper broker-synced · Alpaca Paper')
    expect(paperBadge).toHaveTextContent('(14/18 closed trades)')
    expect(paperBadge.textContent).not.toMatch(/Live Verified/i)

    rerender(
      <MemberProfileCard
        profile={{
          ...BASE_PROFILE,
          verification: {
            tier: 'live_verified',
            label: 'Broker-verified · Live',
            verifiedTrades: 20,
            totalClosedTrades: 20,
          },
        }}
      />,
    )
    const liveBadge = screen.getByTestId('broker-verified-badge')
    expect(liveBadge).toHaveAttribute('data-tier', 'live_verified')
    expect(liveBadge).toHaveTextContent('Broker-verified · Live')
    expect(liveBadge).toHaveTextContent('(20/20 closed trades)')

    rerender(
      <MemberProfileCard
        profile={BASE_PROFILE}
        privacy={{ showBrokerVerified: false }}
      />,
    )
    expect(screen.queryByTestId('broker-verified-badge')).toBeNull()
  })

  it('renders opt-in process score, rule streak, and avg R only when enabled', () => {
    const { rerender } = render(
      <MemberProfileCard
        profile={BASE_PROFILE}
        privacy={{ showProcessScore: true, showRuleStreak: true, showRMultiples: true }}
      />,
    )
    expect(screen.getByText('83%')).toBeInTheDocument()
    expect(screen.getByText('4 sessions')).toBeInTheDocument()
    expect(screen.getByText('+0.42R')).toBeInTheDocument()

    rerender(
      <MemberProfileCard
        profile={BASE_PROFILE}
        privacy={{
          showProcessScore: false,
          showRuleStreak: false,
          showRMultiples: false,
          showDollarPnl: false,
        }}
      />,
    )
    expect(screen.queryByText('83%')).toBeNull()
    expect(screen.queryByText('4 sessions')).toBeNull()
    expect(screen.queryByText('+0.42R')).toBeNull()
    expect(screen.getByText('Metrics are kept private by this trader.')).toBeInTheDocument()
  })

  it('filters out open, partial-open, and watching blocks and hides recaps when opted out', () => {
    const { rerender } = render(
      <MemberProfileCard
        profile={BASE_PROFILE}
        privacy={{ showClosedRecaps: true, showRMultiples: true }}
        recaps={SAMPLE_RECAPS}
      />,
    )
    const table = screen.getByTestId('closed-recaps-table')
    expect(within(table).getByText('NVDA')).toBeInTheDocument()
    expect(within(table).getByText('Morning Breakout')).toBeInTheDocument()
    expect(within(table).getByText('+1.20R')).toBeInTheDocument()
    expect(within(table).getByText('Alpaca Paper')).toBeInTheDocument()
    expect(screen.queryByText('TSLA')).toBeNull()
    expect(screen.queryByText('AMD')).toBeNull()
    expect(screen.queryByText('META')).toBeNull()

    rerender(
      <MemberProfileCard
        profile={BASE_PROFILE}
        privacy={{ showClosedRecaps: false }}
        recaps={SAMPLE_RECAPS}
      />,
    )
    expect(screen.queryByTestId('closed-recaps-table')).toBeNull()
    expect(screen.getByText('Closed trade recaps are private.')).toBeInTheDocument()
  })
})

describe('MemberProfilePrivacyPanel', () => {
  it('defaults to fail-closed private settings and shows Always private lock row', () => {
    render(<MemberProfilePrivacyPanel />)
    expect(screen.getByRole('radio', { name: 'Private (only you)' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Process score/i })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Rule streak/i })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /R-multiples/i })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Closed-only trade recaps/i })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Raw dollar P&L and Tilt Tax/i })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Show broker-synced badge/i })).toBeChecked()
    expect(screen.getByText('Always private')).toBeInTheDocument()
    expect(screen.queryByRole('radiogroup', { name: 'Recap delay' })).toBeNull()
  })

  it('reveals recap delay options, warns on dollar P&L opt-in, and emits updated state on save', () => {
    const onChange = vi.fn()
    const onSave = vi.fn()
    render(
      <MemberProfilePrivacyPanel
        verification={{ tier: 'paper_verified', label: 'Paper broker-synced · Alpaca Paper' }}
        onChange={onChange}
        onSave={onSave}
      />,
    )

    fireEvent.click(screen.getByRole('checkbox', { name: /Closed-only trade recaps/i }))
    expect(screen.getByRole('radiogroup', { name: 'Recap delay' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Next session (default)' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'After market close (+15m)' }))

    fireEvent.click(screen.getByRole('checkbox', { name: /Raw dollar P&L and Tilt Tax/i }))
    expect(screen.getByText(/Dollar P&L will be visible to anyone/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save privacy settings' }))
    expect(onChange).toHaveBeenCalled()
    expect(onSave).toHaveBeenCalledWith({
      visibility: 'private',
      showProcessScore: false,
      showRuleStreak: false,
      showRMultiples: false,
      showClosedRecaps: true,
      recapDelayMode: 'after_close',
      showDollarPnl: true,
      showBrokerVerified: true,
    })
  })
})
