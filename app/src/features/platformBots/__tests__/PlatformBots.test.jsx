import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, within, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { get } from '../../../api/client'
import PlatformBotSummary from '../PlatformBotSummary'
import RecordedPerformance from '../RecordedPerformance'
import { cleanActivityRows, explainActivity, explainLatest, historyNote } from '../platformBotsApi'
import LiveBotsSection, { featuredBots } from '../../home/public/LiveBotsSection'
import StrategyDetail from '../../strategies/StrategyDetail'
import StrategiesIndex from '../../strategies/StrategiesIndex'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const base = {
  templateId: 'tmpl_dca_accumulator', botId: 'bot_platform_dca_accumulator', name: 'DCA Accumulator', kind: 'rules', resultType: 'recorded_paper_trading',
  status: 'running', startSession: '2026-11-30', asOf: '2026-12-02', sessionsTracked: 3, historyState: 'no_trades',
  startingCapital: 10000, equity: 10000, cash: 10000, returnPct: 0, benchmark: { symbol: 'SPY', returnPct: 0.8, curve: [] },
  realizedPnl: 0, unrealizedPnl: 0, maxDrawdownPct: 0, winRate: null, closedTrades: 0, transactionCount: 0, openPositions: 0,
  lastTransactionAt: null, lastEvaluationAt: '2026-12-02T21:05:00Z',
}
const detail = (o = {}) => ({ ...base, positions: [], transactions: [], curve: [], activity: [], configuration: { symbols: ['SPY'], rules: [] }, ...o })
const traded = detail({
  templateId: 'tmpl_momentum_buy', name: 'Momentum Buy', historyState: 'limited', returnPct: -1.25, equity: 4937.5, cash: 4210,
  realizedPnl: 0, unrealizedPnl: -62.5, transactionCount: 1, openPositions: 1, lastTransactionAt: '2026-11-30T21:00:00Z',
  positions: [{ symbol: 'SPY', quantity: 1, avgCost: 790, mark: 727.5, marketValue: 727.5, costBasis: 790, unrealizedPnl: -62.5, unrealizedPct: -7.91 }],
  transactions: [{ id: 'x1', session: '2026-11-30', symbol: 'SPY', side: 'buy', quantity: 1, price: 790, value: 790, fees: 0, realizedPnl: null }],
  curve: [{ date: '2026-11-30', equity: 5000 }, { date: '2026-12-01', equity: 4950 }, { date: '2026-12-02', equity: 4937.5 }],
  benchmark: { symbol: 'SPY', returnPct: -1.1, curve: [{ date: '2026-11-30', equity: 5000 }, { date: '2026-12-02', equity: 4945 }] },
  activity: [{ at: '2026-12-02T21:05:00Z', kind: 'held_by_risk', summary: 'Risk check held the trade', reason: 'execution_moderate' }],
})

