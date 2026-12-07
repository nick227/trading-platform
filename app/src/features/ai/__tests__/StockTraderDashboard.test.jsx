import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import StockTraderDashboard, { AnalystsPaperTradingPage } from '../StockTraderDashboard'
import { get } from '../../../api/client'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))
beforeEach(() => vi.clearAllMocks())

const PULSE = {
  perspectives: [
    { handle: 'victor', name: 'Victor', methodology: 'Macroeconomic research', stance: 'Yield curve remains inverted across short bills.', posture: 'defensive', horizon: 'Month ahead', session: '2026-12-05' },
    { handle: 'maya', name: 'Maya', methodology: 'Technology and corporate events', stance: 'Cloud capex filings show sustained demand.', posture: 'constructive', horizon: 'Quarter ahead', session: '2026-12-05' },
  ],
  publications: [
    { id: 'pub-1', slug: 'macro-cycle', title: 'Yield-curve persistence into year-end', claim: 'Long-end yields stay sticky.', session: '2026-12-05', author: { handle: 'victor', name: 'Victor' } },
  ],
  investigations: [
    { handle: 'julian', name: 'Julian', session: '2026-12-05', conclusion: 'inconclusive', question: 'Do sector-pooled residuals narrow weekly ranges?', summary: 'Pre-holdout walk-forward check queued.' },
  ],
  debates: [
    { challengeId: 'c1', challenger: 'marcus', challengerName: 'Marcus', session: '2026-12-05', status: 'open', argument: 'Post-filing return direction has not held out of sample.', target: { owner: 'adrian', title: 'Growth follow-through' }, targetName: 'Adrian', replies: [] },
  ],
  longView: [],
  checks: [],
  resolved: [{ grade: { result: 'pass' } }],
  wrong: [],
}

const renderAnalysts = () => render(<MemoryRouter><StockTraderDashboard /></MemoryRouter>)
const renderPage = () => render(<MemoryRouter><AnalystsPaperTradingPage /></MemoryRouter>)

