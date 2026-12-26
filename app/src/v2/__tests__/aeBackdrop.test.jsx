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

describe('Next 5 days (Alpha Engine) in the Live context strip', () => {
  it('labels the range as a forecast and the up-share as the past, with the test record in the tooltip', () => {
    render(<ContextStrip day={BASE_DAY} ticker="NVDA" levels={null} aeContext={NVDA_AE} />)
    const cell = screen.getByTestId('context-ae-backdrop')
    expect(within(cell).getByText(/Next 5 days/)).toBeInTheDocument()
    expect(cell).toHaveTextContent('$126.10 – $144.30 (forecast)')
    expect(cell).toHaveTextContent('Past: rose in 54% of 84 similar weeks')
    expect(cell).toHaveAttribute('title', expect.stringContaining('Forecast range for the close 5 trading days ahead.'))
    expect(cell.getAttribute('title')).not.toMatch(/%/)
    expect(cell).not.toHaveTextContent(/Calm VIX|n=|Regime|5d 80%/)
    fireEvent.click(within(cell).getByRole('button', { name: 'About aeBackdrop' }))
    expect(within(cell).getByRole('tooltip')).toHaveTextContent(/history, not a prediction/)
  })

  it('shows only the past when there is no forecast range', () => {
    const spyAe = { symbol: 'SPY', asOfSession: '2026-12-18', covered: true, status: 'available', priceRange: null,
      baseRate: { horizonSessions: 5, episodes: 110, insufficient: false, pctUp: 52 }, regime: { label: 'uptrend' } }
    render(<ContextStrip day={BASE_DAY} ticker="SPY" levels={null} aeContext={spyAe} />)
    const cell = screen.getByTestId('context-ae-backdrop')
    expect(cell).toHaveTextContent('Past: rose in 52% of 110 similar weeks')
    expect(cell).not.toHaveTextContent('forecast')
  })

  it('says Not covered for an added stock and never asks Alpha Engine about it', async () => {
    const calls = []
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      calls.push(url.pathname)
      return { ok: true, status: 200, json: async () => ({ data: { symbol: 'COIN', bars: [], prior: [], levels: {} } }) }
    })
    render(<LiveView day={BASE_DAY} ticker="COIN" onTicker={() => {}} selected={null} actions={{}} />)
    expect(within(screen.getByTestId('context-ae-backdrop')).getByText('Not covered')).toBeInTheDocument()
    await waitFor(() => expect(calls).toContain('/api/v2/chart'))
    expect(calls).not.toContain('/api/v2/market-context')
  })

  it('says it couldn’t check on error or timeout, without breaking Live', async () => {
    const { rerender } = render(<ContextStrip day={BASE_DAY} ticker="NVDA" levels={null} aeContext={{ symbol: 'NVDA', covered: true, status: 'unavailable', reason: 'timeout' }} />)
    expect(within(screen.getByTestId('context-ae-backdrop')).getByText('Couldn’t check')).toBeInTheDocument()
    rerender(<ContextStrip day={BASE_DAY} ticker="NVDA" levels={null} aeError={new Error('502')} />)
    expect(within(screen.getByTestId('context-ae-backdrop')).getByText('Couldn’t check')).toBeInTheDocument()
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/v2/market-context') return { ok: false, status: 502, statusText: 'Bad Gateway', json: async () => ({ error: { message: 'AE down' } }) }
      return { ok: true, status: 200, json: async () => ({ data: { symbol: 'NVDA', bars: [], prior: [], levels: { typicalRange: 4.5, typicalSessions: 20 } } }) }
    })
    render(<LiveView day={BASE_DAY} ticker="NVDA" onTicker={() => {}} selected={null} actions={{}} />)
    expect(await screen.findByText('$4.50 high-to-low')).toBeInTheDocument()
    expect(within(screen.getAllByTestId('context-ae-backdrop').at(-1)).getByText('Couldn’t check')).toBeInTheDocument()
  })
})