describe('platform bot results components', () => {
  it('says plainly when a bot has no trades yet, instead of showing a 0% return', () => {
    render(<PlatformBotSummary bot={base} compact />)
    const s = screen.getByTestId('platform-bot-summary')
    expect(s).toHaveAttribute('data-history', 'no_trades')
    expect(within(s).getByTestId('platform-bot-return')).toHaveTextContent('No trades yet')
    expect(s).toHaveTextContent('Paper trading · Running')
    expect(s).toHaveTextContent('watching since Nov 30, 2026 (3 sessions)')
  })

  it('labels limited and established histories', () => {
    expect(historyNote({ ...base, historyState: 'limited', sessionsTracked: 4 })).toMatch(/Early record · 4 sessions .* too short to judge/)
    expect(historyNote({ ...base, historyState: 'established', sessionsTracked: 40 })).toMatch(/^Recorded since .* 40 sessions/)
    expect(historyNote(null)).toBe('Not running yet')
  })

  it('renders a full record: KPIs, chart, holdings, transactions and activity', () => {
    render(<RecordedPerformance bot={traded} />)
    expect(screen.getByTestId('recorded-return')).toHaveTextContent('−1.25%')
    expect(screen.getByTestId('recorded-chart')).toBeInTheDocument()
    expect(within(screen.getByTestId('holdings-table')).getByText('SPY')).toBeInTheDocument()
    expect(within(screen.getByTestId('transactions-table')).getByText('Buy')).toBeInTheDocument()
    expect(within(screen.getByTestId('activity-list')).getByText('Held by risk check')).toBeInTheDocument()
    expect(screen.getByTestId('recorded-history-note')).toHaveTextContent('Early record')
    const latest = screen.getByTestId('recorded-latest-check')
    expect(latest).toHaveTextContent('Latest check')
    expect(latest).toHaveTextContent('No trade — order confidence did not meet the safety threshold.')
    expect(latest).not.toHaveTextContent(/execution|risk/i)
  })

  it('explains each latest outcome in plain words', () => {
    const say = (kind, summary, reason = null) => explainLatest({ kind, summary, reason })
    expect(say('order', 'Created buy execution for SPY')).toBe('Bought SPY — its conditions were met.')
    expect(say('decision', '[SELL] NVDA (70%): breakdown below trend')).toBe('Decided to sell NVDA.')
    expect(say('waiting', 'Rule "SPY uptrend" blocked: trend_filter_regime_mismatch', 'trend_filter_regime_mismatch')).toBe('No trade — the market isn’t in an uptrend.')
    expect(say('waiting', 'Rule "Momentum" blocked: price_change_rise_not_met', 'price_change_rise_not_met')).toBe('No trade — the price hasn’t moved enough yet.')
    expect(say('waiting', 'No ranked Alpha prediction for SPY')).toBe('No trade — there’s no research signal for this stock.')
    expect(say('waiting', 'Once per session', 'acted_this_session')).toBe('No trade — it already traded today.')
    expect(say('waiting', 'Rule "X" blocked: something_new', 'something_new')).toBe('No trade — its conditions weren’t met.')
    expect(say('held_by_risk', 'Risk check held the trade', 'exposure_high')).toBe('No trade — the safety check didn’t allow it.')
    expect(say('error', 'whatever')).toBe('The check couldn’t be completed.')
  })

  it('translates raw activity reason codes into plain English and deduplicates same-day entries', () => {
    expect(explainActivity({ kind: 'waiting', summary: 'Rule "SPY uptrend" blocked: trend_filter_not_confirmed', reason: 'trend_filter_not_confirmed' })).toBe('Market isn’t in an uptrend')
    expect(explainActivity({ kind: 'waiting', summary: 'No ranked Alpha prediction for SPY', reason: 'no_research_prediction' })).toBe('No verified Alpha Engine signal for SPY')
    const cleaned = cleanActivityRows([
      { at: '2026-12-03T05:44:00Z', kind: 'waiting', summary: 'Rule "SPY uptrend" blocked: trend_filter_not_confirmed', reason: 'trend_filter_not_confirmed' },
      { at: '2026-12-02T21:00:00Z', kind: 'waiting', summary: 'Rule "SPY uptrend" blocked: trend_filter_not_confirmed', reason: 'trend_filter_not_confirmed' },
      { at: '2026-12-02T16:00:00Z', kind: 'waiting', summary: 'Rule "SPY uptrend" blocked: trend_filter_not_confirmed', reason: 'trend_filter_not_confirmed' },
      { at: '2026-12-01T21:00:00Z', kind: 'waiting', summary: 'Rule "SPY uptrend" blocked: trend_filter_not_confirmed', reason: 'trend_filter_not_confirmed' },
    ])
    expect(cleaned.length).toBeLessThanOrEqual(3)
    expect(cleaned[0].text).toBe('Market isn’t in an uptrend')
  })

  it('renders compact empty states and omits empty chart and empty transaction table when nothing is recorded yet', () => {
    render(<RecordedPerformance bot={detail()} />)
    expect(screen.queryByTestId('recorded-chart')).not.toBeInTheDocument()
    expect(screen.queryByTestId('recorded-chart-empty')).not.toBeInTheDocument()
    expect(screen.getByTestId('recorded-return')).toHaveTextContent('—No trades yet')
    expect(screen.getByTestId('holdings-empty')).toHaveTextContent('No open positions — holding cash only.')
    expect(screen.getByTestId('transactions-empty')).toHaveTextContent('No simulated transactions recorded yet.')
    expect(screen.queryByTestId('transactions-table')).not.toBeInTheDocument()
    expect(screen.getByTestId('activity-empty')).toHaveTextContent('No activity recorded yet.')
    expect(screen.getByTestId('recorded-latest-check')).toHaveTextContent('Checked — nothing to report yet.')

    cleanup()
    render(<RecordedPerformance bot={detail({
      latestEvaluation: {
        session: '2026-12-03',
        outcome: 'hold',
        reasonCode: 'cadence_not_due',
        humanSummary: 'Reviewed 8 curated symbols; weekly schedule not due today.'
      }
    })} />)
    expect(screen.getByTestId('recorded-latest-check')).toHaveTextContent('Reviewed 8 curated symbols; weekly schedule not due today.')
  })
})

