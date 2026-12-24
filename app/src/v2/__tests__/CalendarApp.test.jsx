import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent } from '@testing-library/react'
import { resetSessionCache } from '../../api/profileClient.js'
import App from '../../App.jsx'
import * as deskAudio from '../utils/deskAudio.js'

const USER = { id: 'u1', email: 'owner@example.test', fullName: 'Owner' }
const SYMBOLS = ['SPY', 'QQQ']

function dayPayload(session, overrides = {}) {
  return {
    session, today: '2026-12-21', previousSession: '2026-12-18', now: '2026-12-21T15:15:00.000Z', marketOpen: true,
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

function mockApi({ signedIn = true, day = {}, routes = {} } = {}) {
  const calls = []
  globalThis.fetch = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), 'http://localhost')
    calls.push(`${init.method && init.method !== 'GET' ? init.method + ' ' : ''}${url.pathname}${url.search}`)
    const route = routes[`${init.method ?? 'GET'} ${url.pathname}`]
    if (route) { const [body, status = 200] = route(init.body ? JSON.parse(init.body) : null); return { ok: status < 400, status, statusText: '', json: async () => body } }
    const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
    if (url.pathname === '/api/auth/me') return signedIn ? json(USER) : json({ error: 'unauthorized' }, 401)
    if (url.pathname === '/api/v2/day') return json({ data: dayPayload(url.searchParams.get('session') ?? '2026-12-21', day) })
    if (url.pathname === '/api/v2/month') return json({ data: monthPayload(url.searchParams.get('month')) })
    if (url.pathname === '/api/v2/chart') return json({ data: { symbol: url.searchParams.get('symbol'), calendar: { openAt: '2026-12-21T14:30:00Z', closeAt: '2026-12-21T21:00:00Z' }, bars: [], prior: [{ t: '2026-12-18T14:30:00Z', o: 599, h: 601, l: 598, c: 600, v: 10 }], levels: { previousClose: 600 } } })
    if (url.pathname === '/api/v2/alerts') return json({ data: { alerts: [], now: '2026-12-21T15:15:00.000Z' } })
    if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false, model: 'gpt-5.4-mini', budgetCents: 2500, spentCents: 0 } })
    if (url.pathname === '/api/v2/feed') return json({ data: { items: [], stances: {} } })
    return json({ error: 'not found' }, 404)
  })
  return calls
}

