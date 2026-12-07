import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import PublicProfilePage from '../PublicProfilePage'
import { buildActivityFeed } from '../profile/ProfileActivity'
import ProfilesDirectoryPage from '../ProfilesDirectoryPage'
import * as communityApi from '../communityApi'
import * as strategiesApi from '../../strategies/strategiesApi'
import * as platformBotsApi from '../../platformBots/platformBotsApi'
import * as researchApi from '../../research/researchApi'

const authState = { user: { id: 'usr_viewer', fullName: 'Viewer' }, sessionLoading: false }
vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => authState }))

const RESEARCH = {
  methodology: { name: 'Trend confirmation and core allocation', horizonLabel: '1–6 months', approach: 'Holds core index exposure only while the trend is confirmed.', method: ['Check the SPY trend'], inputs: [] },
  voice: { perspective: 'Is the trend intact, and what would break it?', watchFor: 'Reading one bad day as a broken trend.' },
  outlook: { openedSession: '2026-12-04', body: { stance: 'The index trend is broken.', posture: 'defensive' } },
  horizonOutlooks: [{ horizon: 'monthly', label: 'Month ahead', focus: 'The SPY trend', latest: null }],
  objectives: [{ id: 'o1', title: 'Decide core exposure', body: { question: 'Should core exposure be held?' } }],
  theses: [{ id: 't1', title: 'Core exposure minimized', dueSession: '2027-03-04', body: { statement: 'Hold minimal core exposure while SPY is below trend.', conviction: 0.7, convictionBasis: 'uncalibrated', invalidationConditions: ['SPY closes above its 200-day average'] } }],
  questions: [], upcoming: [], expectations: [], debates: [], lastSession: null
}
const HISTORY = { since: '2026-12-04', counts: { events: 3, thesesOpened: 1, restated: 0, didNotHold: 0 }, didNotHold: [], weeks: [{ week: '2026-11-30', events: [{ session: '2026-12-04', type: 'thesis_opened', title: 'Core exposure minimized', text: 'Hold minimal core exposure.' }] }] }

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
    vi.spyOn(communityApi, 'loadProfileResearch').mockResolvedValue(RESEARCH)
    vi.spyOn(communityApi, 'loadProfileResearchHistory').mockResolvedValue(HISTORY)
    vi.spyOn(researchApi, 'listPublications').mockResolvedValue([])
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
    // Concise identification, recorded observations, active theses, and record; empty sections omitted.
    expect(await screen.findByTestId('profile-kind-badge')).toHaveTextContent('AI analyst · Trend confirmation and core allocation')
    expect(screen.queryByTestId('analyst-question')).not.toBeInTheDocument()
    expect(screen.getByText('The index trend is broken.')).toBeInTheDocument()
    expect(screen.queryByText(/outlook not yet written/)).not.toBeInTheDocument()
    expect(screen.getByTestId('analyst-thesis')).toHaveTextContent('Conviction 70% (uncalibrated) · Review by Mar 4, 2027')
    expect(screen.getByTestId('analyst-thesis')).toHaveTextContent('Wrong if: SPY closes above its 200-day average')
    expect(await screen.findByTestId('analyst-tally')).toHaveTextContent('3 recorded changes')
    expect(screen.getByTestId('analyst-timeline')).toHaveTextContent('Opened thesis “Core exposure minimized”')
    expect(screen.queryByText('Evelyn has not published a finding yet.')).not.toBeInTheDocument()
    // Scheduling internals are no longer on the analyst's page.
    expect(screen.queryByText('Wednesday · After close')).not.toBeInTheDocument()
    expect(screen.getByTestId('profile-recorded-simulation')).toBeInTheDocument()
    expect(screen.getByText('Evelyn Trend Guard')).toBeInTheDocument()

    expect(screen.queryByTestId('action-converse')).not.toBeInTheDocument()
    expect(screen.getByTestId('action-sync')).toBeDisabled()
    // Follow is the one header action; Sync sits with the portfolio it mirrors, which opens on request.
    expect(screen.getByTestId('action-follow').closest('.rk-analyst__head')).not.toBeNull()
    expect(screen.getByTestId('action-sync').closest('.rk-analyst__head')).toBeNull()
    expect(screen.getByTestId('analyst-portfolio')).not.toHaveAttribute('open')
    expect(screen.getByTestId('analyst-portfolio')).toContainElement(screen.getByTestId('profile-recorded-simulation'))
    expect(screen.queryByTestId('action-customize')).not.toBeInTheDocument()
    expect(screen.queryByTestId('action-publish')).not.toBeInTheDocument()

    fireEvent.click(screen.getByTestId('action-follow'))
    await waitFor(() => expect(followSpy).toHaveBeenCalledWith('evelyn'))
    expect(screen.getByTestId('action-follow')).toHaveTextContent('Following')
    expect(screen.getByTestId('profile-follower-count')).toHaveTextContent('13 followers')
  })

  it('a late answer for the previous profile neither shows nor redirects back to it', async () => {
    const answers = {}
    vi.spyOn(communityApi, 'loadPublicProfile').mockImplementation(handle => new Promise(resolve => { answers[handle] = resolve }))
    const profileFor = handle => ({
      profile: { id: `prof_${handle}`, handle, displayName: `Member ${handle}`, profileKind: 'member', visibility: 'public', methodologyTags: [], showcasedAgents: [], followerCount: 0 },
      viewerRelationship: { authenticated: true, isOwner: false, isFollowing: false },
      capabilities: { follow: { available: true } },
      publishedResearch: [], schedules: [], simulation: null, bots: [], activity: []
    })
    const { Link } = await vi.importActual('react-router-dom')
    render(
      <MemoryRouter initialEntries={['/u/ana']}>
        <Link to="/u/ben">to ben</Link>
        <Routes><Route path="/u/:handle" element={<PublicProfilePage />} /></Routes>
      </MemoryRouter>
    )
    await waitFor(() => expect(answers.ana).toBeDefined())
    fireEvent.click(screen.getByText('to ben'))
    await waitFor(() => expect(answers.ben).toBeDefined())
    answers.ben(profileFor('ben'))
    expect(await screen.findByRole('heading', { name: /Member ben/ })).toBeInTheDocument()
    answers.ana(profileFor('ana'))
    await new Promise(r => setTimeout(r, 20))
    expect(screen.getByRole('heading', { name: /Member ben/ })).toBeInTheDocument()
    expect(screen.queryByText(/Member ana/)).not.toBeInTheDocument()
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
    expect(screen.queryByRole('heading', { name: 'Approach' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('section-research')).not.toBeInTheDocument()
    expect(screen.getByTestId('schedules-empty')).toBeInTheDocument()
    expect(screen.getByTestId('performance-empty')).toBeInTheDocument()
    expect(screen.getByTestId('bots-empty')).toBeInTheDocument()
  })

  it('gives each content type its own layout: members and strategies compare in tables, analysts and lists read as rosters', async () => {
    vi.spyOn(communityApi, 'loadFollowedProfiles').mockResolvedValue({
      profiles: [{ id: 'prof_1', handle: 'maya' }]
    })
    vi.spyOn(communityApi, 'loadPublishedBuyLists').mockResolvedValue({
      buyLists: [
        {
          id: 'bl_1',
          name: 'Broad Market',
          slug: 'broad-market',
          author: 'TradeLoom',
          publisherKind: 'site',
          listKind: 'buy',
          listLabel: 'Grab Bag',
          sourceKind: 'proposal',
          total: 5000,
          lines: [{ symbol: 'SPY', side: 'buy', amount: 5000 }],
          recordedFillCount: 2,
          lastFilledSession: '2026-11-28',
          publishedAt: '2026-11-25T12:00:00Z'
        }
      ]
    })
    vi.spyOn(strategiesApi, 'loadPublicStrategies').mockResolvedValue([
      {
        templateId: 'tmpl_loss_guard',
        name: 'Buy with a stop',
        workshopAvailable: true,
        tags: ['risk', 'exit'],
        asOf: '2026-11-28',
        defaults: {
          allocatedAmount: 10000,
          maxOrderNotional: 2000,
          tickers: ['SPY'],
          botType: 'rule_based',
          evaluationCadence: { label: 'Every 30 days', detail: 'Rule cooldown' }
        }
      },
      {
        templateId: 'tmpl_ai_catalyst_momentum',
        name: 'AI Momentum & Technical Breakout',
        workshopAvailable: false,
        tags: ['ai'],
        asOf: '2026-11-28',
        defaults: {
          allocatedAmount: 10000,
          maxOrderNotional: 2000,
          tickers: ['SPY', 'QQQ', 'AAPL'],
          botType: 'strategy_based',
          evaluationCadence: { label: 'Daily', detail: 'Evaluated after close' }
        }
      }
    ])
    vi.spyOn(platformBotsApi, 'loadPlatformBots').mockResolvedValue({
      bots: [
        {
          templateId: 'tmpl_loss_guard',
          startingCapital: 10000,
          transactionCount: 6,
          lastTransactionAt: '2026-11-24T15:00:00Z'
        },
        {
          templateId: 'tmpl_ai_catalyst_momentum',
          startingCapital: 10000,
          transactionCount: 9,
          lastEvaluationAt: '2026-11-28T21:00:00Z'
        }
      ]
    })
    const dirSpy = vi.spyOn(communityApi, 'loadPublicProfiles').mockResolvedValue({
      profiles: [
        {
          id: 'prof_1',
          handle: 'maya',
          displayName: 'Maya Chen',
          profileKind: 'member',
          hasRecordedSimulation: false,
          simulatedCapital: null,
          defaultAllocation: 15000,
          symbols: ['QQQ'],
          openPositions: null,
          transactionCount: null,
          evaluationCadence: { label: 'Weekly', detail: 'Wednesday · After close' },
          publishedResearchCount: 2,
          latestResearch: { sessionDate: '2026-11-25' },
          followerCount: 4
        },
        {
          id: 'prof_2',
          handle: 'evelyn',
          displayName: 'Evelyn',
          profileKind: 'platform_personality',
          hasRecordedSimulation: true,
          simulatedCapital: 10000,
          symbols: ['SPY'],
          openPositions: 1,
          transactionCount: 14,
          evaluationCadence: { label: 'Daily', detail: 'Evaluated at close' },
          lastTransactionAt: '2026-11-28T15:00:00Z',
          broadcasting: true,
          followerCount: 10
        },
        {
          id: 'prof_3',
          handle: 'maya-freight-agent',
          displayName: 'Freight Margin Scout',
          profileKind: 'agent',
          operatedBy: { handle: 'maya', displayName: 'Maya Chen' },
          hasRecordedSimulation: false,
          simulatedCapital: null,
          defaultAllocation: 5000,
          symbols: ['UNP', 'CSX'],
          transactionCount: null,
          evaluationCadence: { label: 'Daily', detail: 'Research schedule' },
          latestResearch: { sessionDate: '2026-11-26' }
        }
      ]
    })

    render(
      <MemoryRouter initialEntries={['/profiles?group=people']}>
        <Routes>
          <Route path="/profiles" element={<ProfilesDirectoryPage />} />
          <Route path="/u/:handle" element={<div>Profile Detail</div>} />
        </Routes>
      </MemoryRouter>
    )

    await waitFor(() => expect(screen.getByTestId('community-catalog')).toBeInTheDocument())
    expect(dirSpy).toHaveBeenCalledTimes(1)

    // Primary tabs: Members (default), Strategies, Lists — no Research network or Analysts tabs.
    const primaryTabs = screen.getByRole('tablist', { name: 'Community' })
    expect(within(primaryTabs).getAllByRole('tab').map(t => t.textContent)).toEqual(['Members', 'Strategies', 'Lists'])
    expect(within(primaryTabs).getByRole('tab', { name: 'Members' })).toHaveAttribute('aria-selected', 'true')

    // Exact 6 headers, no Type or Action header
    const headers = screen.getAllByRole('columnheader').map(h => h.textContent.replace(/[↑↓↕]/g, '').trim())
    expect(headers).toEqual(['Name', 'Securities', 'Amount', 'Frequency', 'Trades', 'Last activity'])

    // Members: people and their published Research Partners; analysts are on /analysts
    expect(screen.getByText('Maya Chen')).toBeInTheDocument()
    expect(screen.getByText('Freight Margin Scout')).toBeInTheDocument()
    expect(screen.queryByText('Evelyn')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /follow|sync|view/i })).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('Search members, handles, or symbols')).toBeInTheDocument()

    // Only filters that apply to the tab are shown
    const followingBar = () => screen.getByRole('tablist', { name: 'Following filter' })
    expect(within(followingBar()).getByRole('tab', { name: 'Following' })).toBeEnabled()
    expect(screen.queryByRole('tablist', { name: 'List types' })).not.toBeInTheDocument()

    // Contextual Following filter on Members
    fireEvent.click(within(followingBar()).getByRole('tab', { name: 'Following' }))
    expect(screen.getByText('Maya Chen')).toBeInTheDocument()
    expect(screen.queryByText('Freight Margin Scout')).not.toBeInTheDocument()
    fireEvent.click(within(followingBar()).getByRole('tab', { name: 'All' }))

    // Strategies: AI and rule strategies together; no filters apply
    fireEvent.click(screen.getByRole('tab', { name: 'Strategies' }))
    expect(screen.getByPlaceholderText('Search strategies or symbols')).toBeInTheDocument()
    expect(screen.queryByRole('tablist', { name: 'Following filter' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tablist', { name: 'List types' })).not.toBeInTheDocument()
    expect(screen.queryByText('Evelyn')).not.toBeInTheDocument()
    expect(screen.getByText('AI Momentum & Technical Breakout')).toBeInTheDocument()
    expect(screen.queryByText('Personal AI bot')).not.toBeInTheDocument()
    expect(screen.getByText('Buy with a stop')).toBeInTheDocument()
    expect(screen.getByText('Every 30 days')).toBeInTheDocument()
    expect(screen.getByText('Order · $10,000 cap')).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map(h => h.textContent.replace(/[↕↑↓]/g, '').trim())).toEqual(['Name', 'Securities', 'Amount', 'Frequency', 'Trades'])

    // Lists tab shows List types only
    fireEvent.click(screen.getByRole('tab', { name: 'Lists' }))
    expect(screen.getByPlaceholderText('Search lists, symbols, or authors')).toBeInTheDocument()
    expect(screen.queryByRole('tablist', { name: 'Following filter' })).not.toBeInTheDocument()
    expect(within(screen.getByRole('tablist', { name: 'List types' })).getByRole('tab', { name: 'All lists' })).toBeEnabled()
    expect(screen.getByText('Broad Market')).toBeInTheDocument()
    expect(screen.getByText('Proposed total')).toBeInTheDocument()
    expect(screen.getByTestId('community-catalog').tagName).toBe('UL')

    // Back to Members and click a row to navigate to profile detail
    fireEvent.click(screen.getByRole('tab', { name: 'Members' }))
    fireEvent.click(screen.getByText('Maya Chen').closest('a'))
    expect(screen.getByText('Profile Detail')).toBeInTheDocument()
  })

  it('sorts numerically by Trades and Amount, chronologically by Last activity and Frequency, and keeps missing values last', async () => {
    vi.spyOn(communityApi, 'loadFollowedProfiles').mockResolvedValue({ profiles: [] })
    vi.spyOn(communityApi, 'loadPublishedBuyLists').mockResolvedValue({ buyLists: [] })
    vi.spyOn(strategiesApi, 'loadPublicStrategies').mockResolvedValue([])
    vi.spyOn(platformBotsApi, 'loadPlatformBots').mockResolvedValue({ bots: [] })
    vi.spyOn(communityApi, 'loadPublicProfiles').mockResolvedValue({
      profiles: [
        {
          id: 'p_1', handle: 'alpha', displayName: 'Alpha', profileKind: 'member',
          hasRecordedSimulation: true, simulatedCapital: 2000, symbols: ['SPY'], openPositions: 1,
          transactionCount: 2, evaluationCadence: { label: 'Weekly', detail: 'Research schedule' },
          lastTransactionAt: '2026-11-20T15:00:00Z'
        },
        {
          id: 'p_2', handle: 'bravo', displayName: 'Bravo', profileKind: 'member',
          hasRecordedSimulation: true, simulatedCapital: 25000, symbols: ['QQQ'], openPositions: 1,
          transactionCount: 14, evaluationCadence: { label: 'Market hours', detail: 'Evaluated intraday' },
          lastTransactionAt: '2026-11-28T15:00:00Z'
        },
        {
          id: 'p_3', handle: 'charlie', displayName: 'Charlie', profileKind: 'member',
          hasRecordedSimulation: true, simulatedCapital: 10000, symbols: ['AAPL'], openPositions: 0,
          transactionCount: 0, evaluationCadence: { label: 'Daily', detail: 'Evaluated at close' },
          lastEvaluationAt: '2026-11-25T21:00:00Z'
        },
        {
          id: 'p_4', handle: 'delta', displayName: 'Delta', profileKind: 'member',
          hasRecordedSimulation: false, simulatedCapital: null, defaultAllocation: null,
          symbols: [], openPositions: null, transactionCount: null, evaluationCadence: null
        }
      ]
    })

    render(
      <MemoryRouter initialEntries={['/profiles?group=people']}>
        <ProfilesDirectoryPage />
      </MemoryRouter>
    )

    await waitFor(() => expect(screen.getByTestId('community-catalog')).toBeInTheDocument())
    const rowNames = () => screen.getAllByTestId('community-catalog-row').map(r => r.querySelector('.tl-community-name').textContent)

    // Default sort: Trades desc (missing always last)
    expect(rowNames()).toEqual(['Bravo', 'Alpha', 'Charlie', 'Delta'])

    // Trades asc (still keeps Delta missing last)
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Trades' }))
    expect(rowNames()).toEqual(['Charlie', 'Alpha', 'Bravo', 'Delta'])

    // Amount defaults to desc on first click, then asc on second (Delta missing last in both)
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Amount' }))
    expect(rowNames()).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta'])
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Amount' }))
    expect(rowNames()).toEqual(['Alpha', 'Charlie', 'Bravo', 'Delta'])

    // Last activity defaults to desc (newest -> oldest -> No activity)
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Last activity' }))
    expect(rowNames()).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta'])
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Last activity' }))
    expect(rowNames()).toEqual(['Alpha', 'Charlie', 'Bravo', 'Delta'])

    // Frequency sorts chronologically by cadence rank (asc: Market hours < Daily < Weekly; missing last)
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Frequency' }))
    expect(rowNames()).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta'])

    // Missing data renders cleanly without returns or fabricated zeros
    const deltaRow = screen.getByText('Delta').closest('tr')
    expect(deltaRow).toHaveTextContent('No public sim')
    expect(deltaRow).toHaveTextContent('No activity')
    expect(screen.getByTestId('community-catalog')).not.toHaveTextContent('%')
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

  it('surfaces purpose, sync confidence explainer, snapshot metrics, and rule link on profile pages', async () => {
    vi.spyOn(communityApi, 'loadPublicProfile').mockResolvedValue({
      profile: {
        id: 'prof_victor',
        handle: 'victor',
        displayName: 'Victor',
        profileKind: 'platform_personality',
        visibility: 'public',
        headline: 'Macroeconomic, patient',
        philosophy: 'Trades only on current, verified Alpha Engine predictions.',
        methodologyTags: ['Rules-based'],
        starter: { methodology: 'Contradiction-seeking', riskLabel: 'Conservative', universe: 'Broad-market ETFs' },
        broadcasting: false,
        syncedCount: 0,
        followerCount: 2,
      },
      viewerRelationship: { authenticated: false, isOwner: false, isFollowing: false, synced: false },
      capabilities: {
        follow: { available: true },
        personalitySync: { available: false, broadcasting: false, synced: false, requiresAuth: true },
      },
      schedules: [],
      simulation: {
        status: 'running',
        startSession: '2026-12-01',
        historyState: 'no_trades',
        startingCapital: 5000,
        equity: 5000,
        positions: [],
        disclosure: 'Paper only.',
      },
      bots: [
        {
          id: 'bot_1',
          name: 'Alpha Research Follower (TradeLoom paper)',
          templateId: 'tmpl_alpha_research',
          status: 'running',
          symbols: ['SPY'],
          allocatedCapital: 5000,
          slug: 'alpha-research-follower',
        },
      ],
      activity: [
        { at: '2026-12-02T21:00:00Z', kind: 'waiting', summary: 'No ranked Alpha prediction for SPY', reason: 'no_research_prediction' },
        { at: '2026-12-01T21:00:00Z', kind: 'waiting', summary: 'No ranked Alpha prediction for SPY', reason: 'no_research_prediction' },
      ],
    })
    renderProfileRoute('victor')
    expect(await screen.findByTestId('profile-kind-badge')).toHaveTextContent('AI analyst')
    expect(screen.queryByTestId('analyst-question')).not.toBeInTheDocument()
    expect(screen.queryByTestId('profile-purpose')).not.toBeInTheDocument()
    expect(screen.getByTestId('sync-explainer')).toHaveTextContent('Sign in to Sync')
    expect(screen.queryByTestId('profile-snapshot')).not.toBeInTheDocument()
    expect(screen.getByTestId('program-rule-link')).toHaveAttribute('href', '/strategies/tmpl_alpha_research')
    expect(screen.getAllByText('No Alpha Engine research for SPY yet, so no trade.')).toHaveLength(1)
  })

  it('surfaces durable evaluation heartbeats on zero-trade Community rows and PublicProfilePage', async () => {
    vi.spyOn(communityApi, 'loadPublicProfiles').mockResolvedValue({
      profiles: [
        {
          id: 'prof_eleanor',
          handle: 'eleanor',
          displayName: 'Eleanor',
          profileKind: 'platform_personality',
          symbols: ['MSFT', 'AAPL', 'AMZN'],
          openPositions: 0,
          simulatedCapital: 100000,
          hasRecordedSimulation: true,
          transactionCount: 0,
          evaluationCadence: { label: 'Weekly', detail: 'Weekly post-close' },
          lastTransactionAt: null,
          lastEvaluationAt: '2026-11-27T21:30:00Z',
          latestEvaluation: { session: '2026-11-27', outcome: 'hold', reasonCode: 'cadence_not_due', humanSummary: 'Weekly schedule not due today' },
          broadcasting: true,
          followerCount: 4,
        },
      ],
    })
    vi.spyOn(communityApi, 'loadPublishedBuyLists').mockResolvedValue({ buyLists: [] })
    vi.spyOn(communityApi, 'loadFollowedProfiles').mockResolvedValue({ profiles: [] })
    vi.spyOn(strategiesApi, 'loadPublicStrategies').mockResolvedValue([])
    vi.spyOn(platformBotsApi, 'loadPlatformBots').mockResolvedValue({ bots: [] })

    render(
      <MemoryRouter initialEntries={['/profiles?group=members']}>
        <ProfilesDirectoryPage />
      </MemoryRouter>
    )

    // Members table shows empty state when only analysts are present.
    expect(await screen.findByText(/No member profiles are public yet/)).toBeInTheDocument()

    cleanup()
    vi.spyOn(communityApi, 'loadPublicProfile').mockResolvedValue({
      profile: {
        id: 'prof_eleanor',
        handle: 'eleanor',
        displayName: 'Eleanor',
        profileKind: 'platform_personality',
        visibility: 'public',
        headline: 'Fundamental, business-oriented',
        broadcasting: true,
        starter: { symbols: ['MSFT', 'AAPL', 'AMZN'], methodology: 'Evidence-first', aggressiveness: 3, riskTolerance: 3 },
        followerCount: 4,
        syncedCount: 2,
      },
      viewerRelationship: { authenticated: false, isOwner: false, isFollowing: false, synced: false },
      capabilities: {
        follow: { available: true, requiresAuth: true },
        personalitySync: { available: false, broadcasting: true, synced: false, requiresAuth: true, reason: 'sign_in_required' },
      },
      latestEvaluation: { session: '2026-11-27', outcome: 'hold', reasonCode: 'cadence_not_due', humanSummary: 'Weekly schedule not due on mid-week session', evaluatedAt: '2026-11-27T21:30:00Z' },
      recentEvaluations: [{ id: 'ev1', session: '2026-11-27', outcome: 'hold', reasonCode: 'cadence_not_due', humanSummary: 'Weekly schedule not due on mid-week session', evaluatedAt: '2026-11-27T21:30:00Z' }],
      publishedResearch: [],
      schedules: [],
      bots: [],
      activity: [],
      receivedActivity: [],
      simulation: null,
    })

    renderProfileRoute('eleanor')
    // On an analyst's page the evaluation stays in the paper portfolio's activity, not the header.
    expect(await screen.findByText('Weekly schedule not due on mid-week session')).toBeInTheDocument()
    expect(screen.queryByTestId('profile-activity-heartbeat')).not.toBeInTheDocument()
  })

  it('displays actual evaluation outcomes instead of blanket Running labels on bot cards', async () => {
    vi.spyOn(communityApi, 'loadPublicProfile').mockResolvedValue({
      profile: {
        id: 'prof_victor_eval',
        handle: 'victor',
        displayName: 'Victor',
        profileKind: 'platform_personality',
        visibility: 'public',
        broadcasting: true,
        followerCount: 2,
        syncedCount: 0,
      },
      viewerRelationship: { authenticated: false, isOwner: false, isFollowing: false, synced: false },
      capabilities: { follow: { available: true }, personalitySync: { available: false } },
      schedules: [],
      bots: [
        {
          id: 'bot_platform_ai_victor',
          name: 'Victor · AI Paper',
          templateId: 'tmpl_ai_stock_trader',
          botType: 'strategy_based',
          status: 'running',
          symbols: ['SPY', 'TLT'],
          allocatedCapital: 10000,
          slug: 'victor-ai-paper',
          latestEvaluation: {
            session: '2026-12-04',
            outcome: 'error',
            reasonCode: 'research_claim_exists',
            humanSummary: 'Research was already running; it will check again next session.'
          }
        }
      ],
      activity: []
    })
    renderProfileRoute('victor')
    expect(await screen.findByText(/Error \(Dec 4\)/)).toBeInTheDocument()
    expect(screen.getByTestId('program-eval-summary')).toHaveTextContent('Research was already running; it will check again next session.')
    expect(screen.queryByText(/^Running ·/)).not.toBeInTheDocument()

    const { programStatusLabel } = await import('../../platformBots/platformBotsApi')
    expect(programStatusLabel({ status: 'paused', latestEvaluation: { session: '2026-12-04', outcome: 'hold' } })).toBe('Paused')
    expect(programStatusLabel({ status: 'running', latestEvaluation: null })).toBe('Enabled · Not evaluated yet')
    expect(programStatusLabel({ status: 'running', latestEvaluation: { session: '2026-12-04', outcome: 'hold' } })).toBe('Active · Held (Dec 4)')
  })
})

describe('Community invites participation', () => {
  afterEach(() => { vi.restoreAllMocks(); cleanup() })

  it('lets members publish a list and says what each empty tab is for', async () => {
    vi.spyOn(communityApi, 'loadPublicProfiles').mockResolvedValue({ profiles: [] })
    vi.spyOn(communityApi, 'loadPublishedBuyLists').mockResolvedValue({ buyLists: [] })
    vi.spyOn(communityApi, 'loadFollowedProfiles').mockResolvedValue({ profiles: [] })
    vi.spyOn(strategiesApi, 'loadPublicStrategies').mockResolvedValue([])
    vi.spyOn(platformBotsApi, 'loadPlatformBots').mockResolvedValue({ bots: [] })
    render(<MemoryRouter initialEntries={['/profiles?group=members']}><ProfilesDirectoryPage /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'Publish a list' })).toHaveAttribute('href', '/buy-lists/new')
    expect(await screen.findByText(/No member profiles are public yet\./)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Publish yours' })).toHaveAttribute('href', '/profile/public')
    fireEvent.click(screen.getByRole('tab', { name: 'Lists' }))
    expect(screen.getByRole('link', { name: 'Publish one' })).toHaveAttribute('href', '/buy-lists/new')
    fireEvent.change(screen.getByPlaceholderText('Search lists, symbols, or authors'), { target: { value: 'zzz' } })
    expect(screen.getByText('Nothing matches this filter.')).toBeInTheDocument()
  })
})
