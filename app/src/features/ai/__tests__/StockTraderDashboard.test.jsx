import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import StockTraderDashboard from '../StockTraderDashboard'
import { get } from '../../../api/client'

vi.mock('../../../api/client', () => ({ get: vi.fn() }))
beforeEach(() => vi.clearAllMocks())

describe('AI Trader public showcase', () => {
  it('presents both existing bots and planned concepts without inventing results', async () => {
    get.mockResolvedValue({ status:'not_initialized', simulated:true })
    render(<StockTraderDashboard />)
    expect(screen.getByTestId('ai-trading-introduction')).toHaveTextContent('What is AI trading?')
    expect(screen.getByTestId('ai-bot-select-flagship')).toHaveTextContent('Flagship AI Trader')
    expect(screen.getByTestId('ai-bot-select-personal')).toHaveTextContent('Personal AI Trader')
    expect(await screen.findByTestId('flagship-uninitialized')).toHaveTextContent('no verified paper-trading results')
    expect(screen.queryByTestId('flagship-performance')).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('ai-bot-select-catalyst'))
    expect(screen.getByTestId('planned-ai-bot')).toHaveTextContent('no active bot')
    expect(screen.queryByTestId('flagship-uninitialized')).not.toBeInTheDocument()
    expect(get).toHaveBeenCalledWith('/public/ai-stock-trader')
    expect(get).not.toHaveBeenCalledWith('/ai/personal-trader')
  })

  it('keeps research proposals separate from recorded paper orders', async () => {
    get.mockResolvedValue({
      status:'paused',capitalAllocated:10000,performance:null,positions:[],orders:[],
      research:[{
        id:'research-1',asOfSession:'2026-11-25',createdAt:'2026-11-25T22:00:00Z',
        model:'mock',marketSummary:'No sufficient setup',
        investigation:{focus:'Compare eligible opportunities',toolsUsed:['get_stock_metrics'],toolCalls:1,modelCalls:2,priorResearchCycles:1},
        decisions:[{symbol:'AAPL',action:'HOLD',confidence:.6,thesis:'Wait',evidence:[],risks:[]}]
      }]
    })
    render(<StockTraderDashboard />)
    expect(await screen.findByTestId('trader-story-overview')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:'Research',exact:true}))
    expect(screen.getByText('No sufficient setup')).toBeInTheDocument()
    expect(screen.getByTestId('flagship-investigation')).toHaveTextContent('Compare eligible opportunities')
    expect(screen.getByTestId('flagship-investigation')).toHaveTextContent('Model calls: 2')
    expect(screen.getByText(/not a calibrated probability/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:'Trades & holdings'}))
    expect(screen.getByTestId('flagship-no-positions')).toBeInTheDocument()
    expect(screen.getByTestId('flagship-no-orders')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button',{name:'Decisions',exact:true}))
    expect(screen.getByTestId('trader-decision-journal')).toHaveTextContent('AAPL')
  })

  it('shows why a position is open and why it was closed', async () => {
    get.mockResolvedValue({
      status: 'paused', capitalAllocated: 10000, performance: null, orders: [], research: [],
      positions: [{ symbol: 'AAPL', quantity: 2, lastPrice: 101, marketValue: 202, unrealizedPnl: 2, whyOpen: 'Filing supported the entry' }],
      positionTheses: [
        { id: 'AAPL:fill-1', symbol: 'AAPL', status: 'open', evidenceReferences: [{ source: 'filing', sourceItemId: '10q-aapl', asOf: '2026-11-20' }] },
        { id: 'MSFT:fill-1', symbol: 'MSFT', status: 'closed', whyClosed: 'The case no longer held', evidenceReferences: [{ source: 'news', sourceItemId: 'msft-close', asOf: '2026-11-21' }] }
      ]
    })
    render(<StockTraderDashboard />)
    await screen.findByTestId('trader-story-overview')
    fireEvent.click(screen.getByRole('button', { name: 'Trades & holdings' }))
    expect(screen.getByTestId('position-thesis')).toHaveTextContent('Why this position is open: AAPL. Filing supported the entry')
    expect(screen.getByTestId('position-thesis')).toHaveTextContent('Why it was closed: MSFT. The case no longer held')
    expect(screen.getByTestId('position-thesis')).toHaveTextContent('filing · 10q-aapl · 2026-11-20')
    expect(screen.getByTestId('position-thesis')).toHaveTextContent('news · msft-close · 2026-11-21')
  })

  it('shows the same paused status as the personal bot', async () => {
    get.mockResolvedValue({
      status: 'paused', capitalAllocated: 10000, performance: null, orders: [], research: [], positions: [],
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
          account: 'Simulated account. AI is not using a brokerage account.'
        }
      }
    })
    render(<StockTraderDashboard />)
    expect(await screen.findByTestId('ai-bot-brief')).toHaveTextContent('Simulated account. AI is not using a brokerage account.')
    expect(screen.getByTestId('ai-bot-brief')).toHaveTextContent('1 order already queued still settles at the next open, 9:50 a.m. ET')
    expect(screen.getByTestId('ai-bot-brief')).toHaveTextContent('No live-trading control is offered.')
  })

  it('shows an error rather than stale or invented data', async () => {
    get.mockRejectedValue(new Error('unavailable'))
    render(<StockTraderDashboard />)
    expect(await screen.findByRole('alert')).toHaveTextContent('temporarily unavailable')
  })
})