beforeEach(() => { window.localStorage.clear(); resetSessionCache(); window.history.replaceState(null, '', '/'); vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-21T15:15:00Z') }) })
afterEach(() => { resetSessionCache(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('v2 calendar shell', () => {
  it('shows sign-in when there is no session', async () => {
    mockApi({ signedIn: false })
    render(<App />)
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('a missing stop chimes once across polls (no toast), and Keep these limits saves the risk limits unchanged', async () => {
    const chime = vi.spyOn(deskAudio, 'playAlertSound').mockReturnValue({ played: true })
    const NVDA = { id: 'pos_nvda', symbol: 'NVDA', qty: 100, short: false, protection: 'none', bannerDue: true, unprotectedSince: '2026-12-21T15:10:00Z', mentalStopAt: null }
    const CHECK = { type: 'system', id: 'c1', templateKey: 'getting_started', title: 'Getting started', body: 'Steps.', at: '2026-12-21T13:00:00Z', dismissible: true, actions: [],
      checklist: [{ key: 'risk', label: 'Set your risk limits', done: false, actions: [{ id: 'keep', label: 'Keep these limits', type: 'client', handler: 'keep_risk_limits', primary: true }] }] }
    const calls = mockApi({ day: { broker: { connected: true, positions: [NVDA] } }, routes: {
      'GET /api/v2/feed': () => [{ data: { items: [CHECK], stances: {} } }],
      'PUT /api/v2/settings/risk': (body) => [{ data: { ok: true, body } }],
    } })
    render(<App />)
    await screen.findByRole('banner')
    await vi.waitFor(() => expect(chime).toHaveBeenCalledWith('urgent'))
    expect(chime).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert', { name: /MISSING STOP/ })).toBeNull()
    await vi.advanceTimersByTimeAsync(6000)
    expect(chime).toHaveBeenCalledTimes(1)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Keep these limits' }))[0])
    await vi.waitFor(() => expect(calls).toContain('PUT /api/v2/settings/risk'))
  })

  it('Partner focus: the rail divider makes Partner larger, the month becomes a strip in the same spot, and the strip or Esc gives it back', async () => {
    mockApi()
    render(<App />)
    await screen.findByRole('banner')
    const rail = await screen.findByRole('complementary', { name: 'Calendar and Partner' })
    expect(within(rail).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument()
    fireEvent.click(within(rail).getByRole('button', { name: 'Make Partner larger' }))
    expect(document.querySelector('.app')).toHaveClass('ai-wide')
    expect(within(rail).getByRole('button', { name: 'Show calendar' })).toHaveTextContent('Mon, Dec 21')
    expect(within(rail).queryByRole('button', { name: 'Collapse sidebar' })).toBeNull()
    expect(within(rail).getByRole('button', { name: 'Make Partner smaller and show the calendar' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(rail).getByRole('button', { name: 'Show calendar' }))
    expect(document.querySelector('.app')).not.toHaveClass('ai-wide')
    expect(within(rail).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument()
    fireEvent.click(within(rail).getByRole('button', { name: 'Make Partner larger' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('.app')).not.toHaveClass('ai-wide')
  })

  it('Ctrl/Cmd + K opens the command palette; a command runs the desk’s own handler and closes it', async () => {
    mockApi()
    render(<App />)
    await screen.findByRole('banner')
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const input = await screen.findByRole('combobox', { name: 'Type a command or a question' })
    fireEvent.change(input, { target: { value: 'trade ideas' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
    expect(await within(screen.getByRole('region', { name: 'Details' })).findByRole('tab', { name: /Ideas/, selected: true })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'K', metaKey: true })
    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Type a command or a question' }), { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
  })

  it('renders the three-column shell with Start Here empty state and clean left rail', async () => {
    mockApi()
    render(<App />)
    const banner = await screen.findByRole('banner')
    expect(await screen.findByText('Mon, Dec 21')).toBeInTheDocument()
    expect(within(banner).getByText('$250 left · 3 trades')).toBeInTheDocument()
    expect(within(banner).getByText('NO FEED')).toBeInTheDocument()
    expect(within(banner).queryByRole('button', { name: 'Partner' })).toBeNull()
    expect(screen.getByRole('status', { name: 'Your day next step' })).toHaveTextContent('Next: Schedule your first trade')
    expect(screen.getByRole('region', { name: 'Start here' })).toHaveTextContent('No trades scheduled for Mon, Dec 21')
    const details = screen.getByRole('region', { name: 'Details' })
    expect(within(details).getByRole('tab', { name: /Schedule \(0\)/ })).toBeInTheDocument()
    expect(within(details).getByRole('tab', { name: /Ideas \(0\)/ })).toBeInTheDocument()
    expect(within(details).getByText('No trades scheduled for this day yet.')).toBeInTheDocument()
    expect(within(details).queryByRole('button', { name: 'Day results' })).toBeNull()
    expect(within(details).queryByRole('heading', { name: 'Budget' })).toBeNull()
    // Month calendar and Ask AI live directly in the persistent left rail on desktop.
    expect(await screen.findByText('December 2026')).toBeInTheDocument()
    expect(await screen.findByLabelText('Legend')).toHaveTextContent('Clean')
    fireEvent.click(screen.getByRole('button', { name: 'P&L' }))
    expect(screen.getByLabelText('Legend')).toHaveTextContent('Ideas only')
    // AI off: the AI starters are gone, the feed and its common questions still work.
    expect(screen.getByPlaceholderText('Type a question, or pick one above.')).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Review today’s plan' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Stress-test SPY' })).toBeNull()
    expect(screen.getByRole('button', { name: 'How is my position size worked out?' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Partner' })).toHaveTextContent('Suggests edits · never trades')
    expect(screen.getByRole('region', { name: 'Partner' })).not.toHaveTextContent('$0.00 / $25 this month')
    expect(screen.getByRole('region', { name: 'Partner' })).toHaveTextContent('AI is off right now')
  })

  it('Ask AI widens only when asked (Ctrl/Cmd+Shift+A or the button), Esc docks it, and an alert never widens it', async () => {
    let alerts = []
    mockApi({ routes: { 'GET /api/v2/alerts': () => [{ data: { alerts, now: '2026-12-21T15:21:00.000Z' } }] } })
    const { container } = render(<App />)
    await screen.findByRole('region', { name: 'Partner' })
    const app = () => container.querySelector('.app')
    expect(app()).not.toHaveClass('ai-wide')
    fireEvent.keyDown(window, { key: 'A', ctrlKey: true, shiftKey: true })
    expect(app()).toHaveClass('ai-wide')
    expect(screen.getByLabelText('Context')).toHaveTextContent('Budget left $250 · 3 trades left')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(app()).not.toHaveClass('ai-wide')
    fireEvent.click(screen.getByRole('button', { name: 'Expand Partner' }))
    expect(app()).toHaveClass('ai-wide')
    fireEvent.click(screen.getByRole('button', { name: 'Dock Partner' }))
    alerts = [{ id: 'a9', eventId: 'e1', kind: 'trigger', price: 600.05, firedAt: '2026-12-21T15:22:00.000Z', feed: 'iex', sentence: 'SPY hit $600.05 — your buy price' }]
    await vi.advanceTimersByTimeAsync(2_100)
    expect(await screen.findByText('SPY hit $600.05 — your buy price')).toBeInTheDocument()
    expect(app()).not.toHaveClass('ai-wide')
  })

  it('shows one Closed status chip outside session hours', async () => {
    mockApi({ day: { marketOpen: false } })
    render(<App />)
    const banner = await screen.findByRole('banner')
    expect(await within(banner).findByRole('button', { name: 'Closed · Reminders' })).toBeInTheDocument()
    expect(within(banner).queryByText('NO FEED')).toBeNull()
  })

  it('jumps to a picked day and says when the market is closed', async () => {
    const calls = mockApi()
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '2026-12-20 (market closed)' }))
    expect(await screen.findByText(/Market closed — Sun, Dec 20 is not a trading day/)).toBeInTheDocument()
    expect(calls).toContain('/api/v2/day?session=2026-12-20')
  })

  it('opens idea details with plain-English evidence from the Ideas tab', async () => {
    mockApi({ day: { plan: { published: true, predictions: [{ id: 'p1', symbol: 'SPY', setupId: 'orb', setupVersion: 'v1', source: 'backfill',
      windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z', publishedAt: '2026-12-21T13:55:00Z', frozenAt: '2026-12-21T13:55:00Z',
      rules: {}, evidence: { n: 14, validated: false } }] } } })
    render(<App />)
    const details = await screen.findByRole('region', { name: 'Details' })
    // Unscheduled system ideas do NOT clutter the timeline grid.
    expect(screen.queryByRole('button', { name: /SPY · Morning Breakout/ })).toBeNull()
    fireEvent.click(await within(details).findByRole('tab', { name: /Ideas \(1\)/ }))
    fireEvent.click(within(details).getByRole('button', { name: 'Why' }))
    fireEvent.click(within(details).getByRole('button', { name: 'Open full breakdown' }))
    expect(within(details).getByRole('button', { name: 'Back to Schedule' })).toBeInTheDocument()
    expect(within(details).getByText('Practice test · only 14 past examples')).toBeInTheDocument()
    expect(within(details).getByRole('button', { name: 'Skip' })).toBeEnabled()
    expect(within(details).getByRole('button', { name: '+ Schedule' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Stress-test SPY' })).toBeNull() // AI off
  })

  it('1-click schedules an idea with Undo toast and auto-watch, pauses to edit, re-arms, and shows a fired alert', async () => {
    const IDEA = { id: 'p1', symbol: 'SPY', setupId: 'pd_reclaim', setupVersion: 'v1', source: 'backfill',
      windowStartAt: '2026-12-21T15:20:00Z', windowEndAt: '2026-12-21T16:30:00Z', publishedAt: '2026-12-21T13:55:00Z', frozenAt: '2026-12-21T13:55:00Z',
      rules: { entry: 600, stop: 599, goal: 602 }, evidence: { n: 14, validated: false } }
    const version = { id: 'v1', version: 1, author: 'user', mode: 'watching', triggerMode: 'cross', entryPrice: '600', stopPrice: '599', goalPrice: '602',
      windowStartAt: IDEA.windowStartAt, windowEndAt: IDEA.windowEndAt, sizedQty: 100 }
    let event = null
    let alerts = []
    const calls = mockApi({
      routes: {
        'GET /api/v2/day': () => [{ data: dayPayload('2026-12-21', { plan: { published: true, predictions: [IDEA] }, events: event ? [event] : [] }) }],
        'POST /api/v2/events': (body) => { event = { id: 'e1', kind: 'trade', symbol: 'SPY', state: 'planned', predictionId: body.predictionId, current: version }; return [{ data: { event, current: version } }] },
        'POST /api/v2/events/e1/state': (body) => { event = { ...event, state: body.state }; return [{ data: { event, current: version } }] },
        'GET /api/v2/alerts': () => [{ data: { alerts, now: '2026-12-21T15:21:00.000Z' } }],
      },
    })
    render(<App />)
    const details = await screen.findByRole('region', { name: 'Details' })
    fireEvent.click(await within(details).findByRole('tab', { name: /Ideas \(1\)/ }))
    expect(within(details).getByText('Entry $600.00 · Stop $599.00 · Target $602.00')).toBeInTheDocument()
    expect(within(details).getByText(/100 sh · Risk \$100 → \+\$200/)).toBeInTheDocument()
    // Hovering previews a dashed ghost block on the timeline even from an empty day.
    const card = within(details).getByText('Entry $600.00 · Stop $599.00 · Target $602.00').closest('li')
    fireEvent.mouseEnter(card)
    expect(document.querySelector('.block-ghost')).toHaveTextContent('Preview · SPY')
    fireEvent.mouseLeave(card)
    expect(document.querySelector('.block-ghost')).toBeNull()
    // 1-click schedule puts it on the grid, auto-arms Watch for today, and shows Undo toast.
    fireEvent.click(within(card).getByRole('button', { name: '+ Schedule' }))
    expect(await screen.findByText('WATCHING · SPY')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    // Switch to Schedule tab, open the trade, pause to verify editable window & actions, then re-arm Watch.
    fireEvent.click(within(details).getByRole('tab', { name: /Schedule \(1\)/ }))
    fireEvent.click(await within(details).findByRole('button', { name: 'Review' }))
    fireEvent.click(await within(details).findByRole('button', { name: 'Pause' }))
    expect(await within(details).findByText('SPY · Planned: buy 100 shares on a push back above Friday’s high, $600.00')).toBeInTheDocument()
    expect(within(details).getByText('Buy at $600.00 · 100 shares · 2.0R')).toBeInTheDocument()
    expect(within(details).getByLabelText('Window start')).toBeInTheDocument()
    expect(within(details).getByLabelText('Window end')).toBeInTheDocument()
    expect(within(details).getByRole('button', { name: 'Move to Ideas' })).toBeInTheDocument()
    expect(within(details).getByRole('button', { name: 'Duplicate to tomorrow' })).toBeInTheDocument()
    expect(within(details).getByRole('region', { name: 'Wait for this before you buy' })).toHaveTextContent('A trade above $600.00')
    expect(within(details).getByRole('region', { name: 'Why these numbers' })).toHaveTextContent('Why 100 shares?')
    fireEvent.click(within(details).getByRole('button', { name: 'Watch' }))
    expect(await within(details).findByRole('button', { name: 'Pause' })).toBeInTheDocument()
    expect(calls).toContain('POST /api/v2/events/e1/state')
    alerts = [{ id: 'a1', eventId: 'e1', kind: 'trigger', price: 600.05, firedAt: '2026-12-21T15:22:00.000Z', feed: 'iex', sentence: 'SPY hit $600.05 — your buy price',
      ticket: 'BUY 100 SPY LIMIT $600.30' }]
    await vi.advanceTimersByTimeAsync(2_100)
    expect(await screen.findByText('SPY hit $600.05 — your buy price')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Copy order' }).length).toBeGreaterThan(0)
  })

  it('records the buy and the sale from the broker, then asks if the plan was followed', async () => {
    const IDEA = { id: 'p1', symbol: 'SPY', setupId: 'pd_reclaim', setupVersion: 'v1', source: 'backfill',
      windowStartAt: '2026-12-21T15:20:00Z', windowEndAt: '2026-12-21T16:30:00Z', publishedAt: '2026-12-21T13:55:00Z', frozenAt: '2026-12-21T13:55:00Z',
      rules: { entry: 600, stop: 599, goal: 602 }, evidence: { n: 14, validated: false } }
    const version = { id: 'v1', version: 1, author: 'user', mode: 'watching', triggerMode: 'cross', entryPrice: '600', stopPrice: '599', goalPrice: '602',
      windowStartAt: IDEA.windowStartAt, windowEndAt: IDEA.windowEndAt, sizedQty: 100 }
    let event = { id: 'e1', kind: 'trade', symbol: 'SPY', state: 'watching', predictionId: 'p1', current: version, alerts: [], fills: [] }
    const bodies = []
    mockApi({
      routes: {
        'GET /api/v2/day': () => [{ data: dayPayload('2026-12-21', { plan: { published: true, predictions: [IDEA] }, events: [event] }) }],
        'POST /api/v2/events/e1/fills': (body) => {
          bodies.push(body)
          const fill = { id: `f${bodies.length}`, side: body.side, price: body.price, qty: body.qty, filledAt: '2026-12-21T15:25:00Z' }
          event = { ...event, state: body.side === 'buy' ? 'in_trade' : 'done', fills: [...event.fills, fill] }
          return [{ data: { state: event.state } }]
        },
        'POST /api/v2/events/e1/check-in': (body) => { event = { ...event, checkIn: body.answer, checkInNote: body.note }; return [{ data: event }] },
        'GET /api/v2/alerts': () => [{ data: { alerts: [], now: '2026-12-21T15:21:00.000Z' } }],
      },
    })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /SPY · Buy @ \$600\.00/ }))
    const trade = await within(screen.getByRole('region', { name: 'Details' })).findByRole('region', { name: 'Your trade' })
    expect(trade).toHaveTextContent('BUY 100 SPY LIMIT $600.30')
    fireEvent.change(within(trade).getByRole('textbox', { name: 'Entry price' }), { target: { value: '600.10' } })
    fireEvent.click(within(trade).getByRole('button', { name: 'Log buy fill' }))
    expect(await screen.findByText('In SPY: 100 shares at $600.10')).toBeInTheDocument()
    expect(screen.getByText('SPY · In @ $600.10')).toBeInTheDocument()
    const held = within(screen.getByRole('region', { name: 'Details' })).getByRole('region', { name: 'Your trade' })
    fireEvent.change(within(held).getByRole('textbox', { name: 'Exit price' }), { target: { value: '599' } })
    fireEvent.click(within(held).getByRole('button', { name: 'Log exit fill' }))
    expect(await screen.findByText('SPY: bought $600.10, sold $599.00')).toBeInTheDocument()
    expect(screen.getByText('SPY · −$110')).toBeInTheDocument()
    expect(bodies).toEqual([{ side: 'buy', price: 600.1, qty: 100 }, { side: 'sell', price: 599, qty: 100 }])
    // L2: the Review replaces the old check-in row — 4 tags + optional note, a red-trade step-back cue, and the
    // block on the grid wears its result.
    const review = await within(screen.getByRole('region', { name: 'Details' })).findByRole('region', { name: 'Review' })
    expect(review).toHaveTextContent('Lost $110')
    expect(review).toHaveTextContent('Post-loss cooldown: new watch alerts pause for 5 minutes.')
    expect(review).toHaveTextContent('10¢ worse') // bought 600.10 vs 600 planned
    fireEvent.click(within(review).getByRole('button', { name: 'Entered late' }))
    fireEvent.change(within(review).getByRole('textbox', { name: 'Note (optional)' }), { target: { value: 'chased the cross' } })
    fireEvent.click(within(review).getByRole('button', { name: 'Save' }))
    expect(await within(review).findByText(/Check-in:/)).toHaveTextContent('Check-in: Entered late · “chased the cross”')
    expect(await screen.findByText('−1.1R · Late')).toBeInTheDocument()
  })
})

describe('L0 shell — Schedule · Live · News', () => {
  // jsdom has no layout: give elements a size so the Live chart draws.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(420)
  })
  const PLAN = { plan: { published: true, predictions: [{ id: 'p1', symbol: 'SPY', setupId: 'orb', setupVersion: 'v1', source: 'backfill',
    windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z', publishedAt: '2026-12-21T13:55:00Z', frozenAt: '2026-12-21T13:55:00Z',
    rules: { entry: 601, stop: 599, goal: 605 }, evidence: { n: 14, validated: false } }] } }
  const NEWS = { 'GET /api/v2/news': () => [{ data: { items: [{ id: 'n1', headline: 'QQQ hits a record', summary: null, source: 'benzinga', url: null, publishedAt: '2026-12-21T14:00:00Z', symbols: ['QQQ'] }] } }] }

  it('switches views from the top bar, keeps the view in the URL and Ask AI docked', async () => {
    mockApi()
    render(<App />)
    const nav = await screen.findByRole('navigation', { name: 'View' })
    expect(within(nav).getByRole('button', { name: 'Schedule' })).toHaveAttribute('aria-current', 'page')
    const ai = screen.getByRole('region', { name: 'Partner' })
    fireEvent.click(within(nav).getByRole('button', { name: 'Live' }))
    await vi.waitFor(() => expect(window.location.pathname).toBe('/live'))
    expect(window.location.search).not.toContain('view=')
    expect(await screen.findByRole('region', { name: 'Live' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Partner' })).toBe(ai)
    expect(screen.queryByRole('group', { name: 'Zoom' })).toBeNull()
    fireEvent.click(within(nav).getByRole('button', { name: 'News' }))
    expect(await screen.findByRole('region', { name: 'News' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Partner' })).toBe(ai)
    expect(screen.queryByRole('region', { name: 'Details' })).toBeNull()
  })

  it('opens on the view and ticker named in the URL', async () => {
    window.history.replaceState(null, '', '/?view=live&ticker=QQQ')
    const calls = mockApi()
    render(<App />)
    const live = await screen.findByRole('region', { name: 'Live' })
    // The old /?view=live link takes two redirects (/ → /schedule → /live); the tabs fill in once the day loads.
    expect(await within(live).findByRole('tab', { name: /QQQ/ })).toHaveAttribute('aria-selected', 'true')
    await vi.waitFor(() => expect(calls).toContain('/api/v2/chart?symbol=QQQ&session=2026-12-21'))
  })

  it('selecting a card makes its stock the active ticker; Open in Live follows that idea', async () => {
    mockApi({ day: PLAN })
    render(<App />)
    const details = await screen.findByRole('region', { name: 'Details' })
    fireEvent.click(await within(details).findByRole('tab', { name: /Ideas \(1\)/ }))
    fireEvent.click(within(details).getByRole('button', { name: 'Why' }))
    fireEvent.click(within(details).getByRole('button', { name: 'Open full breakdown' }))
    expect(window.location.search).toContain('ticker=SPY')
    fireEvent.click(within(details).getByRole('button', { name: 'Open SPY in Live' }))
    const live = await screen.findByRole('region', { name: 'Live' })
    expect(within(live).getByRole('heading', { name: 'SPY' })).toBeInTheDocument()
    expect(within(live).getByRole('img', { name: /SPY price chart, with Target \$605\.00, Entry \$601\.00, Stop \$599\.00/ })).toBeInTheDocument()
    expect(within(live).getByText('Target')).toBeInTheDocument()
    expect(within(live).getByText('Open heat')).toBeInTheDocument()
    expect(within(live).getByText('No open trades')).toBeInTheDocument()
    expect(within(live).queryByText(/spread/i)).toBeNull()
    // The right rail keeps the trade, without a second chart.
    expect(within(screen.getByRole('region', { name: 'Details' })).getByRole('button', { name: '+ Schedule' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Details' })).queryByText('Show illustrative path')).toBeNull()
  })

  it('News lists the ticker’s headlines and jumps to Live for it', async () => {
    window.history.replaceState(null, '', '/?view=news&ticker=QQQ')
    mockApi({ routes: NEWS })
    render(<App />)
    const news = await screen.findByRole('region', { name: 'News' })
    expect(await within(news).findByText('QQQ hits a record')).toBeInTheDocument()
    fireEvent.click(within(news).getByRole('button', { name: 'Open QQQ in Live' }))
    expect(await screen.findByRole('region', { name: 'Live' })).toBeInTheDocument()
    expect(`${window.location.pathname}${window.location.search}`).toBe('/live?ticker=QQQ')
  })

  it('an old ?view= link lands on its canonical path', async () => {
    window.history.replaceState(null, '', '/schedule?view=news&ticker=QQQ')
    mockApi({ routes: NEWS })
    render(<App />)
    expect(await screen.findByRole('region', { name: 'News' })).toBeInTheDocument()
    expect(`${window.location.pathname}${window.location.search}`).toBe('/news?ticker=QQQ')
  })

  it('Back returns to the previous view', async () => {
    mockApi()
    render(<App />)
    fireEvent.click(within(await screen.findByRole('navigation', { name: 'View' })).getByRole('button', { name: 'Live' }))
    await screen.findByRole('region', { name: 'Live' })
    window.history.back()
    expect(await screen.findByRole('group', { name: 'Zoom' })).toBeInTheDocument()
  })
})

describe('L2 training wheels', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(420)
  })

  it('shows no GuideStrip, displays the brand name, and links Manual to /welcome', async () => {
    mockApi({ day: { loggedTrades: 0 } })
    render(<App />)
    const banner = await screen.findByRole('banner')
    expect(within(banner).getByText('CadenceDesk')).toBeInTheDocument()
    fireEvent.click(within(banner).getByRole('button', { name: /Account/ }))
    expect(within(banner).getByRole('menuitem', { name: 'Manual' })).toHaveAttribute('href', '/welcome')
    expect(screen.queryByRole('note', { name: /Guide for/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Show guide|Hide guide/ })).toBeNull()
  })

  it('Live explains empty state and defines metrics mechanically on click', async () => {
    window.history.replaceState(null, '', '/?view=live&ticker=SPY')
    mockApi({ day: { loggedTrades: 9 } })
    render(<App />)
    const live = await screen.findByRole('region', { name: 'Live' })
    expect(await within(live).findByText('No trades scheduled for this session yet.')).toBeInTheDocument()
    expect(within(live).getByRole('button', { name: '+ Schedule SPY' })).toBeInTheDocument()
    expect(within(live).getByRole('button', { name: 'Open Schedule →' })).toBeInTheDocument()
    const q = within(live).getByRole('button', { name: 'About openHeat' })
    fireEvent.click(q)
    expect(within(live).getByRole('tooltip')).toHaveTextContent('Open heat is the combined dollar loss across all open positions if every active stop price is reached.')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(within(live).queryByRole('tooltip')).toBeNull()
  })

  it('Schedule shows forward-looking after-hours banner when market is closed with 0 fills', async () => {
    mockApi({ day: { loggedTrades: 9, now: '2026-12-21T20:56:00.000Z', marketOpen: false } })
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Plan tomorrow’s session →' })).toBeInTheDocument()
  })

  it('offers one quiet debrief chip after a close (only when Ask AI is on)', async () => {
    const version = { id: 'v1', version: 1, author: 'user', mode: 'watching', triggerMode: 'cross', entryPrice: '600', stopPrice: '599', goalPrice: '602',
      windowStartAt: '2026-12-21T15:20:00Z', windowEndAt: '2026-12-21T16:30:00Z', sizedQty: 100 }
    const event = { id: 'e1', kind: 'trade', symbol: 'SPY', state: 'done', current: version, alerts: [], checkIn: 'followed',
      fills: [{ id: 'f1', side: 'buy', price: 600, qty: 100, filledAt: '2026-12-21T15:22:00Z' }, { id: 'f2', side: 'sell', price: 601.2, qty: 100, filledAt: '2026-12-21T15:40:00Z' }] }
    const turns = []
    mockApi({ day: { loggedTrades: 9, events: [event] }, routes: {
      'GET /api/v2/ai/usage': () => [{ data: { enabled: true, model: 'gpt-5.4-mini', budgetCents: 2500, spentCents: 0 } }],
      'POST /api/v2/ai/turn': (body) => { turns.push(body); return [{ data: { ok: true } }] },
    } })
    render(<App />)
    expect(await screen.findByText('+1.2R · Followed')).toBeInTheDocument()
    fireEvent.click(await screen.findByRole('button', { name: 'Debrief my SPY trade' }))
    await vi.waitFor(() => expect(turns).toHaveLength(1))
    expect(turns[0]).toMatchObject({ selectedId: 'e1', action: 'chat', message: expect.stringContaining('two sentences') })
  })
})

describe('L3 News reader', () => {
  const VERSION = { id: 'v1', version: 1, author: 'user', mode: 'watching', triggerMode: 'cross', entryPrice: '140', stopPrice: '139', goalPrice: '142',
    windowStartAt: '2026-12-21T15:20:00Z', windowEndAt: '2026-12-21T16:30:00Z', sizedQty: 100 }
  const day = { loggedTrades: 9, feed: { overall: 'LIVE', symbols: [{ symbol: 'SPY', state: 'LIVE', ageMs: 1000, lastPrice: 606, lastObservedAt: null }, { symbol: 'QQQ', state: 'LIVE', ageMs: 1000, lastPrice: 500, lastObservedAt: null }, { symbol: 'NVDA', state: 'LIVE', ageMs: 1000, lastPrice: 140, lastObservedAt: null }] },
    events: [{ id: 'e9', kind: 'trade', symbol: 'NVDA', state: 'watching', current: VERSION, alerts: [], fills: [] }],
    earnings: { items: [{ symbol: 'NVDA', date: '2026-12-24' }, { symbol: 'AAPL', date: '2027-02-01' }] } }
  const calls = []
  const routes = (aiOn) => ({
    'GET /api/v2/news': () => [{ data: { items: [
      { id: 'a', headline: 'Chip stocks rally', summary: null, source: 'benzinga', url: null, publishedAt: '2026-12-21T14:00:00Z', symbols: ['NVDA', 'QQQ'] },
      { id: 'b', headline: 'Index flows', summary: null, source: 'benzinga', url: null, publishedAt: '2026-12-21T13:00:00Z', symbols: ['SPY'] }] } }],
    'GET /api/v2/backdrop': () => [{ data: { session: '2026-12-21', symbols: [
      { symbol: 'SPY', previousClose: 600, previousSession: '2026-12-18', fiveDayAgoClose: 590, fiveDayFrom: '2026-12-14' },
      { symbol: 'QQQ', previousClose: 505, previousSession: '2026-12-18', fiveDayAgoClose: 505, fiveDayFrom: '2026-12-14' },
      { symbol: 'IWM', previousClose: null, previousSession: null, fiveDayAgoClose: null, fiveDayFrom: null }] } }],
    'GET /api/v2/ai/usage': () => [{ data: { enabled: aiOn, model: 'm', budgetCents: 2500, spentCents: 0 } }],
    'POST /api/v2/ai/turn': (body) => { calls.push(body); return [{ data: { ok: true } }] },
  })
  beforeEach(() => { calls.length = 0; window.history.replaceState(null, '', '/?view=news&ticker=SPY') })

  it('lists headlines across the desk with ticker tags, earnings soonest first and a measured backdrop', async () => {
    const urls = mockApi({ day, routes: routes(false) })
    render(<App />)
    const news = await screen.findByRole('region', { name: 'News' })
    expect(await within(news).findByText('Chip stocks rally')).toBeInTheDocument()
    expect(urls).toContain('/api/v2/news?symbol=ALL&hours=48')
    expect(within(news).getByRole('button', { name: 'Open NVDA in Live' })).toBeInTheDocument()
    expect(within(news).queryByRole('button', { name: 'Triage with AI' })).toBeNull() // AI off
    const earn = within(news).getByRole('region', { name: 'Upcoming earnings' })
    expect(earn).toHaveTextContent('NVDA')
    expect(earn).toHaveTextContent('3 days')
    expect(earn).toHaveTextContent('Watching today')
    expect(earn).not.toHaveTextContent('AAPL') // beyond 14 days
    const bd = await within(news).findByRole('region', { name: 'Market backdrop' })
    await vi.waitFor(() => expect(bd).toHaveTextContent('+1.0%')) // SPY 606 vs 600
    expect(bd).toHaveTextContent('+1.7%') // 600 vs 590 over 5 days
    fireEvent.click(within(news).getByRole('button', { name: 'SPY' }))
    fireEvent.click(within(news).getByRole('button', { name: '24h' }))
    await vi.waitFor(() => expect(urls).toContain('/api/v2/news?symbol=SPY&hours=24'))
  })

  it('a headline on a scheduled ticker can be sent to Ask AI without opening it', async () => {
    mockApi({ day, routes: routes(true) })
    render(<App />)
    const news = await screen.findByRole('region', { name: 'News' })
    fireEvent.click(await within(news).findByRole('button', { name: 'Triage with AI' }))
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]).toMatchObject({ action: 'news', selectedId: 'e9', message: 'Triage this headline for NVDA: “Chip stocks rally”' })
    expect(screen.getByRole('region', { name: 'Partner' })).not.toHaveClass('expanded')
    expect(within(news).getAllByRole('button', { name: 'Triage with AI' })).toHaveLength(1) // SPY headline isn't scheduled
  })
})

describe('L4 macro strip and Unscheduled tray', () => {
  const MACRO = { covered: true, items: [
    { id: 'fomc-2027-01-27', kind: 'fomc', date: '2026-12-21', label: 'Fed rate decision', at: '2026-12-21T19:00:00.000Z', allDay: false, sitOutMin: 60, source: 'Federal Reserve' },
    { id: 'opex-x', kind: 'opex', date: '2026-12-21', label: 'Monthly options expiration', at: null, allDay: true, sitOutMin: null, source: 'Third-Friday rule' }] }
  const tray = [
    { id: 'u1', symbol: 'AAPL', state: 'unscheduled', predictionId: null, session: '2026-12-18', carried: true, title: 'Pullback hold', thesis: 'Near Friday’s close.',
      current: { entryPrice: '228.5', stopPrice: '227', goalPrice: '233', windowStartAt: null, windowEndAt: null }, alerts: [], fills: [] },
    { id: 'u2', symbol: 'NVDA', state: 'unscheduled', predictionId: null, session: '2026-12-21', carried: false, title: null, thesis: null,
      current: { entryPrice: null, stopPrice: null, goalPrice: null, windowStartAt: '2026-12-21T18:45:00Z', windowEndAt: '2026-12-21T19:30:00Z' }, alerts: [], fills: [] }]
  const calls = []
  const routes = { 'POST /api/v2/events/u1/schedule': (b) => { calls.push(['schedule', b]); return [{ data: { event: { id: 'u1' }, current: {} } }] },
    'DELETE /api/v2/events/u2': () => { calls.push(['delete']); return [{ data: { event: { id: 'u2' } } }] },
    'POST /api/v2/events': (b) => { calls.push(['create', b]); return [{ data: { event: { id: 'n1' } } }] } }
  beforeEach(() => { calls.length = 0; window.history.replaceState(null, '', '/') })

  it('shades timed releases on the grid and labels all-day ones in the header', async () => {
    mockApi({ day: { macro: MACRO, unscheduled: [] } })
    render(<App />)
    expect(await screen.findByRole('note', { name: 'Sit out · Fed rate decision · 1 PM CT' })).toBeInTheDocument()
    expect(screen.getByText('Monthly options expiration')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Drafts' })).toBeNull() // hidden at zero
  })

  it('personal ideas live in the Ideas tab (All | System | Mine) with 1-click schedule, Set levels fallback, and no Archives tonight badge', async () => {
    mockApi({ day: { macro: MACRO, unscheduled: tray }, routes })
    render(<App />)
    expect(await screen.findByRole('region', { name: 'Details' })).toBeInTheDocument()
    // No collapsed Drafts bar above the grid.
    expect(screen.queryByRole('region', { name: 'Drafts' })).toBeNull()
    const details = screen.getByRole('region', { name: 'Details' })
    fireEvent.click(within(details).getByRole('tab', { name: /Ideas \(2\)/ }))
    expect(within(details).getByRole('button', { name: 'Mine (2)' })).toBeInTheDocument()
    expect(within(details).queryByText('Archives tonight')).toBeNull()
    expect(within(details).getByText('Entry $228.50 · Stop $227.00 · Target $233.00')).toBeInTheDocument()
    expect(within(details).getByText('Levels not set yet')).toBeInTheDocument()
    expect(within(details).getByText('Pullback hold · Saved Fri, Dec 18')).toBeInTheDocument()
    const aapl = within(details).getByText('Entry $228.50 · Stop $227.00 · Target $233.00').closest('li')
    fireEvent.click(within(aapl).getByRole('button', { name: '+ Schedule' }))
    await vi.waitFor(() => expect(calls[0]?.[0]).toBe('schedule'))
    const nvda = within(details).getByText('Levels not set yet').closest('li')
    expect(within(nvda).getByRole('button', { name: 'Set levels & Schedule' })).toBeInTheDocument()
    fireEvent.click(within(nvda).getByRole('button', { name: 'Delete NVDA' }))
    await vi.waitFor(() => expect(calls.at(-1)).toEqual(['delete']))
  })

  it('L6: Idea Lab cards live inside Ideas tab, filter by tier, carry no jargon, and 1-click schedule reports chase check', async () => {
    const card = (over) => ({ session: '2026-12-21', kind: 'trade', side: 'long', whyLines: [{ text: 'Friday high was $601.00.', source: 'Measured from daily bars' }],
      suggestedWindow: { startAt: '2026-12-21T16:00:00.000Z', endAt: '2026-12-21T18:00:00.000Z' }, practiceOnly: false, riskCapCents: null, ...over })
    const ideas = { session: '2026-12-21', feedState: 'LIVE', countsByTier: { sit_out: 1, tested: 0, price_level: 1, past_days: 1, long_shot: 1 }, cards: [
      card({ id: 'il:s1', tier: 'sit_out', tierLabel: 'Sit Out', kind: 'rule', symbol: null, headline: 'Sit out · Fed rate decision at 1:00 PM CT', evidence: { summary: 'Fed rate decision · scheduled', sourceUrl: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' } }),
      card({ id: 'il:p1', tier: 'price_level', tierLabel: 'Price Level', symbol: 'SPY', headline: 'SPY · Push above Friday’s high, $601.00', evidence: { summary: 'No test record — price level only.' } }),
      card({ id: 'il:d1', tier: 'past_days', tierLabel: 'Past Days', symbol: 'QQQ', headline: 'QQQ · 14 similar past days — push above first 15-minute high, $520.40', evidence: { summary: '14 similar past days (Jan 2026 – Nov 2026) · median close +0.3% · Past days are examples, not a forecast.' } }),
      card({ id: 'il:l1', tier: 'long_shot', tierLabel: 'Long Shot', symbol: 'NVDA', headline: 'NVDA · Just below round mark $140.00', practiceOnly: true, riskCapCents: 2500, evidence: { summary: 'Untested idea · capped at $25 · practice only.' } }),
    ] }
    const promoted = []
    mockApi({ day: { macro: MACRO, unscheduled: [] }, routes: {
      'GET /api/v2/ideas/tray': () => [{ data: ideas }],
      'POST /api/v2/ideas/tray/il%3Ap1/promote': (b) => { promoted.push(b); return [{ data: { event: { id: 'e77', symbol: 'SPY' }, current: {}, chaseCheck: { chased: true, message: 'Already $0.45 above your planned buy price — reward drops from $200 to $118 per $100 risked.' }, pairedWarning: null, overlappingEvents: [] } }] },
    } })
    render(<App />)
    const details = await screen.findByRole('region', { name: 'Details' })
    fireEvent.click(await within(details).findByRole('tab', { name: /Ideas \(4\)/ }))
    const region = within(details).getByLabelText('Ideas')
    const tierGroup = within(region).getByRole('group', { name: 'Filter system ideas by type' })
    const chips = within(tierGroup).getAllByRole('button').map((x) => x.textContent)
    expect(chips).toEqual(['All', 'Sit Out · 1', 'Price Level · 1', 'Past Days · 1', 'Long Shot · 1']) // priority order; Tested (0) hidden
    expect(region.textContent).not.toMatch(/\b(PDH|PDL|ORH|ORL|VWAP|ATR|R:R|1R|IQR)\b/)
    expect(within(region).getByText(/Past days are examples, not a forecast\./)).toBeInTheDocument()
    expect(within(region).getByText('Practice only · risk capped at $25')).toBeInTheDocument()
    fireEvent.click(within(tierGroup).getByRole('button', { name: 'Past Days · 1' }))
    expect(within(region).queryByText(/SPY · Push above/)).toBeNull()
    fireEvent.click(within(tierGroup).getByRole('button', { name: 'Price Level · 1' }))
    const spy = within(region).getByText(/SPY · Push above/).closest('li')
    fireEvent.click(within(spy).getByRole('button', { name: 'Why' }))
    expect(within(spy).getByText(/Friday high was \$601\.00\./)).toBeInTheDocument()
    fireEvent.click(within(spy).getByRole('button', { name: 'Close' }))
    fireEvent.click(within(spy).getByRole('button', { name: '+ Schedule' }))
    await vi.waitFor(() => expect(promoted).toEqual([{ windowStartAt: '2026-12-21T16:00:00.000Z', windowEndAt: '2026-12-21T18:00:00.000Z' }]))
    expect(await within(region).findByText('Already $0.45 above your planned buy price — reward drops from $200 to $118 per $100 risked.')).toBeInTheDocument()
  })

  it('+ Schedule trade modal saves to Ideas or schedules directly onto the grid', async () => {
    mockApi({ day: { macro: { covered: true, items: [] }, unscheduled: [] }, routes })
    render(<App />)
    fireEvent.click(within(await screen.findByRole('region', { name: 'Start here' })).getByRole('button', { name: '+ Schedule trade' }))
    const dialog = screen.getByRole('dialog', { name: /Schedule trade/ })
    fireEvent.change(within(dialog).getByLabelText('Ticker'), { target: { value: 'QQQ' } })
    fireEvent.change(within(dialog).getByLabelText('Entry'), { target: { value: '228.50' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save to Ideas' }))
    await vi.waitFor(() => expect(calls[0]).toEqual(['create', expect.objectContaining({ custom: true, state: 'unscheduled', session: '2026-12-21', symbol: 'QQQ', entryPrice: '228.50', stopPrice: null, title: null })]))
  })
})

describe('L5 Settings and display time zone', () => {
  const RISK = { riskPerTradeCents: 10_000, dailyLossLimitCents: 25_000, maxTradesPerDay: 3, maxConsecutiveLosses: 2, maxConcurrentPositions: 3, cooldownMinutes: 5, closeOutMinutesBeforeClose: 5, slippageBps: 2 }
  const settings = (over = {}) => ({ riskProfile: RISK, pendingRiskChanges: null, sessionActive: true,
    preferences: { displayTimezone: 'America/Chicago', soundEnabled: true, browserNotifications: true, defaultCalendarDots: 'process' },
    watchlist: ['SPY', 'QQQ'].map((symbol, sortOrder) => ({ symbol, sortOrder, hasMorningIdeas: true })),
    limits: { maxWatchlistSymbols: 15, streamEligible: 10, newStocksPerDay: 5, coreUniverse: ['SPY', 'QQQ', 'NVDA'], curatedZones: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'] }, ...over })
  const calls = []
  afterEach(() => { setDisplayZone('America/Chicago') })
  // Desk settings live on the one Settings home now (/settings/risk, /settings/desk); old ?view=settings links redirect.
  beforeEach(() => { calls.length = 0; window.history.replaceState(null, '', '/?view=settings') })

  it('a looser limit mid-session is queued, says when it starts, and can be cancelled', async () => {
    let s = settings()
    mockApi({ routes: {
      'GET /api/v2/settings': () => [{ data: s }],
      'PUT /api/v2/settings/risk': (b) => {
        calls.push(b)
        if (b.cancelPending) { s = settings(); return [{ data: { ...s, appliedNow: [], queuedForNextSession: [] } }] }
        s = settings({ pendingRiskChanges: { effectiveSession: '2026-12-22', changes: { dailyLossLimitCents: 40_000 } } })
        return [{ data: { riskProfile: RISK, pendingRiskChanges: s.pendingRiskChanges, appliedNow: [], queuedForNextSession: ['dailyLossLimitCents'] } }]
      } } })
    render(<App />)
    const risk = await screen.findByRole('region', { name: 'Risk limits' })
    expect(risk).toHaveTextContent('A session is active: stricter limits apply now; looser ones start at the next session’s open.')
    fireEvent.change(within(risk).getByLabelText('Daily loss limit'), { target: { value: '400' } })
    fireEvent.click(within(risk).getByRole('button', { name: 'Save limits' }))
    await vi.waitFor(() => expect(calls[0]).toEqual({ dailyLossLimitCents: 40_000 }))
    expect(await within(risk).findByText('Starts Tue, Dec 22 at the open: daily loss limit $400. Today’s active session remains at $250.')).toBeInTheDocument()
    expect(await within(risk).findByText('Starts Tue, Dec 22: Daily loss limit $250 → $400')).toBeInTheDocument()
    fireEvent.click(within(risk).getByRole('button', { name: 'Cancel change' }))
    await vi.waitFor(() => expect(calls[1]).toEqual({ cancelPending: true }))
    await vi.waitFor(() => expect(within(risk).queryByText(/→ \$400/)).toBeNull())
  })

  it('switching to Eastern relabels the grid without moving the session', async () => {
    let zone = 'America/Chicago'
    mockApi({ day: { events: [{ id: 'e1', kind: 'trade', symbol: 'SPY', state: 'planned', current: { entryPrice: '600', stopPrice: '599', goalPrice: '602', sizedQty: 100, windowStartAt: '2026-12-21T15:30:00Z', windowEndAt: '2026-12-21T16:30:00Z' } }] }, routes: {
      'GET /api/v2/settings': () => [{ data: settings({ preferences: { ...settings().preferences, displayTimezone: zone } }) }],
      'PUT /api/v2/settings/preferences': (b) => { calls.push(b); zone = b.displayTimezone; return [{ data: {} }] } } })
    window.history.replaceState(null, '', '/settings/desk')
    render(<App />)
    const display = await screen.findByRole('region', { name: 'Display' })
    fireEvent.change(within(display).getByLabelText('Time zone'), { target: { value: 'America/New_York' } })
    await vi.waitFor(() => expect(calls[0]).toEqual({ displayTimezone: 'America/New_York' }))
    fireEvent.click(screen.getByRole('link', { name: 'Schedule' }))
    expect(await screen.findByText('TIME ET')).toBeInTheDocument()
    expect(screen.getAllByText('9 AM').length).toBeGreaterThan(0) // the 8 AM CT hour line
    expect(screen.queryByText('7 AM')).toBeNull() // grid still starts at 7 AM CT = 8 AM ET
  })

  it('the watchlist reorders and saves desk tickers', async () => {
    mockApi({ routes: { 'GET /api/v2/settings': () => [{ data: settings() }], 'PUT /api/v2/settings/watchlist': (b) => { calls.push(b); return [{ data: [] }] } } })
    window.history.replaceState(null, '', '/settings/desk')
    render(<App />)
    const wl = await screen.findByRole('region', { name: 'Watchlist' })
    fireEvent.click(within(wl).getByRole('button', { name: '+ NVDA' }))
    fireEvent.click(within(wl).getByRole('button', { name: 'Move NVDA up' }))
    fireEvent.click(within(wl).getByRole('button', { name: 'Remove SPY' }))
    fireEvent.click(within(wl).getByRole('button', { name: 'Save watchlist' }))
    await vi.waitFor(() => expect(calls[0]).toEqual({ symbols: ['NVDA', 'QQQ'] }))
  })

  it('L7: any listed ticker can be added, and each line says what the desk can do for it', async () => {
    const coin = { symbol: 'COIN', tier: 'expanded', morningIdeas: false, priceLevels: true, pastDaysStatus: 'unavailable', pastDaysSessions: 0, pastDaysProgressPct: 40,
      backfill: 'warming', liveFeedSlot: 'polling', earningsChecked: false, radar: false }
    const watchlist = [
      { symbol: 'SPY', sortOrder: 0, hasMorningIdeas: true, capabilities: { tier: 'core', backfill: 'ready', radar: false } },
      { symbol: 'COIN', sortOrder: 1, hasMorningIdeas: false, capabilities: coin }]
    mockApi({ routes: { 'GET /api/v2/settings': () => [{ data: settings({ watchlist }) }],
      'PUT /api/v2/settings/watchlist': (b) => { calls.push(b); return b.symbols.includes('ARM') ? [{ error: { code: 'BACKFILL_DAILY_LIMIT', message: 'You can add 5 new stocks a day (0 left today)' } }, 429] : [{ data: [] }] } } })
    window.history.replaceState(null, '', '/settings/desk')
    render(<App />)
    const wl = await screen.findByRole('region', { name: 'Watchlist' })
    expect(within(wl).getByText('Core · morning ideas · full year of past days')).toBeInTheDocument()
    expect(within(wl).getByText('Added · your own plans · Loading 1-year history · 40% · Delayed prices · every 15 s · earnings not checked')).toBeInTheDocument()
    const input = within(wl).getByLabelText('Add a ticker')
    fireEvent.change(input, { target: { value: 'bad ticker' } })
    fireEvent.click(within(wl).getByRole('button', { name: 'Add' }))
    expect(within(wl).getByText('“BAD TICKER” isn’t a ticker')).toBeInTheDocument()
    fireEvent.change(input, { target: { value: 'arm' } })
    fireEvent.click(within(wl).getByRole('button', { name: 'Add' }))
    expect(within(wl).getByText('Checked when you save')).toBeInTheDocument()
    fireEvent.click(within(wl).getByRole('button', { name: 'Save watchlist' }))
    await vi.waitFor(() => expect(calls[0]).toEqual({ symbols: ['SPY', 'COIN', 'ARM'] }))
    expect(await within(wl).findByRole('alert')).toHaveTextContent('You can add 5 new stocks a day (0 left today)')
  })

  it('L9: budget bar renders on active days without duplicating readout, Alt+P opens Start Day (not while typing), Esc closes it', async () => {
    const budget = { dailyLossLimitCents: 25000, realizedLossCents: 10000, remainingLossBudgetCents: 15000, openTradeRiskCents: 0, watchingRiskCents: 10000,
      plannedRiskCents: 10000, simultaneousExposureCents: 10000, totalPlannedExposureCents: 30000, plannedOverCapCents: 5000, simultaneousOverCapCents: 0,
      practiceBlocksUsed: 1, practiceBlocksMax: 2, limitsConfirmed: true }
    mockApi({ day: { riskBudget: budget, closeOutTimer: { visible: false }, ritual: null },
      routes: { 'GET /api/v2/rituals/2026-12-21/morning': () => [{ data: { session: '2026-12-21', ritual: null, releases: [], earnings: [], earningsChecked: false, halfDay: null,
        limits: { riskPerTradeCents: 10000, dailyLossLimitCents: 25000, maxTradesPerDay: 3, maxConsecutiveLosses: 2, closeOutMinutesBeforeClose: 5, closeOutAt: '2026-12-21T20:55:00.000Z', pendingEffectiveSession: null }, carryover: null } }] } })
    window.history.replaceState(null, '', '/?view=schedule')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Schedule' }))
    expect(await screen.findByText('Mon, Dec 21')).toBeInTheDocument()
    const bar = screen.getByLabelText('Risk budget')
    expect(within(bar).getByRole('img', { name: /Realized −\$100 · Active \$100 · Planned \$100 · Limit \$250/ })).toBeInTheDocument()
    expect(bar).toHaveTextContent('Practice · 1 of 2 Long Shots used')
    expect(bar).toHaveTextContent('Limits confirmed')
    const input = document.createElement('input'); document.body.appendChild(input); input.focus()
    fireEvent.keyDown(input, { key: 'p', altKey: true })
    expect(screen.queryByRole('region', { name: 'Start Day' })).toBeNull()
    input.remove()
    fireEvent.keyDown(window, { key: 'p' })
    expect(screen.queryByRole('region', { name: 'Start Day' })).toBeNull()
    fireEvent.keyDown(window, { key: 'A', ctrlKey: true, shiftKey: true })
    fireEvent.keyDown(window, { key: 'p', altKey: true })
    expect(await screen.findByRole('region', { name: 'Start Day' })).toHaveTextContent('No scheduled releases today.')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Start Day' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Dock Partner' })).toBeInTheDocument()
  })

  it('Phase 2: restores Live on settings close, shows closeOutTimer & alert history, per-symbol feed status, and roving tabIndex', async () => {
    let alertCalls = 0
    mockApi({
      day: {
        closeOutTimer: { visible: true, level: 'warning', minutesRemaining: 8, closeOutAt: '2026-12-21T20:55:00.000Z', openTradeSymbols: ['SPY'] },
        feed: { overall: 'DELAYED', symbols: [
          { symbol: 'SPY', state: 'DELAYED', ageMs: 15000, lastPrice: 600.1, lastObservedAt: null },
          { symbol: 'QQQ', state: 'STALE', ageMs: 42000, lastPrice: 500.2, lastObservedAt: null },
        ] },
        events: [{ id: 'e1', kind: 'trade', symbol: 'SPY', state: 'in_trade', current: { entryPrice: '599', stopPrice: '598', goalPrice: '602', windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T16:30:00Z' }, alerts: [], fills: [{ id: 'f1', side: 'buy', price: 599, qty: 100, filledAt: '2026-12-21T14:40:00Z' }] }],
      },
      routes: {
        'GET /api/v2/alerts': () => {
          alertCalls += 1
          return [{ data: { alerts: alertCalls === 1 ? [{ id: 'al1', eventId: 'e1', kind: 'trigger', sentence: 'SPY hit $599.00', firedAt: '2026-12-21T15:10:00Z' }] : [], now: '2026-12-21T15:15:00.000Z' } }]
        },
        'GET /api/v2/settings': () => [{ data: settings() }],
        'GET /api/v2/news': () => [{ data: { items: [] } }],
      },
    })
    window.history.replaceState(null, '', '/?view=live&ticker=SPY')
    render(<App />)
    const banner = await screen.findByRole('banner')
    // The header renders before the day loads; wait for the countdown rather than racing it.
    expect(await within(banner).findByText(/Close-out in 8 min/)).toBeInTheDocument()
    const live = await screen.findByRole('region', { name: 'Live' })
    expect(within(live).getByText('DELAYED · 15s')).toBeInTheDocument()

    // Roving tabIndex on TickerTabs
    const spyTab = within(live).getByRole('tab', { name: /SPY/ })
    const qqqTab = within(live).getByRole('tab', { name: /QQQ/ })
    expect(spyTab).toHaveAttribute('tabIndex', '0')
    expect(qqqTab).toHaveAttribute('tabIndex', '-1')
    spyTab.focus()
    fireEvent.keyDown(spyTab, { key: 'ArrowRight' })
    expect(qqqTab).toHaveAttribute('aria-selected', 'true')
    expect(within(live).getByText(/STALE · 42s ago · not watching/)).toBeInTheDocument()

    // Alert history drawer opens from TopBar and navigates to the alert ticker
    const alertsBtn = await within(banner).findByRole('button', { name: /Alerts/ })
    fireEvent.click(alertsBtn)
    const drawer = screen.getByRole('region', { name: 'Alert history' })
    expect(within(drawer).getByText('SPY hit $599.00')).toBeInTheDocument()
    fireEvent.click(within(drawer).getByText('SPY hit $599.00'))
    expect(within(await screen.findByRole('region', { name: 'Live' })).getByRole('heading', { name: 'SPY' })).toBeInTheDocument()

    // Desk settings live on the Settings home: the account menu links there (no in-desk overlay any more).
    fireEvent.click(within(banner).getByRole('button', { name: /Account/ }))
    expect(within(banner).getByRole('menuitem', { name: 'Risk limits' })).toHaveAttribute('href', '/settings/risk')
    expect(within(banner).getByRole('menuitem', { name: 'Desk settings' })).toHaveAttribute('href', '/settings/desk')
    fireEvent.click(within(banner).getByRole('button', { name: /Account/ }))

    // NewsView shows compact open-trade pill
    fireEvent.click(within(await screen.findByRole('navigation', { name: 'View' })).getByRole('button', { name: 'News' }))
    const news = await screen.findByRole('region', { name: 'News' })
    expect(within(news).getByRole('button', { name: 'Open: SPY · stop $598.00' })).toBeInTheDocument()
  })

  it('Phase 2: DayGrid renders duration tracks behind blocks and MonthCalendar supports arrow keys', async () => {
    mockApi({
      day: {
        events: [{ id: 'e1', kind: 'trade', symbol: 'SPY', state: 'watching', current: { entryPrice: '600', stopPrice: '599', goalPrice: '602', windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T17:00:00Z' }, alerts: [], fills: [] }],
      },
    })
    window.history.replaceState(null, '', '/?view=schedule')
    const r = render(<App />)
    await screen.findByText('Mon, Dec 21')
    expect(r.container.querySelector('.block-track-watching')).not.toBeNull()
    const dec21 = await screen.findByRole('button', { name: /2026-12-21|Mon, Dec 21/ })
    expect(dec21).toHaveAttribute('tabIndex', '0')
    dec21.focus()
    fireEvent.keyDown(dec21, { key: 'ArrowRight' })
    expect(document.activeElement).not.toBe(dec21)
    expect(document.activeElement?.classList.contains('day')).toBe(true)
  })
})
