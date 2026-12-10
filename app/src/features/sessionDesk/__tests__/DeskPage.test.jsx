import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DeskPage from '../DeskPage'

const getMock = vi.fn()
const setParamsMock = vi.fn()
let currentSearch = ''

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    Link: ({ to, children, ...rest }) => <a href={to} {...rest}>{children}</a>,
    useSearchParams: () => [new URLSearchParams(currentSearch), setParamsMock]
  }
})

vi.mock('../../../api/client', () => ({
  get: (...args) => getMock(...args)
}))

afterEach(() => {
  vi.clearAllMocks()
  currentSearch = ''
  document.body.innerHTML = ''
})

const populatedDesk = {
  date: '2026-12-09',
  market: {
    granularity: 'daily_close',
    asOf: '2026-12-08T00:00:00.000Z',
    quotes: [
      { symbol: 'SPY', price: 724.36 },
      { symbol: 'QQQ', price: 672.16 }
    ]
  },
  morning: {
    sessionDate: '2026-12-09',
    headline: 'Market recovery remains limited',
    evidenceSummary: 'Historical research has not established whether prices are more likely to rise or fall under these conditions.',
    messages: [
      {
        id: 'market-posture',
        headline: 'Market recovery remains limited',
        body: 'SPY gained 0.45% yesterday but remains below its recent 20-day and 200-day price averages.'
      },
      {
        id: 'historical-volatility',
        headline: 'Larger price swings',
        body: 'Similar historical markets experienced wider price movements than usual over the following five days.'
      }
    ],
    findings: [
      {
        id: 'f1',
        title: '10-Year Minus 2-Year Treasury Spread Release',
        author: 'Victor',
        publishedAt: '2026-12-08T02:30:56.000Z',
        summary: 'The 10Y-2Y spread stands at 0.22%.',
        href: '/research/f1'
      }
    ],
    upcomingWatches: [
      {
        id: 'w1',
        title: 'December CPI release',
        ownerId: 'Maya',
        dueSession: '2026-12-12',
        original: { expectation: 'CPI release does not trigger a regime change unless SPY trend shifts.' }
      }
    ]
  },
  setupResearch: {
    liquidity_sweep_fade: {
      setupId: 'liquidity_sweep_fade',
      evidenceClass: 'educational_only',
      evidenceLabel: 'Educational example',
      statusHeadline: 'Not measured on daily closes',
      todaySummary: 'Identifying this pattern requires intraday price history.',
      historicalSummary: 'No historical results are available for this pattern yet.',
      caveat: null
    },
    value_reclaim_mean_reversion: {
      setupId: 'value_reclaim_mean_reversion',
      evidenceClass: 'historical_observation',
      evidenceLabel: 'Measured on daily closing prices',
      studyPeriod: 'November 2025 – December 2026',
      statusHeadline: 'Pattern not observed on December 8',
      todaySummary: 'SPY closed below its average price over the previous 20 trading days ($724.36 vs. $728.10 average).',
      dailyNote: 'SPY closed below its 20-day average on December 8, so there was no reclaim.',
      historicalSummary: 'Prices rose more often after a Reclaim than during ordinary SPY sessions.',
      sampleNote: 'Measured after five trading days. Limited historical sample.',
      caveat: 'Past patterns do not guarantee future results.',
      stats: {
        sampleSize: 14,
        positive5dRate: 0.64,
        avg5dReturn: 0.0062,
        avgAbs5dMove: 0.014,
        baselinePositive5dRate: 0.58,
        baselineAvg5dReturn: 0.0041
      }
    }
  },
  history: [
    {
      session: '2026-12-08',
      close: 724.36,
      changePct: '+0.45%',
      regime: 'risk_off',
      setupChecks: {
        observed: [],
        notObserved: ['Reclaim', 'Breakout', 'Volatility Compression'],
        notEvaluated: ['Bounce', 'Rejection', 'Opening Balance'],
        insufficientHistory: false
      },
      editorialHeadline: 'Market recovers following prior weakness',
      summary: 'SPY rebounded +0.45% to $724.36 while remaining in a risk-off regime.',
      expectations: [
        {
          id: 'exp1',
          title: 'Daily volatility check',
          original: { expectation: 'Volatility remains elevated above 20.' },
          assessment: { status: 'supported', outcome: 'VIX closed at 21.8.' }
        }
      ]
    }
  ]
}

describe('DeskPage Daily Research', () => {
  it('prominently identifies SPY, opens with principal conclusion, places chart above attributed feed, and preserves history', async () => {
    getMock.mockImplementation((url) => {
      if (url.startsWith('/dashboard/daily-desk')) return Promise.resolve(populatedDesk)
      if (url.startsWith('/dashboard/digest')) return Promise.resolve({ voices: [], movers: [], thread: null })
      return Promise.resolve({})
    })

    render(<DeskPage />)

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Daily Setups', level: 1 })).toBeInTheDocument())
    expect(screen.getByText(/Apply common trading setups to current market conditions/i)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'S&P 500 ETF (SPY)' })).toBeInTheDocument()
    expect(screen.getByText('$724.36')).toBeInTheDocument()
    expect(screen.getAllByText('+0.45%').length).toBeGreaterThan(0)
    expect(screen.getByText('December 8 closing price')).toBeInTheDocument()
    expect(screen.queryByText(/QQQ/)).not.toBeInTheDocument()

    // Section order and attributed Daily Updates restored
    expect(screen.getByRole('heading', { name: 'Select a Setup' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Daily Updates' })).toBeInTheDocument()
    // Generic posture/direction lines are no longer published as updates
    expect(screen.queryByText('Market recovery remains limited')).not.toBeInTheDocument()
    expect(screen.queryByText('No clear direction')).not.toBeInTheDocument()
    expect(screen.getByText('SPY closed below its 20-day average on December 8, so there was no reclaim.')).toBeInTheDocument()
    // Statistics are not repeated inside daily messages
    expect(screen.queryByText(/similar past examples/i)).not.toBeInTheDocument()
    expect(screen.getAllByText('December 8 · After market close').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Previous Results' })).toBeInTheDocument()

    // Latest observation, then Reclaim vs. Overall market comparison table
    expect(screen.getByText('Pattern not observed on December 8')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Historical Results' })).toBeInTheDocument()
    expect(screen.getByText(/Prices rose more often after a Reclaim than during ordinary SPY sessions/)).toBeInTheDocument()
    expect(screen.getByText(/14 examples · November 2025 – December 2026/)).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'All sessions' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Reclaim' })).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'Price increased' })).toBeInTheDocument()
    expect(screen.getByText('64%')).toBeInTheDocument()
    expect(screen.getByText('58%')).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'Average price change' })).toBeInTheDocument()
    expect(screen.getByText(/Limited historical sample/)).toBeInTheDocument()
    expect(screen.getByText('None of the 3 daily setups observed · Expectation: Supported')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Browse all/i })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Bounce/i }))
    expect(screen.getByRole('heading', { name: 'Bounce', level: 3 })).toBeInTheDocument()
    expect(screen.getByText('Not measured on daily closes')).toBeInTheDocument()

    // Attributed feed
    expect(screen.getAllByText('Alpha Engine').length).toBeGreaterThan(0)
    expect(screen.getByText('Victor')).toBeInTheDocument()
    expect(screen.getByText('Maya')).toBeInTheDocument()
  })
})
