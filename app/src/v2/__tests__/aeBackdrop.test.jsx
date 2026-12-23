import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { ContextStrip, LiveView } from '../LiveView.jsx'

const BASE_DAY = {
  session: '2026-12-21',
  today: '2026-12-21',
  now: '2026-12-21T15:15:00.000Z',
  marketOpen: true,
  events: [],
  risk: { lossBudgetLeftCents: 25000 },
  earnings: { items: [{ symbol: 'NVDA', date: '2027-02-25' }] },
  feed: {
    symbols: [
      { symbol: 'NVDA', tier: 'core', earningsChecked: true, state: 'LIVE', lastPrice: 135.5 },
      { symbol: 'SPY', tier: 'core', earningsChecked: true, state: 'LIVE', lastPrice: 601.5 },
      { symbol: 'COIN', tier: 'expanded', earningsChecked: false, state: 'LIVE', lastPrice: 245.1 },
    ],
  },
}

const NVDA_AE = {
  symbol: 'NVDA',
  session: '2026-12-21',
  asOfSession: '2026-12-18',
  covered: true,
  status: 'available',
  reason: null,
  priceRange: {
    horizonSessions: 5,
    featureSession: '2026-12-18',
    close: 135.2,
    lower80: 126.1,
    upper80: 144.3,
    width80Pct: 13.5,
    coverage80Pct: 79,
  },
  baseRate: {
    horizonSessions: 5,
    view: 'full',
    episodes: 84,
    insufficient: false,
    pctUp: 54,
    summary: 'Historically, situations like today’s rose 54% of the time over 5 sessions.',
  },
  regime: { label: 'uptrend', close: 135.2 },
  regimeTag: {
    status: 'available',
    label: 'Uptrend · Calm VIX',
    detail: 'AE daily · 5d episodes n=84 · descriptive, not a forecast',
    tone: 'up',
    source: 'alpha_engine',
    horizon: 'multi_session',
    descriptiveOnly: true,
    asOfSession: '2026-12-18',
  },
}

afterEach(() => vi.restoreAllMocks())

describe('Backdrop (AE) in /live ContextStrip', () => {
  it('renders 5-session range, base rate, and ? tooltip distinguishing AE backdrop from intraday IEX levels', () => {
    render(<ContextStrip day={BASE_DAY} ticker="NVDA" levels={null} aeContext={NVDA_AE} />)
    const cell = screen.getByTestId('context-ae-backdrop')
    expect(within(cell).getByText(/Backdrop \(AE\)/)).toBeInTheDocument()
    expect(within(cell).getByText(/5d 80%: \$126\.10 – \$144\.30/)).toBeInTheDocument()
    expect(within(cell).getByText('Base rate: 54% up (5d, n=84)')).toBeInTheDocument()
    const tag = within(cell).getByTestId('regime-backdrop-tag')
    expect(tag).toHaveAttribute('data-status', 'available')
    expect(tag).toHaveTextContent('Uptrend · Calm VIX')

    fireEvent.click(within(cell).getByRole('button', { name: 'About aeBackdrop' }))
    expect(within(cell).getByRole('tooltip')).toHaveTextContent(/Multi-session Alpha Engine backdrop/i)
    expect(within(cell).getByRole('tooltip')).toHaveTextContent(/Separate from intraday IEX chart levels/i)
  })

  it('renders base rate and regime for a core ETF without a forecast price range', () => {
    const spyAe = {
      symbol: 'SPY',
      session: '2026-12-21',
      asOfSession: '2026-12-18',
      covered: true,
      status: 'available',
      priceRange: null,
      baseRate: { horizonSessions: 5, view: 'full', episodes: 110, insufficient: false, pctUp: 52, summary: null },
      regime: { label: 'uptrend', close: 601.5 },
    }
    render(<ContextStrip day={BASE_DAY} ticker="SPY" levels={null} aeContext={spyAe} />)
    const cell = screen.getByTestId('context-ae-backdrop')
    expect(within(cell).getByText(/Base rate: 52% up \(5d\)/)).toBeInTheDocument()
    expect(within(cell).getByText('n=110 · uptrend')).toBeInTheDocument()
  })

  it('gracefully shows Not checked / Core 10 only for expanded tickers and skips /api/v2/market-context', async () => {
    const calls = []
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      calls.push(url.pathname)
      return { ok: true, status: 200, json: async () => ({ data: { symbol: 'COIN', bars: [], prior: [], levels: {} } }) }
    })
    render(<LiveView day={BASE_DAY} ticker="COIN" onTicker={() => {}} selected={null} actions={{}} />)
    const cell = screen.getByTestId('context-ae-backdrop')
    expect(within(cell).getByText('Not checked · Core 10 only')).toBeInTheDocument()
    expect(within(cell).getByTestId('regime-backdrop-tag')).toHaveAttribute('data-status', 'not_checked')
    await waitFor(() => expect(calls).toContain('/api/v2/chart'))
    expect(calls).not.toContain('/api/v2/market-context')
  })

  it('degrades cleanly on error and timeout without breaking LiveView', async () => {
    const { rerender } = render(
      <ContextStrip
        day={BASE_DAY}
        ticker="NVDA"
        levels={null}
        aeContext={{ symbol: 'NVDA', covered: true, status: 'unavailable', reason: 'timeout' }}
      />,
    )
    let cell = screen.getByTestId('context-ae-backdrop')
    expect(within(cell).getByText(/Couldn’t check/)).toBeInTheDocument()
    expect(within(cell).getByText('Timed out')).toBeInTheDocument()

    rerender(<ContextStrip day={BASE_DAY} ticker="NVDA" levels={null} aeError={new Error('502')} />)
    cell = screen.getByTestId('context-ae-backdrop')
    expect(within(cell).getByText(/Couldn’t check/)).toBeInTheDocument()

    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/v2/market-context') {
        return { ok: false, status: 502, statusText: 'Bad Gateway', json: async () => ({ error: { message: 'AE down' } }) }
      }
      return { ok: true, status: 200, json: async () => ({ data: { symbol: 'NVDA', bars: [], prior: [], levels: { typicalRange: 4.5, typicalSessions: 20 } } }) }
    })
    render(<LiveView day={BASE_DAY} ticker="NVDA" onTicker={() => {}} selected={null} actions={{}} />)
    expect(await screen.findByText('$4.50 high-to-low')).toBeInTheDocument()
    const cells = screen.getAllByTestId('context-ae-backdrop')
    expect(within(cells.at(-1)).getByText(/Couldn’t check/)).toBeInTheDocument()
  })
})
