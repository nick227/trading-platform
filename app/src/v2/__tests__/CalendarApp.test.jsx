import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import App from '../../App.jsx'

const USER = { id: 'u1', email: 'owner@example.test', fullName: 'Owner' }
const SYMBOLS = ['SPY', 'QQQ']

function dayPayload(session, overrides = {}) {
  return {
    session, today: '2026-12-21', now: '2026-12-21T15:15:00.000Z', marketOpen: true,
    calendar: session === '2026-12-20' ? null : { openAt: `${session}T14:30:00.000Z`, closeAt: `${session}T21:00:00.000Z`, earlyClose: false },
    feed: { overall: 'NO_FEED', symbols: SYMBOLS.map((symbol) => ({ symbol, state: 'NO_FEED', ageMs: null, lastPrice: null, lastObservedAt: null })) },
    plan: { published: false, predictions: [] }, events: [],
    risk: { riskPerTradeCents: 10000, dailyLossLimitCents: 25000, maxTradesPerDay: 3, maxConsecutiveLosses: 2, autoFlattenAtCt: '14:55',
      realizedPnlCents: 0, lossBudgetLeftCents: 25000, tradesTaken: 0, tradesLeft: 3, consecutiveLosses: 0, locked: false, lockReason: null, usingDefaults: true },
    ...overrides,
  }
}

function monthPayload(month) {
  const days = Array.from({ length: 31 }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay()
    return { date, isSession: dow > 0 && dow < 6 && date !== '2026-12-25', earlyClose: date === '2026-12-24', isToday: date === '2026-12-21',
      isPast: date < '2026-12-21', ideas: 0, trades: 0, realizedPnlCents: date === '2026-12-18' ? 8500 : null, locked: false }
  })
  return { month, today: '2026-12-21', days }
}

function mockApi({ signedIn = true, day = {} } = {}) {
  const calls = []
  globalThis.fetch = vi.fn(async (input) => {
    const url = new URL(String(input), 'http://localhost')
    calls.push(url.pathname + url.search)
    const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
    if (url.pathname === '/api/auth/me') return signedIn ? json(USER) : json({ error: 'unauthorized' }, 401)
    if (url.pathname === '/api/v2/day') return json({ data: dayPayload(url.searchParams.get('session') ?? '2026-12-21', day) })
    if (url.pathname === '/api/v2/month') return json({ data: monthPayload(url.searchParams.get('month')) })
    return json({ error: 'not found' }, 404)
  })
  return calls
}

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-21T15:15:00Z') }) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('v2 calendar shell', () => {
  it('shows sign-in when there is no session', async () => {
    mockApi({ signedIn: false })
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('renders the three columns with honest empty states', async () => {
    mockApi()
    render(<App />)
    expect(await screen.findByText('Mon, Dec 21')).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).getByText('Budget left: $250 · 3 trades left')).toBeInTheDocument()
    expect(within(screen.getByRole('banner')).getByText('NO FEED')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('No ideas published for this day yet')
    expect(screen.getByRole('button', { name: /Close all open trades at 2:55 PM/ })).toBeInTheDocument()
    expect(screen.getByText('NOW · 9:15 AM')).toBeInTheDocument()
    const details = screen.getByRole('region', { name: 'Details' })
    expect(within(details).getByText('Today’s Summary')).toBeInTheDocument()
    expect(within(details).getByText('No ideas published yet')).toBeInTheDocument()
    expect(await screen.findByText('December 2026')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Ask or paste news…')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Summarize my day' })).toBeDisabled()
    expect(screen.getByLabelText('Legend')).toHaveTextContent('Ideas only')
  })

  it('shows one Market closed chip outside session hours', async () => {
    mockApi({ day: { marketOpen: false } })
    render(<App />)
    const banner = await screen.findByRole('banner')
    expect(await within(banner).findByText('Market closed')).toBeInTheDocument()
    expect(within(banner).queryByText('NO FEED')).toBeNull()
  })

  it('jumps to a picked day and says when the market is closed', async () => {
    const calls = mockApi()
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '2026-12-20 (market closed)' }))
    expect(await screen.findByText(/Market closed — Sun, Dec 20 is not a trading day/)).toBeInTheDocument()
    expect(calls).toContain('/api/v2/day?session=2026-12-20')
  })

  it('opens idea details with plain-English evidence', async () => {
    mockApi({ day: { plan: { published: true, predictions: [{ id: 'p1', symbol: 'SPY', setupId: 'orb', setupVersion: 'v1', source: 'backfill',
      windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z', publishedAt: '2026-12-21T13:55:00Z', frozenAt: '2026-12-21T13:55:00Z',
      rules: {}, evidence: { n: 14, validated: false } }] } } })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /SPY — Morning Breakout/ }))
    const details = screen.getByRole('region', { name: 'Details' })
    expect(within(details).getByText('Practice test · only 14 past examples')).toBeInTheDocument()
    expect(within(details).getByRole('button', { name: 'Skip this idea' })).toBeDisabled()
  })
})
