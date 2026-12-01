import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import PublicProfilePage from '../PublicProfilePage'
import { buildActivityFeed } from '../profile/ProfileActivity'
import ProfilesDirectoryPage from '../ProfilesDirectoryPage'
import * as communityApi from '../communityApi'
import * as strategiesApi from '../../strategies/strategiesApi'

const authState = { user: { id: 'usr_viewer', fullName: 'Viewer' }, sessionLoading: false }
vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => authState }))

function renderProfileRoute(handle = 'evelyn') {
  return render(
    <MemoryRouter initialEntries={[`/u/${handle}`]}>
      <Routes>
        <Route path="/u/:handle" element={<PublicProfilePage />} />
        <Route path="/profiles" element={<div>Profiles Directory</div>} />
        <Route path="/profile/public" element={<div>Profile Studio</div>} />
      </Routes>
    </MemoryRouter>
  )
}

describe('Unified PublicProfilePage & ProfilesDirectoryPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    authState.user = { id: 'usr_viewer', fullName: 'Viewer' }
    vi.spyOn(communityApi, 'loadProfileCalendar').mockResolvedValue({ month: '2026-11', today: '2026-11-24', days: [] })
  })

  afterEach(() => {
    cleanup()
  })

  it('renders identity, approach, simulated performance, schedule, and bots', async () => {
    vi.spyOn(communityApi, 'loadPublicProfile').mockResolvedValue({
      profile: {
        id: 'prof_evelyn',
        handle: 'evelyn',
        displayName: 'Evelyn',
        profileKind: 'platform_personality',
        visibility: 'public',
        headline: 'Long-term market research and systematic analysis.',
        philosophy: 'Evidence-grounded fundamental investigation before capital commitment.',
        methodologyTags: ['Fundamental research', 'Long-term outlook', 'Evidence-driven'],
        operatedBy: null,
        showcasedAgents: [],
        followerCount: 12
      },
      viewerRelationship: { authenticated: true, isOwner: false, isFollowing: false },
      capabilities: {
        follow: { available: true, requiresAuth: false },
        converse: { available: false, reason: 'conversational_runtime_pending', note: 'Pending dialogue runtime' },
        sync: { available: false, reason: 'schedule_dispatch_pending', note: 'Pending schedule dispatch' },
        customize: { available: false, reason: 'agent_configuration_pending', note: 'Pending presets' },
        publish: { available: false, ownerOnly: true },
        personalitySync: { available: false, broadcasting: false, synced: false, requiresAuth: false, reason: 'not_broadcasting' }
      },
      publishedResearch: [
        {
          id: 'pub_1',
          sessionDate: '2026-11-25',
          headline: 'Transportation margin resilience',
          summary: 'Examines whether declining energy costs are improving operating margins across transportation.',
          findings: [{ title: 'Fuel expense tailwind', summary: 'Rail operating ratios improved.' }],
          citedEvidenceRefs: [{ source: 'filings', sourceItemId: '10Q_UNP', asOf: '2026-11-25' }]
        }
      ],
      schedules: [
        {
          id: 'sched_1',
          slug: 'research-schedule',
          title: 'Research schedule',
          summary: 'Systematic weekly cadence.',
          currentVersion: 1,
          recommendedCapital: 10000,
          slots: [
            {
              slotKey: 'daily_review',
              title: 'Market conditions review',
              category: 'research',
              cadenceLabel: 'Daily · After close',
              target: { label: 'Published agent · market review' }
            },
            {
              slotKey: 'wed_financials',
              title: 'Company financial analysis',
              category: 'research',
              cadenceLabel: 'Wednesday · After close',
              target: { label: 'Published agent · company financials' }
            }
          ]
        }
      ],
      simulation: {
        name: 'Evelyn',
        status: 'running',
        startSession: '2026-11-20',
        asOf: '2026-11-25',
        sessionsTracked: 4,
        historyState: 'limited',
        startingCapital: 10000,
        equity: 10180,
        cash: 8180,
        returnPct: 1.8,
        benchmark: { symbol: 'SPY', returnPct: 1.1, curve: [{ date: '2026-11-20', equity: 10000 }, { date: '2026-11-25', equity: 10110 }] },
        realizedPnl: 0,
        unrealizedPnl: 180,
        maxDrawdownPct: 0.4,
        winRate: null,
        closedTrades: 0,
        transactionCount: 1,
        openPositions: 1,
        lastTransactionAt: '2026-11-21T14:50:00Z',
        lastEvaluationAt: '2026-11-25T21:30:00Z',
        positions: [
          { symbol: 'UNP', quantity: 8, avgCost: 227.5, mark: 250, marketValue: 2000, unrealizedPnl: 180, unrealizedPct: 9.89 }
        ],
        transactions: [
          { id: 'tx_1', session: '2026-11-21', side: 'buy', symbol: 'UNP', quantity: 8, price: 227.5, value: 1820, realizedPnl: null }
        ],
        curve: [{ date: '2026-11-20', equity: 10000 }, { date: '2026-11-25', equity: 10180 }],
        activity: [{ at: '2026-11-21T14:50:00Z', kind: 'order', summary: 'Bought UNP' }],
        disclosure: 'Simulated paper trading disclosure.'
      },
      bots: [
        {
          id: 'bot_1',
          name: 'Evelyn Trend Guard',
          status: 'running',
          botType: 'rule_based',
          templateName: 'SPY Trend Filter',
          fillCount: 1,
          symbols: ['UNP', 'SPY'],
          rules: [{ id: 'r1', name: 'SPY uptrend' }]
        }
      ],
      activity: [{ at: '2026-11-21T14:50:00Z', kind: 'order', summary: 'Bought UNP' }]
    })

    const followSpy = vi.spyOn(communityApi, 'followPublicProfile').mockResolvedValue({
      following: true,
      followerCount: 13
    })

    renderProfileRoute('evelyn')

    await waitFor(() => expect(screen.getByTestId('public-profile-page')).toBeInTheDocument())
    expect(screen.getByRole('heading', { level: 1, name: 'Evelyn' })).toBeInTheDocument()
    expect(screen.getByTestId('profile-kind-badge')).toHaveTextContent('AI')
    expect(screen.getByText('Evidence-grounded fundamental investigation before capital commitment.')).toBeInTheDocument()
    expect(screen.queryByTestId('section-research')).not.toBeInTheDocument()
    expect(screen.getByText('Market conditions review')).toBeInTheDocument()
    expect(screen.getByText('Wednesday · After close')).toBeInTheDocument()
    expect(screen.getByTestId('profile-recorded-simulation')).toBeInTheDocument()
    expect(screen.getByText('Evelyn Trend Guard')).toBeInTheDocument()

    expect(screen.queryByTestId('action-converse')).not.toBeInTheDocument()
    expect(screen.getByTestId('action-sync')).toBeDisabled()
    expect(screen.queryByTestId('action-customize')).not.toBeInTheDocument()
    expect(screen.queryByTestId('action-publish')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('action-follow'))
    await waitFor(() => expect(followSpy).toHaveBeenCalledWith('evelyn'))
    expect(screen.getByTestId('action-follow')).toHaveTextContent('Following')
    expect(screen.getByTestId('profile-follower-count')).toHaveTextContent('13 followers')
  })

  it('renders showcased AI agent operator provenance and truthful empty states when no performance or research exists', async () => {
    vi.spyOn(communityApi, 'loadPublicProfile').mockResolvedValue({
      profile: {
        id: 'prof_agent_1',
        handle: 'maya-freight-agent',
        displayName: 'Freight Margin Scout',
        profileKind: 'agent',
        visibility: 'public',
        headline: 'Monitors rail filings.',
        philosophy: null,
        methodologyTags: ['Filings'],
        operatedBy: { handle: 'maya', displayName: 'Maya Chen' },
        showcasedAgents: [],
        followerCount: 0
      },
      viewerRelationship: { authenticated: true, isOwner: true, isFollowing: false },
      capabilities: {
        follow: { available: false, reason: 'own_profile' },
        converse: { available: false, reason: 'conversational_runtime_pending' },
        sync: { available: false, reason: 'schedule_dispatch_pending' },
        customize: { available: false, reason: 'agent_configuration_pending' },
        publish: { available: true, ownerOnly: true }
      },
      publishedResearch: [],
      schedules: [],
      simulation: null,
      bots: [],
      activity: []
    })

    renderProfileRoute('maya-freight-agent')
    await waitFor(() => expect(screen.getByTestId('public-profile-page')).toBeInTheDocument())

    expect(screen.getByTestId('profile-operated-by')).toHaveTextContent('Operated by @maya')
    expect(screen.queryByTestId('action-publish')).not.toBeInTheDocument()
    expect(screen.getByTestId('philosophy-empty')).toBeInTheDocument()
    expect(screen.queryByTestId('section-research')).not.toBeInTheDocument()
    expect(screen.getByTestId('schedules-empty')).toBeInTheDocument()
    expect(screen.getByTestId('performance-empty')).toBeInTheDocument()
    expect(screen.getByTestId('bots-empty')).toBeInTheDocument()
  })

  it('filters directory profiles across participant kinds', async () => {
    vi.spyOn(communityApi, 'loadFollowedProfiles').mockResolvedValue({ profiles: [] })
    vi.spyOn(communityApi, 'loadPublishedBuyLists').mockResolvedValue({ buyLists: [] })
    vi.spyOn(strategiesApi, 'loadPublicStrategies').mockResolvedValue([])
    const dirSpy = vi.spyOn(communityApi, 'loadPublicProfiles').mockResolvedValue({
      profiles: [
        {
          id: 'prof_1',
          handle: 'maya',
          displayName: 'Maya Chen',
          profileKind: 'member',
          headline: 'Macro researcher',
          methodologyTags: ['Macro'],
          publishedScheduleCount: 1,
          publishedResearchCount: 2,
          followerCount: 4
        }
      ]
    })

    render(
      <MemoryRouter initialEntries={['/profiles']}>
        <ProfilesDirectoryPage />
      </MemoryRouter>
    )

    await waitFor(() => expect(screen.getByTestId('community-catalog')).toBeInTheDocument())
    expect(screen.getByText('Maya Chen')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'People' }))
    expect(screen.getByText('Maya Chen')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: 'Bots' }))
    expect(screen.queryByText('Maya Chen')).not.toBeInTheDocument()
    expect(screen.getByText('Personal AI Stock Trader')).toBeInTheDocument()
    expect(dirSpy).toHaveBeenCalledTimes(1)
  })

  it('groups hold reviews and does not describe them as positions', () => {
    const rows = buildActivityFeed({
      activity: [
        { at: '2026-11-25T21:00:00Z', kind: 'decision', summary: '[HOLD] XOM: keep cash' },
        { at: '2026-11-25T21:00:00Z', kind: 'decision', summary: '[HOLD] SPY: no setup' },
        { at: '2026-11-25T21:00:00Z', kind: 'order', summary: 'Bought 2 SPY' }
      ]
    })
    expect(rows.some(row => /Held/.test(row.text))).toBe(false)
    expect(rows.find(row => row.kind === 'Research').text).toBe('Reviewed XOM, SPY. No trade.')
    expect(rows.find(row => row.kind === 'Trade').text).toBe('Bought 2 SPY')
  })
})
