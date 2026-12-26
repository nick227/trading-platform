import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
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

  it('a missing stop chimes once across polls, with no toast', async () => {
    const chime = vi.spyOn(deskAudio, 'playAlertSound').mockReturnValue({ played: true })
    const NVDA = { id: 'pos_nvda', symbol: 'NVDA', qty: 100, short: false, protection: 'none', bannerDue: true, unprotectedSince: '2026-12-21T15:10:00Z', mentalStopAt: null }
    mockApi({ day: { broker: { connected: true, positions: [NVDA] } } })
    render(<App />)
    await screen.findByRole('banner')
    await vi.waitFor(() => expect(chime).toHaveBeenCalledWith('urgent'))
    expect(chime).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert', { name: /MISSING STOP/ })).toBeNull()
    await vi.advanceTimersByTimeAsync(6000)
    expect(chime).toHaveBeenCalledTimes(1)
  })

  it('Partner floats over every view from its launcher; the columns never move, and Esc closes it', async () => {
    mockApi()
    const { container } = render(<App />)
    const banner = await screen.findByRole('banner')
    const drawer = container.querySelector('.ai-drawer-shell')
    expect(drawer).not.toHaveClass('open')
    fireEvent.click(screen.getByRole('button', { name: /Open Partner/ }))
    expect(drawer).toHaveClass('open')
    expect(within(screen.getByRole('complementary', { name: 'Calendar' })).getByText('December 2026')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'This week' })).toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(drawer).not.toHaveClass('open')
  })

  it('Ctrl/Cmd + K opens the command palette; a command runs the desk’s own handler and closes it', async () => {
    mockApi()
    render(<App />)
    await screen.findByRole('banner')
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true })
    const input = await screen.findByRole('combobox', { name: 'Type a command or a question' })
    fireEvent.change(input, { target: { value: 'suggestions' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
    expect(await screen.findByRole('region', { name: 'Daily planning' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'K', metaKey: true })
    fireEvent.keyDown(await screen.findByRole('combobox', { name: 'Type a command or a question' }), { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull()
  })

  it('renders the workspace: month and day summary, hour grid, Daily planning rail, and a quiet Partner launcher', async () => {
    mockApi()
    render(<App />)
    const banner = await screen.findByRole('banner')
    expect(await screen.findByText('Mon, Dec 21')).toBeInTheDocument()
    expect(within(banner).getByRole('link', { name: 'Standard · $100 a trade' })).toBeInTheDocument()
    expect(within(banner).getByText('No prices')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Start here' })).toBeNull()
    expect(screen.queryByRole('button', { name: /sample/i })).toBeNull()
    expect(screen.getByRole('region', { name: 'Trading day' })).toHaveTextContent('Today’s suggestions didn’t arrive.')
    const list = screen.getByRole('region', { name: 'Daily planning' })
    expect(list).toHaveTextContent('Today’s suggestions didn’t arrive.')
    expect(screen.queryByRole('tab', { name: /Ideas|Schedule/ })).toBeNull()
    expect(screen.queryByText(/Safety rule|Close-out time/)).toBeNull()
    expect(screen.getByText('Sell by 2:55 PM')).toBeInTheDocument()
    expect(await screen.findByText('December 2026')).toBeInTheDocument()
    expect(await screen.findByLabelText('Legend')).toHaveTextContent('Clean')
    fireEvent.click(screen.getByRole('button', { name: 'P&L' }))
    expect(screen.getByLabelText('Legend')).toHaveTextContent('Ideas only')
    // AI off: no AI starters and no notice about it; the common questions still work.
    fireEvent.click(screen.getByRole('button', { name: /Open Partner/ }))
    expect(screen.getByPlaceholderText('Ask a question')).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Review today’s plan' })).toBeNull()
    expect(screen.getByRole('button', { name: 'How is my position size worked out?' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Partner' })).not.toHaveTextContent(/never trades|AI is off|this month|Today’s limits/)
  })

  it('Ask AI widens only when asked (Ctrl/Cmd+Shift+A or the button), Esc docks it, and an alert never widens it', async () => {
    let alerts = []
    mockApi({ routes: { 'GET /api/v2/alerts': () => [{ data: { alerts, now: '2026-12-21T15:21:00.000Z' } }] } })
    const { container } = render(<App />)
    await screen.findByRole('banner')
    const app = () => container.querySelector('.app')
    expect(app()).not.toHaveClass('ai-wide')
    fireEvent.keyDown(window, { key: 'A', ctrlKey: true, shiftKey: true })
    expect(app()).toHaveClass('ai-wide')
    expect(screen.queryByLabelText('Context')).toBeNull() // nothing selected and AI off: no context line at all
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
    expect(await within(banner).findByRole('button', { name: 'Market closed · No broker' })).toBeInTheDocument()
    expect(within(banner).queryByText('No prices')).toBeNull()
  })

  it('jumps to a picked day and says when the market is closed', async () => {
    const calls = mockApi()
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '2026-12-20 (market closed)' }))
    expect(await screen.findByText('The market is closed on Sun, Dec 20.')).toBeInTheDocument()
    expect(calls).toContain('/api/v2/day?session=2026-12-20')
  })

  it('a suggestion opens in the right rail: if/then steps that name no unknown price, visible evidence, and Back', async () => {
    mockApi({ day: { plan: { published: true, predictions: [{ id: 'p1', symbol: 'SPY', setupId: 'orb', setupVersion: 'v1', source: 'backfill',
      windowStartAt: '2026-12-21T15:35:00Z', windowEndAt: '2026-12-21T16:30:00Z', publishedAt: '2026-12-21T13:55:00Z', frozenAt: '2026-12-21T13:55:00Z',
      rules: { entry: null, stop: null, goal: null, spec: { goal: { r: 2 } } }, evidence: { verdict: 'no_proven_edge', backtest: { n: 14, avg_r: -0.1, goal_rate: 0.2, stock_days: 30 } } }] } } })
    render(<App />)
    const grid = await screen.findByRole('region', { name: 'Trading day' })
    fireEvent.click(await within(grid).findByRole('button', { name: /SPY · Above first 5-min high/ }))
    const trade = await screen.findByRole('region', { name: 'SPY trade' })
    expect(trade).toHaveTextContent('Suggested trade')
    expect(trade).toHaveTextContent('SPY trades above its first 5-minute high')
    expect(trade).toHaveTextContent('The share count is worked out when the buy price is known.')
    expect(trade).not.toHaveTextContent(/Buy @/)
    expect(within(trade).getByRole('region', { name: 'Alpha Engine evidence' })).toHaveTextContent('Practice · no proven edge')
    expect(trade.querySelector('details')).toBeNull() // evidence is never collapsed
    expect(trade).toHaveTextContent('Tested on 30 past days, it would have triggered 14 times. 20% would have reached the target. On average a trade would have made −$10 on a $100 risk, after trading costs. This is history, not a forecast.')
    expect(within(trade).getByRole('button', { name: 'Add to schedule' })).toBeEnabled()
    expect(within(trade).getByRole('button', { name: 'Not today' })).toBeEnabled()
    expect(screen.getByRole('region', { name: 'Trading day' })).toBeInTheDocument() // the schedule stays beside it
    fireEvent.click(within(trade).getByRole('button', { name: '← Back' }))
    expect(await screen.findByRole('region', { name: 'Daily planning' })).toBeInTheDocument()
  })

  it('Add to schedule sizes with the chosen amount, starts watching with an Undo toast, and the alert offers I bought', async () => {
    const IDEA = { id: 'p1', symbol: 'SPY', setupId: 'pd_reclaim', setupVersion: 'v1', source: 'backfill',
      windowStartAt: '2026-12-21T15:20:00Z', windowEndAt: '2026-12-21T16:30:00Z', publishedAt: '2026-12-21T13:55:00Z', frozenAt: '2026-12-21T13:55:00Z',
      rules: { entry: 600, stop: 599, goal: 602 }, evidence: { n: 14, validated: false } }
    const version = { id: 'v1', version: 1, author: 'user', mode: 'watching', triggerMode: 'cross', entryPrice: '600', stopPrice: '599', goalPrice: '602',
      windowStartAt: IDEA.windowStartAt, windowEndAt: IDEA.windowEndAt, sizedQty: 200, sizingInputs: { riskCents: 20000 } }
    let event = null
    let alerts = []
    const posted = []
    const calls = mockApi({
      routes: {
        'GET /api/v2/day': () => [{ data: dayPayload('2026-12-21', { plan: { published: true, predictions: [IDEA] }, events: event ? [event] : [] }) }],
        'POST /api/v2/events': (body) => { posted.push(body); event = { id: 'e1', kind: 'trade', symbol: 'SPY', state: 'planned', predictionId: body.predictionId, current: version, fills: [] }; return [{ data: { event, current: version } }] },
        'POST /api/v2/events/e1/state': (body) => { event = { ...event, state: body.state }; return [{ data: { event, current: version } }] },
        'GET /api/v2/alerts': () => [{ data: { alerts, now: '2026-12-21T15:21:00.000Z' } }],
      },
    })
    render(<App />)
    const grid = await screen.findByRole('region', { name: 'Trading day' })
    fireEvent.click(await within(grid).findByRole('button', { name: /SPY · Above \$600\.00/ }))
    const trade = await screen.findByRole('region', { name: 'SPY trade' })
    expect(trade).toHaveTextContent('100 shares, about $60,000 to buy. If the stop is hit you lose about $100; at the target you make about $200.')
    fireEvent.change(within(trade).getByRole('textbox', { name: 'Risk in dollars' }), { target: { value: '200' } })
    fireEvent.click(within(trade).getByRole('button', { name: 'Add to schedule' }))
    expect(await screen.findByText('WATCHING · SPY')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    expect(posted).toEqual([{ predictionId: 'p1', riskCents: 20000 }])
    expect(calls).toContain('POST /api/v2/events/e1/state')
    const waiting = await screen.findByRole('region', { name: 'SPY trade' })
    expect(await within(waiting).findByText('Watching')).toBeInTheDocument()
    expect(waiting).toHaveTextContent('Planned: 200 shares, risking about $200.')
    expect(within(waiting).getByRole('button', { name: 'I bought' })).toBeInTheDocument()
    expect(within(waiting).getByRole('button', { name: 'Copy order' })).toBeInTheDocument()
    expect(within(waiting).getByRole('button', { name: 'Remove' })).toBeInTheDocument()
    expect(within(waiting).queryByRole('button', { name: /Live|Exit|Review/ })).toBeNull()
    alerts = [{ id: 'a1', eventId: 'e1', kind: 'trigger', price: 600.05, firedAt: '2026-12-21T15:22:00.000Z', feed: 'iex', sentence: 'SPY hit $600.05 — your buy price',
      ticket: 'BUY 200 SPY LIMIT $600.30' }]
    await vi.advanceTimersByTimeAsync(2_100)
    expect(await screen.findByText('SPY hit $600.05 — your buy price')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'I bought' }).length).toBeGreaterThan(1)
  })

  it('a Morning Breakout added before its levels exist still starts watching (the server decides), so its alert can come', async () => {
    const IDEA = { id: 'p9', symbol: 'NVDA', setupId: 'orb', setupVersion: 'v1', source: 'backfill',
      windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T16:00:00Z', publishedAt: '2026-12-21T13:55:00Z', frozenAt: '2026-12-21T13:55:00Z',
      rules: {}, evidence: { n: 14, validated: false } }
    const version = { id: 'v9', version: 1, author: 'user', mode: 'watching', triggerMode: 'cross', entryPrice: null, stopPrice: null, goalPrice: null,
      windowStartAt: IDEA.windowStartAt, windowEndAt: IDEA.windowEndAt, sizedQty: null }
    let event = null
    const calls = mockApi({
      routes: {
        'GET /api/v2/day': () => [{ data: dayPayload('2026-12-21', { now: '2026-12-21T13:00:00.000Z', marketOpen: false, plan: { published: true, predictions: [IDEA] }, events: event ? [event] : [] }) }],
        'POST /api/v2/events': (body) => { event = { id: 'e9', kind: 'trade', symbol: 'NVDA', state: 'planned', predictionId: body.predictionId, current: version, fills: [] }; return [{ data: { event, current: version } }] },
        'POST /api/v2/events/e9/state': (body) => { event = { ...event, state: body.state }; return [{ data: { event, current: version } }] },
        'GET /api/v2/alerts': () => [{ data: { alerts: [], now: '2026-12-21T13:00:00.000Z' } }],
      },
    })
    render(<App />)
    const grid = await screen.findByRole('region', { name: 'Trading day' })
    fireEvent.click(await within(grid).findByRole('button', { name: /NVDA/ }))
    const trade = await screen.findByRole('region', { name: 'NVDA trade' })
    fireEvent.click(within(trade).getByRole('button', { name: 'Add to schedule' }))
    await waitFor(() => expect(calls).toContain('POST /api/v2/events/e9/state'))
  })

  it('records the buy and the sale on the Trade screen, then asks if the plan was followed', async () => {
    const IDEA = { id: 'p1', symbol: 'SPY', setupId: 'pd_reclaim', setupVersion: 'v1', source: 'backfill',
      windowStartAt: '2026-12-21T15:20:00Z', windowEndAt: '2026-12-21T16:30:00Z', publishedAt: '2026-12-21T13:55:00Z', frozenAt: '2026-12-21T13:55:00Z',
      rules: { entry: 600, stop: 599, goal: 602 }, evidence: { n: 14, validated: false } }
    const version = { id: 'v1', version: 1, author: 'user', mode: 'watching', triggerMode: 'cross', entryPrice: '600', stopPrice: '599', goalPrice: '602',
      windowStartAt: IDEA.windowStartAt, windowEndAt: IDEA.windowEndAt, sizedQty: 100 }
    let event = { id: 'e1', kind: 'trade', symbol: 'SPY', state: 'watching', predictionId: 'p1', current: version, alerts: [], fills: [] }
    const bodies = []
    const checkIns = []
    mockApi({
      routes: {
        'GET /api/v2/day': () => [{ data: dayPayload('2026-12-21', { plan: { published: true, predictions: [IDEA] }, events: [event] }) }],
        'POST /api/v2/events/e1/fills': (body) => {
          bodies.push(body)
          const fill = { id: `f${bodies.length}`, side: body.side, price: body.price, qty: body.qty, filledAt: '2026-12-21T15:25:00Z' }
          event = { ...event, state: body.side === 'buy' ? 'in_trade' : 'done', fills: [...event.fills, fill] }
          return [{ data: { state: event.state } }]
        },
        'POST /api/v2/events/e1/check-in': (body) => { checkIns.push(body); event = { ...event, checkIn: body.answer, checkInNote: body.note }; return [{ data: event }] },
        'GET /api/v2/alerts': () => [{ data: { alerts: [], now: '2026-12-21T15:21:00.000Z' } }],
      },
    })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: /SPY · Above \$600\.00/ }))
    let trade = await screen.findByRole('region', { name: 'SPY trade' })
    fireEvent.click(within(trade).getByRole('button', { name: 'I bought' }))
    fireEvent.change(within(trade).getByRole('textbox', { name: 'Buy price' }), { target: { value: '600.10' } })
    fireEvent.click(within(trade).getByRole('button', { name: 'Save buy' }))
    trade = await screen.findByRole('region', { name: 'SPY trade' })
    expect(await within(trade).findByText('Holding')).toBeInTheDocument()
    expect(trade).toHaveTextContent('100 shares at $600.10')
    fireEvent.click(within(trade).getByRole('button', { name: 'I sold' }))
    fireEvent.change(within(trade).getByRole('textbox', { name: 'Sale price' }), { target: { value: '599' } })
    fireEvent.click(within(trade).getByRole('button', { name: 'Save sale' }))
    expect(await within(trade).findByText('Closed')).toBeInTheDocument()
    expect(trade).toHaveTextContent('−$110')
    expect(bodies).toEqual([{ side: 'buy', price: 600.1, qty: 100 }, { side: 'sell', price: 599, qty: 100 }])
    expect(trade).not.toHaveTextContent(/cooldown|R\b/)
    expect(document.querySelector('.trade-screen canvas, .trade-screen svg')).toBeNull()
    fireEvent.click(within(trade).getByRole('radio', { name: 'I got in late' }))
    fireEvent.change(within(trade).getByRole('textbox', { name: 'Note' }), { target: { value: 'chased the cross' } })
    fireEvent.click(within(trade).getByRole('button', { name: 'Save' }))
    expect(await within(trade).findByText('I got in late. “chased the cross”')).toBeInTheDocument()
    expect(checkIns).toEqual([{ answer: 'late', note: 'chased the cross' }])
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

  it('the top bar names three places; Live and News stay reachable by URL, each with a way back', async () => {
    mockApi()
    render(<App />)
    const nav = await screen.findByRole('navigation', { name: 'View' })
    expect(within(nav).getAllByRole('button').map((b) => b.textContent)).toEqual(['Schedule', 'Portfolio', 'Explore'])
    expect(within(nav).getByRole('button', { name: 'Schedule' })).toHaveAttribute('aria-current', 'page')
    window.history.pushState({}, '', '/live'); window.dispatchEvent(new window.PopStateEvent('popstate'))
    expect(await screen.findByRole('region', { name: 'Live' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Zoom' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '← Schedule' }))
    await vi.waitFor(() => expect(window.location.pathname).toBe('/schedule'))
    window.history.pushState({}, '', '/news'); window.dispatchEvent(new window.PopStateEvent('popstate'))
    expect(await screen.findByRole('region', { name: 'News' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '← Schedule' })).toBeInTheDocument()
  })

  it('one workspace: switching views changes only the centre; the rails, the day and Partner stay mounted', async () => {
    mockApi()
    const { container } = render(<App />)
    const nav = await screen.findByRole('navigation', { name: 'View' })
    fireEvent.click(screen.getByRole('button', { name: /Open Partner/ }))
    const partner = within(container.querySelector('.ai-drawer-shell')).getByRole('region', { name: 'Partner' })
    const left = container.querySelector('aside.left')
    const summary = screen.getByRole('region', { name: 'Your day' })
    for (const v of ['Portfolio', 'Explore', 'Schedule']) {
      fireEvent.click(within(nav).getByRole('button', { name: v }))
      await vi.waitFor(() => expect(window.location.pathname).toBe(`/${v.toLowerCase()}`))
      expect(container.querySelector('aside.left')).toBe(left) // the same element: never re-mounted
      expect(screen.getByRole('region', { name: 'Your day' })).toBe(summary)
      expect(container.querySelector('aside.right')).toBeInTheDocument()
      expect(within(container.querySelector('.ai-drawer-shell')).getByRole('region', { name: 'Partner' })).toBe(partner)
    }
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

  it('opening a suggestion makes its stock the active ticker; Open chart shows it in Live with the Trade screen beside it', async () => {
    mockApi({ day: PLAN })
    render(<App />)
    const grid = await screen.findByRole('region', { name: 'Trading day' })
    fireEvent.click(await within(grid).findByRole('button', { name: /SPY · Above \$601\.00/ }))
    await vi.waitFor(() => expect(window.location.search).toContain('ticker=SPY'))
    fireEvent.click(within(screen.getByRole('region', { name: 'SPY trade' })).getByRole('button', { name: 'Open chart' }))
    const live = await screen.findByRole('region', { name: 'Live' })
    expect(within(live).getByRole('heading', { name: 'SPY' })).toBeInTheDocument()
    expect(within(live).getByRole('img', { name: /SPY price chart, with Target \$605\.00, Entry \$601\.00, Stop \$599\.00/ })).toBeInTheDocument()
    expect(within(live).queryByText(/spread/i)).toBeNull()
    // The right column keeps the trade, without a second chart.
    const side = screen.getByRole('region', { name: 'SPY trade' })
    expect(within(side).getByRole('button', { name: 'Add to schedule' })).toBeInTheDocument()
    expect(side.querySelector('svg, canvas')).toBeNull()
  })

  it('News lists the ticker’s headlines and jumps to Live for it', async () => {
    window.history.replaceState(null, '', '/?view=news&ticker=QQQ')
    mockApi({ routes: NEWS })
    render(<App />)
    const news = await screen.findByRole('region', { name: 'News' })
    expect(await within(news).findByText('QQQ hits a record')).toBeInTheDocument()
    fireEvent.click(within(news).getByRole('button', { name: 'Open QQQ chart' }))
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
    fireEvent.click(within(await screen.findByRole('navigation', { name: 'View' })).getByRole('button', { name: 'Portfolio' }))
    await vi.waitFor(() => expect(window.location.pathname).toBe('/portfolio'))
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
    expect(within(banner).getByRole('menuitem', { name: 'How it works' })).toHaveAttribute('href', '/welcome')
    expect(screen.queryByRole('note', { name: /Guide for/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Show guide|Hide guide/ })).toBeNull()
  })

  it('Live explains empty state and defines metrics mechanically on click', async () => {
    window.history.replaceState(null, '', '/?view=live&ticker=SPY')
    mockApi({ day: { loggedTrades: 9 } })
    render(<App />)
    const live = await screen.findByRole('region', { name: 'Live' })
    expect(await within(live).findByText('Nothing on your schedule for this stock today.')).toBeInTheDocument()
    expect(within(live).getByRole('button', { name: '+ Your own SPY trade' })).toBeInTheDocument()
    expect(within(live).getByRole('button', { name: 'Open Schedule →' })).toBeInTheDocument()
    expect(within(live).queryByText('At stake')).toBeNull() // nothing open, so nothing to say
    expect(within(live).queryByText(/Open heat|loss budget/)).toBeNull()
    const q = within(live).getByRole('button', { name: 'About aeBackdrop' })
    fireEvent.click(q)
    expect(within(live).getByRole('tooltip')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(within(live).queryByRole('tooltip')).toBeNull()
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
    fireEvent.click(screen.getByRole('button', { name: /Open Partner/ }))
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
    expect(within(news).getByRole('button', { name: 'Open NVDA chart' })).toBeInTheDocument()
    expect(within(news).queryByRole('button', { name: 'Triage with AI' })).toBeNull() // AI off
    const earn = within(news).getByRole('region', { name: 'Upcoming earnings' })
    expect(earn).toHaveTextContent('NVDA')
    expect(earn).toHaveTextContent('3 days')
    expect(earn).toHaveTextContent('Watching today')
    expect(earn).not.toHaveTextContent('AAPL') // beyond 14 days
    const bd = await within(news).findByRole('region', { name: 'Market backdrop' })
    await vi.waitFor(() => expect(bd).toHaveTextContent('+1.0%')) // SPY 606 vs 600
    expect(bd).toHaveTextContent('+1.7%') // 600 vs 590 over 5 days
    fireEvent.change(within(news).getByRole('combobox', { name: 'Stock' }), { target: { value: 'SPY' } })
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
    expect(within(screen.getByRole('region', { name: 'Trading day' })).getByText('Monthly options expiration')).toBeInTheDocument()
    // Daily planning lists the day's releases too, with their time.
    const events = within(screen.getByRole('region', { name: 'Daily planning' })).getByRole('region', { name: 'Market events' })
    expect(events).toHaveTextContent('Monthly options expiration')
    expect(events).toHaveTextContent('Fed rate decision')
    expect(screen.queryByRole('region', { name: 'Drafts' })).toBeNull() // hidden at zero
  })

  it('your saved trades without a time are listed under Not scheduled yet and open the form to pick one', async () => {
    mockApi({ day: { macro: MACRO, unscheduled: tray }, routes })
    render(<App />)
    const list = await screen.findByRole('region', { name: 'Daily planning' })
    expect(await within(list).findByText('Not scheduled yet')).toBeInTheDocument()
    expect(within(list).getByRole('button', { name: /AAPL.*Pullback hold · pick a time/ })).toBeInTheDocument()
    fireEvent.click(within(list).getByRole('button', { name: /NVDA.*Your trade · pick a time/ }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('+ Add → Trade plan saves for later or schedules directly onto the grid', async () => {
    mockApi({ day: { macro: { covered: true, items: [] }, unscheduled: [] }, routes })
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: '+ Add' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /^Trade plan/ }))
    const dialog = screen.getByRole('dialog', { name: /Your own trade/ })
    fireEvent.change(within(dialog).getByLabelText('Ticker'), { target: { value: 'QQQ' } })
    fireEvent.change(within(dialog).getByLabelText('Entry'), { target: { value: '228.50' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save for later' }))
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

  it('Trade size: picking a preset sets the amount only, and saving applies it at once', async () => {
    mockApi({ routes: {
      'GET /api/v2/settings': () => [{ data: settings() }],
      'PUT /api/v2/settings/risk': (b) => { calls.push(b); return [{ data: { riskProfile: { ...RISK, ...b }, pendingRiskChanges: null, appliedNow: Object.keys(b), queuedForNextSession: [] } }] } } })
    render(<App />)
    const risk = await screen.findByRole('region', { name: 'Trade size' })
    expect(risk).not.toHaveTextContent(/Cooldown|Losses in a row/)
    fireEvent.click(within(risk).getByRole('radio', { name: /Micro/ }))
    fireEvent.click(within(risk).getByRole('button', { name: 'Save' }))
    await vi.waitFor(() => expect(calls[0]).toMatchObject({ riskPerTradeCents: 1_000, dailyLossLimitCents: 3_000 }))
    expect(calls[0]).not.toHaveProperty('maxTradesPerDay') // trades a day is a Daily plan choice (MP5)
    expect(risk).not.toHaveTextContent(/trades suggested/)
    expect(await within(risk).findByText('Saved.')).toBeInTheDocument()
  })

  it('Daily plan: trades a day and hours you trade save as activity, never money', async () => {
    mockApi({ routes: {
      'GET /api/v2/settings': () => [{ data: settings() }],
      'PUT /api/v2/settings/risk': (b) => { calls.push(['risk', b]); return [{ data: { riskProfile: { ...RISK, ...b } } }] },
      'PUT /api/v2/settings/preferences': (b) => { calls.push(['prefs', b]); return [{ data: {} }] } } })
    window.history.replaceState(null, '', '/settings/desk')
    render(<App />)
    const plan = await screen.findByRole('form', { name: 'Daily plan' })
    fireEvent.change(within(plan).getByLabelText('Trades suggested per day'), { target: { value: '4' } })
    fireEvent.click(within(plan).getByRole('radio', { name: 'The first hour' }))
    fireEvent.click(within(plan).getByRole('button', { name: 'Save' }))
    await vi.waitFor(() => expect(calls).toEqual([['risk', { maxTradesPerDay: 4 }], ['prefs', { tradingHours: 'first_hour' }]]))
    expect(await within(plan).findByText('Saved.')).toBeInTheDocument()
  })

  it('switching to Eastern relabels the grid without moving the session', async () => {
    let zone = 'America/Chicago'
    mockApi({ day: { events: [{ id: 'e1', kind: 'trade', symbol: 'SPY', state: 'planned', current: { entryPrice: '600', stopPrice: '599', goalPrice: '602', sizedQty: 100, windowStartAt: '2026-12-21T15:30:00Z', windowEndAt: '2026-12-21T16:30:00Z' } }] }, routes: {
      'GET /api/v2/settings': () => [{ data: settings({ preferences: { ...settings().preferences, displayTimezone: zone } }) }],
      'PUT /api/v2/settings/preferences': (b) => { calls.push(b); zone = b.displayTimezone; return [{ data: {} }] } } })
    window.history.replaceState(null, '', '/settings/account')
    render(<App />)
    const display = await screen.findByRole('region', { name: 'Time zone' })
    fireEvent.change(within(display).getByLabelText('Time zone'), { target: { value: 'America/New_York' } })
    await vi.waitFor(() => expect(calls[0]).toEqual({ displayTimezone: 'America/New_York' }))
    fireEvent.click(within(screen.getByRole('navigation', { name: 'View' })).getByRole('button', { name: 'Schedule' }))
    expect(await screen.findByText('TIME ET')).toBeInTheDocument()
    expect(screen.getAllByText('9 AM').length).toBeGreaterThan(0) // the 8 AM CT hour line
    expect(screen.queryByText('7 AM')).toBeNull() // grid still starts at 7 AM CT = 8 AM ET
  })

  it('Your stocks: core tickers are not listed; search adds a real ticker and saves at once', async () => {
    const watchlist = [
      { symbol: 'SPY', sortOrder: 0, hasMorningIdeas: true, capabilities: { tier: 'core', backfill: 'ready', radar: false } },
      { symbol: 'COIN', sortOrder: 1, hasMorningIdeas: false, capabilities: { symbol: 'COIN', tier: 'expanded', backfill: 'ready', liveFeedSlot: 'polling', pastDaysStatus: 'full', earningsChecked: false, radar: false } }]
    mockApi({ routes: { 'GET /api/v2/settings': () => [{ data: settings({ watchlist }) }],
      'GET /api/v2/symbols/search': () => [{ data: [{ symbol: 'ARM', name: 'Arm Holdings', exchange: 'NASDAQ', core: false }] }],
      'PUT /api/v2/settings/watchlist': (b) => { calls.push(b); return [{ data: [] }] } } })
    window.history.replaceState(null, '', '/settings/desk')
    render(<App />)
    const wl = await screen.findByRole('region', { name: 'Your stocks' })
    expect(within(wl).queryByText('SPY')).toBeNull()
    expect(within(wl).getByText('COIN')).toBeInTheDocument()
    fireEvent.change(within(wl).getByRole('combobox', { name: 'Add a stock' }), { target: { value: 'arm' } })
    fireEvent.mouseDown(await within(wl).findByRole('option', { name: /ARM/ }))
    await vi.waitFor(() => expect(calls[0]).toEqual({ symbols: ['COIN', 'ARM'] }))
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
    expect(within(banner).getByRole('menuitem', { name: 'Trade size' })).toHaveAttribute('href', '/settings/risk')
    expect(within(banner).getByRole('menuitem', { name: 'Daily plan' })).toHaveAttribute('href', '/settings/desk')
    fireEvent.click(within(banner).getByRole('button', { name: /Account/ }))

    // NewsView (reached by URL now) shows compact open-trade pill
    window.history.pushState({}, '', '/news'); window.dispatchEvent(new window.PopStateEvent('popstate'))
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