describe('website integration', () => {
  beforeEach(() => { get.mockReset() })

  it('home features the AI bot first, then the most active bots', () => {
    const ids = featuredBots([
      { ...base, templateId: 'a', name: 'A', transactionCount: 0 },
      { ...base, templateId: 'b', name: 'B', transactionCount: 5 },
      { ...base, templateId: 'ai', name: 'AI', kind: 'ai', transactionCount: 0 },
      { ...base, templateId: 'c', name: 'C', transactionCount: 2 },
    ]).map((b) => b.templateId)
    expect(ids).toEqual(['ai', 'b', 'c'])
  })

  it('home section shows recorded bot results and links to each bot', async () => {
    get.mockImplementation(async (url) => (url === '/public/platform-bots' ? { bots: [base, traded] } : null))
    render(<MemoryRouter><LiveBotsSection /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: 'TradeLoom bot performance' })).toBeInTheDocument()
    const cards = await screen.findAllByTestId('public-result-card')
    expect(cards).toHaveLength(2)
    expect(within(cards[0]).getByRole('link', { name: /View results/ })).toHaveAttribute('href', '/strategies/tmpl_momentum_buy#recorded')
    expect(screen.getByText(/including losses/)).toBeInTheDocument()
  })

  it('home section degrades to a notice when results are unavailable', async () => {
    get.mockImplementation(async () => { throw new Error('down') })
    render(<MemoryRouter><LiveBotsSection /></MemoryRouter>)
    expect(await screen.findByText(/Performance data is temporarily unavailable/)).toBeInTheDocument()
  })

  it('strategy cards carry the recorded line, and strategies without a bot say so', async () => {
    get.mockImplementation(async (url) => {
      if (url === '/public/platform-bots') return { bots: [traded] }
      if (url === '/public/strategies') return [
        { templateId: 'tmpl_momentum_buy', name: 'Momentum Buy', windows: { '5Y': { status: 'ok', symbolsTested: 2, medianReturnPct: 4, medianBuyAndHoldPct: 6 } } },
        { templateId: 'tmpl_other', name: 'Other', windows: {} },
      ]
      return null
    })
    render(<MemoryRouter><StrategiesIndex /></MemoryRouter>)
    await waitFor(() => expect(screen.getAllByTestId('strategy-card-recorded')).toHaveLength(2))
    const [withBot, without] = screen.getAllByTestId('strategy-card-recorded')
    expect(withBot).toHaveTextContent('−1.25%')
    expect(without).toHaveTextContent('No TradeLoom paper bot runs this strategy yet.')
  })

  it('strategy detail shows the recorded paper simulation before historical performance, and labels each', async () => {
    get.mockImplementation(async (url) => {
      if (url === '/public/platform-bots/tmpl_momentum_buy') return traded
      if (url.startsWith('/public/strategies/')) return {
        templateId: 'tmpl_momentum_buy', name: 'Momentum Buy', workshopAvailable: true, description: 'x',
        version: { id: 'sv_1', current: true, published: true, firstSession: '2026-11-20', backtestable: true },
        definition: { config: { direction: 'buy' }, rules: [] }, assumptions: [],
        summary: { '5Y': { status: 'ok', symbolsTested: 1, symbolsTraded: 1, medianReturnPct: 4, medianBuyAndHoldPct: 6, beatBuyAndHold: 0, trades: 2 } },
        results: [{ symbol: 'SPY', window: '5Y', status: 'ok', results: { capital: 10000, metrics: { returnPct: 4, trades: 2, winRate: 0.5, maxDrawdown: { pct: 5 } }, buyAndHold: { returnPct: 6 } } }],
        versions: [],
        standard: { windows: ['5Y', '1Y', 'forward'] }, resultTypes: { '5Y': 'historical_backtest', '1Y': 'historical_backtest', forward: 'forward_replay' },
      }
      return null
    })
    render(<MemoryRouter initialEntries={['/strategies/tmpl_momentum_buy']}><Routes><Route path="/strategies/:templateId" element={<StrategyDetail />} /></Routes></MemoryRouter>)
    const recorded = await screen.findByTestId('recorded-section')
    expect(within(recorded).getByRole('heading', { name: 'Performance' })).toBeInTheDocument()
    expect(await within(recorded).findByTestId('recorded-performance')).toBeInTheDocument()
    expect(screen.getByTestId('backtest-label')).toHaveTextContent('Historical backtest')
    expect(screen.getByRole('button', { name: 'Since published (replay)' })).toBeInTheDocument()
    // recorded results come first in the page
    expect(recorded.compareDocumentPosition(screen.getByTestId('backtest-label')) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('strategy detail omits the recorded section when no platform bot runs the strategy', async () => {
    get.mockImplementation(async (url) => {
      if (url.startsWith('/public/platform-bots/')) throw Object.assign(new Error('HTTP 404'), { status: 404 })
      return { templateId: 'tmpl_x', name: 'X', description: 'x', version: { id: 'sv_1', current: true, backtestable: true }, definition: { config: {}, rules: [] }, assumptions: [], summary: {}, results: [], versions: [] }
    })
    render(<MemoryRouter initialEntries={['/strategies/tmpl_x']}><Routes><Route path="/strategies/:templateId" element={<StrategyDetail />} /></Routes></MemoryRouter>)
    await screen.findByTestId('strategy-detail')
    await waitFor(() => expect(screen.queryByTestId('recorded-section')).toBeNull())
  })
})