describe('AI Trader public showcase', () => {
  it('presents all eight analysts and live research without planned concept cards', async () => {
    get.mockImplementation(async (path) => {
      if (path === '/public/profiles/research-pulse') return PULSE
      return { status: 'not_initialized', simulated: true }
    })
    renderAnalysts()

    expect(screen.getByRole('heading', { name: 'Analysts' })).toBeInTheDocument()
    for (const h of ['victor', 'evelyn', 'eleanor', 'maya', 'adrian', 'claire', 'julian', 'marcus']) {
      expect(screen.getByTestId(`ai-analyst-select-${h}`)).toBeInTheDocument()
    }
    expect(screen.queryByText(/Catalyst Research Trader|Defensive AI Trader|Planned concept/i)).toBeNull()

    // Cards carry short identification and latest publication; no hardcoded bios or outlook prose.
    expect(await screen.findByText(/Latest publication Dec 5/)).toBeInTheDocument()
    expect(screen.getByTestId('ai-analyst-select-victor')).not.toHaveTextContent('Yield curve')
    expect(screen.queryByText(/Current outlook:/)).toBeNull()
    expect(screen.queryByText(/Analysts in Community/)).toBeNull()
    // Live investigations and debates belong to Home, not to the Analysts page.
    expect(screen.queryByText('Do sector-pooled residuals narrow weekly ranges?')).toBeNull()
    expect(screen.queryByText('Post-filing return direction has not held out of sample.')).toBeNull()

    fireEvent.click(screen.getByTestId('ai-analyst-select-maya'))
    expect(screen.getByTestId('ai-analyst-focus')).toHaveTextContent('Maya')
    expect(screen.getByRole('link', { name: /Open Maya's profile/ })).toHaveAttribute('href', '/u/maya')
    // The flagship bot's dashboard is its own page; Analysts links to it in one line.
    expect(screen.queryByTestId('flagship-ai-dashboard')).toBeNull()
    expect(screen.getByRole('link', { name: 'See its record →' })).toHaveAttribute('href', '/analysts/paper-trading')
    expect(get).not.toHaveBeenCalledWith('/public/ai-stock-trader')
    expect(get).toHaveBeenCalledWith('/public/profiles/research-pulse', {}, expect.objectContaining({ signal: expect.any(AbortSignal) }))
    expect(get).not.toHaveBeenCalledWith('/ai/personal-trader')
  })

  it('keeps research proposals separate from recorded paper orders', async () => {
    get.mockImplementation(async (path) => {
      if (path === '/public/profiles/research-pulse') return PULSE
      return {
        status: 'paused',
        capitalAllocated: 10000,
        performance: null,
        positions: [],
        orders: [],
        research: [{
          id: 'research-1',
          asOfSession: '2026-11-25',
          createdAt: '2026-11-25T22:00:00Z',
          model: 'mock',
          marketSummary: 'No sufficient setup',
          investigation: { focus: 'Compare eligible opportunities', toolsUsed: ['get_stock_metrics'], toolCalls: 1, modelCalls: 2, priorResearchCycles: 1 },
          decisions: [{ symbol: 'AAPL', action: 'HOLD', confidence: 0.6, thesis: 'Wait', evidence: [], risks: [] }],
        }],
      }
    })
    renderPage()
    expect(await screen.findByTestId('trader-story-overview')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Research', exact: true }))
    expect(screen.getByText('No sufficient setup')).toBeInTheDocument()
    expect(screen.getByTestId('flagship-investigation')).toHaveTextContent('Compare eligible opportunities')
    expect(screen.getByTestId('flagship-investigation')).toHaveTextContent('Model calls: 2')
    expect(screen.getByText(/not a calibrated probability/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Trades & holdings' }))
    expect(screen.getByTestId('flagship-no-positions')).toBeInTheDocument()
    expect(screen.getByTestId('flagship-no-orders')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Decisions', exact: true }))
    expect(screen.getByTestId('trader-decision-journal')).toHaveTextContent('AAPL')
  })

  it('shows why a position is open and why it was closed', async () => {
    get.mockImplementation(async (path) => {
      if (path === '/public/profiles/research-pulse') return PULSE
      return {
        status: 'paused',
        capitalAllocated: 10000,
        performance: null,
        orders: [],
        research: [],
        positions: [{ symbol: 'AAPL', quantity: 2, lastPrice: 101, marketValue: 202, unrealizedPnl: 2, whyOpen: 'Filing supported the entry' }],
        positionTheses: [
          { id: 'AAPL:fill-1', symbol: 'AAPL', status: 'open', evidenceReferences: [{ source: 'filing', sourceItemId: '10q-aapl', asOf: '2026-11-20' }] },
          { id: 'MSFT:fill-1', symbol: 'MSFT', status: 'closed', whyClosed: 'The case no longer held', evidenceReferences: [{ source: 'news', sourceItemId: 'msft-close', asOf: '2026-11-21' }] },
        ],
      }
    })
    renderPage()
    await screen.findByTestId('trader-story-overview')
    fireEvent.click(screen.getByRole('button', { name: 'Trades & holdings' }))
    expect(screen.getByTestId('position-thesis')).toHaveTextContent('Why this position is open: AAPL. Filing supported the entry')
    expect(screen.getByTestId('position-thesis')).toHaveTextContent('Why it was closed: MSFT. The case no longer held')
    expect(screen.getByTestId('position-thesis')).toHaveTextContent('filing · 10q-aapl · 2026-11-20')
    expect(screen.getByTestId('position-thesis')).toHaveTextContent('news · msft-close · 2026-11-21')
  })

  it('shows the same paused status as the personal bot', async () => {
    get.mockImplementation(async (path) => {
      if (path === '/public/profiles/research-pulse') return PULSE
      return {
        status: 'paused',
        capitalAllocated: 10000,
        performance: null,
        orders: [],
        research: [],
        positions: [],
        brief: {
          liveTradingControl: false,
          sentences: {
            doing: 'This bot is paused. Research stays off and no new orders are created.',
            researched: 'No companies have been researched.',
            decision: 'No decision has been recorded.',
            positions: '1 open position will stay open. No automatic liquidation. Protective exits already armed still run.',
            benchmark: 'No simulated validation has been recorded for this window.',
            nextCycle: 'Research stays off while this bot is paused.',
            blocker: 'Resume the bot when you want research to run again.',
            ifPaused: 'Research stays off and no new orders are created. 1 order already queued still settles at the next open, 9:50 a.m. ET. Pause does not cancel it. 1 open position will stay open. No automatic liquidation. Protective exits already armed still run.',
            account: 'Simulated account. AI is not using a brokerage account.',
          },
        },
      }
    })
    renderPage()
    expect(await screen.findByTestId('ai-bot-brief')).toHaveTextContent('Simulated account. AI is not using a brokerage account.')
    expect(screen.getByTestId('ai-bot-brief')).toHaveTextContent('1 order already queued still settles at the next open, 9:50 a.m. ET')
    expect(screen.getByTestId('ai-bot-brief')).toHaveTextContent('No live-trading control is offered.')
  })

  it('shows an error rather than stale or invented data', async () => {
    get.mockRejectedValue(new Error('unavailable'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable')
  })
})
