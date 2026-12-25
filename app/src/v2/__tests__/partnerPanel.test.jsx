import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { BRAND } from '../../config/brand.js'
import { PartnerPanel } from '../PartnerPanel.jsx'
import { selectedIdeaId, previewTarget } from '../askAi.js'

const PROPOSAL = { idea_id: 'p1', symbol: 'NVDA', before: { entry: 141.72, stop: 139.9, goal: 145.36, window_ct: '9:00 AM–1:30 PM' },
  after: { entry: 141.72, stop: 139.9, goal: 144.5, window_end_ct: '12:30 PM' }, shares: 54, risk_dollars: 98.28,
  reason: { text: 'A closer goal fits the typical day better.', source: 'opinion' }, status: 'pending' }
const TURN = { id: 't1', action: 'chat', message: 'Tighten the goal?', at: '2026-12-21T15:00:00Z', reply: {
  claims: [{ text: 'NVDA usually moves $7.28 high-to-low.', source: 'measured' }],
  stance_updates: [{ idea_id: 'p1', stance: 'skip', from: 'take', cause: 'Earnings moved to tonight.', reasons: [{ text: 'That is earnings risk.', source: 'user' }], condition: null }],
  proposal: PROPOSAL,
  impact: { symbol: 'NVDA', headline: 'Chip export package passes', level: 'watch', relevance_today: 'Could add volatility.', conflicts_with_plan: null, action: 'hold_steady', source: 'user' },
  removed: [{ where: 'claim', numbers: [7.5] }],
} }
const DAY = { plan: { predictions: [{ id: 'p1', symbol: 'NVDA', setupId: 'pd_reclaim' }] }, events: [], risk: { riskPerTradeCents: 10000, autoFlattenAtCt: '14:55', lossBudgetLeftCents: 25000, tradesLeft: 3, locked: false } }

function mockApi({ enabled = true, decide } = {}) {
  const calls = []
  globalThis.fetch = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), 'http://localhost')
    calls.push(`${init.method ?? 'GET'} ${url.pathname}`)
    const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
    if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled, model: 'gpt-5.4-mini', budgetCents: 2500, spentCents: 7 } })
    if (url.pathname === '/api/v2/feed') return json({ data: { items: [{ type: 'ai', ...TURN }], stances: {} } })
    if (url.pathname === '/api/v2/ai/turns/t1/proposal') return decide ? decide(JSON.parse(init.body)) : json({ data: { proposal: { ...PROPOSAL, status: 'applied' } } })
    return json({ error: 'not found' }, 404)
  })
  return calls
}
afterEach(() => vi.restoreAllMocks())

describe('Ask AI panel', () => {
  it('renders the typed cards: sources, view change with its cause, Before → After, impact meter, removed note', async () => {
    mockApi()
    render(<PartnerPanel day={DAY} session="2026-12-21" />)
    const panel = await screen.findByRole('region', { name: 'Partner' })
    await screen.findByText('NVDA usually moves $7.28 high-to-low.')
    expect(panel).toHaveTextContent('Measured')
    expect(panel).toHaveTextContent('Matches your rules → Conflicts with your rules')
    expect(panel).toHaveTextContent('Rule check: Hold steady — no change')
    expect(panel).toHaveTextContent('Changed because: Earnings moved to tonight.')
    expect(panel).toHaveTextContent('NVDA · Back Above Yesterday’s High')
    expect(panel).toHaveTextContent('NVDA · Move target $145.36 → $144.50 · Window end → 12:30 PM')
    expect(panel).toHaveTextContent('54 shares · $98.28 risk')
    expect(panel).toHaveTextContent('Suggestion only — not backtested')
    expect(screen.getByLabelText('Impact: Watch')).toBeInTheDocument()
    expect(panel).toHaveTextContent(`From text you pasted — ${BRAND.name} cannot verify it.`)
    expect(panel).toHaveTextContent('1 statement removed')
    expect(panel).not.toHaveTextContent('$0.07 / $25 this month')
    expect(panel).not.toHaveTextContent('never trades')
  })

  it('Preview hands the proposal to the grid; Apply posts the decision and reloads', async () => {
    const calls = mockApi()
    const onPreview = vi.fn()
    render(<PartnerPanel day={DAY} session="2026-12-21" onPreview={onPreview} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Preview' }))
    expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ idea_id: 'p1', turnId: 't1' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    await waitFor(() => expect(calls).toContain('POST /api/v2/ai/turns/t1/proposal'))
    expect(calls.filter((c) => c === 'GET /api/v2/feed').length).toBeGreaterThan(1)
  })

  it('shows the server’s refusal when Apply no longer fits, and disables everything when off', async () => {
    mockApi({ decide: () => ({ ok: false, status: 409, statusText: '', json: async () => ({ error: { code: 'AI_ERROR', message: 'Can’t apply it now: no trades left today' } }) }) })
    render(<PartnerPanel day={DAY} session="2026-12-21" />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('no trades left today')
  })

  it('expanded view pins the context strip', async () => {
    mockApi()
    render(<PartnerPanel day={DAY} session="2026-12-21" expanded selected={{ id: 'idea:p1', kind: 'idea', symbol: 'NVDA' }} />)
    const ctx = await screen.findByLabelText('Context')
    expect(within(ctx).getByText('NVDA · Back Above Yesterday’s High')).toBeInTheDocument()
    expect(ctx).not.toHaveTextContent(/Budget left|trades left|close-out/)
    expect(screen.getByRole('button', { name: 'Dock Partner' })).toBeInTheDocument()
  })
})

describe('helpers', () => {
  it('finds the idea id behind a selection and the grid block behind a preview', () => {
    expect(selectedIdeaId({ id: 'idea:p1' })).toBe('p1')
    expect(selectedIdeaId({ id: 'event:e9' })).toBe('e9')
    expect(selectedIdeaId({ id: 'group:x' })).toBeNull()
    const blocks = [{ id: 'group:orb', group: [{ id: 'p1' }, { id: 'p2' }] }, { id: 'event:e9' }]
    expect(previewTarget(blocks, { idea_id: 'p2' }).id).toBe('group:orb')
    expect(previewTarget(blocks, { idea_id: 'e9' }).id).toBe('event:e9')
    expect(previewTarget(blocks, null)).toBeNull()
  })
})

describe('Partner feed (no AI)', () => {
  const WELCOME = { type: 'system', id: 'm1', templateKey: 'eod_summary', title: 'Today’s summary', body: 'The market is closed. Here is how today went.', dismissible: true, at: '2026-12-23T14:00:00Z',
    actions: [{ id: 'review', label: 'Open the day’s review', type: 'client', handler: 'open_evening_review', primary: true }, { id: 'risk', label: 'Open risk style', type: 'route', to: '/settings/risk' },
      { id: 'bad', label: 'Buy now', type: 'client', handler: 'place_order' }, { id: 'wk', label: 'Review my week', type: 'prompt', prompt: 'review_week' }] }

  function feedApi({ enabled = false } = {}) {
    const calls = []
    const asked = []
    globalThis.fetch = vi.fn(async (input, init = {}) => {
      const url = new URL(String(input), 'http://localhost')
      calls.push(`${init.method ?? 'GET'} ${url.pathname}${init.body ? ` ${init.body}` : ''}`)
      const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled, model: 'gpt-5.4-mini' } })
      if (url.pathname === '/api/v2/feed') return json({ data: { items: [WELCOME, ...asked], stances: {}, questions: [{ key: 'sizing', question: 'How is my position size worked out?' }, { key: 'orders', question: 'Does the desk place trades for me?' }] } })
      if (url.pathname === '/api/v2/feed/qa') {
        asked.push({ type: 'system', id: 'q1', templateKey: 'qa.sizing', question: 'How is my position size worked out?', body: 'The desk divides the amount you are willing to lose on one trade by the distance between your entry price and your stop price.', actions: [], dismissible: true, at: '2026-12-23T14:05:00Z' })
        return json({ data: {} })
      }
      if (url.pathname === '/api/v2/feed/m1/dismiss') return json({ data: { id: 'm1' } })
      return json({ error: 'not found' }, 404)
    })
    return calls
  }

  it('a card’s buttons go to the desk, unknown ones are dropped, AI ones are left out, and nothing says AI is off', async () => {
    feedApi()
    const onAction = vi.fn()
    render(<PartnerPanel session="2026-12-23" onAction={onAction} />)
    const panel = await screen.findByRole('region', { name: 'Partner' })
    await screen.findByText('Today’s summary')
    expect(panel).not.toHaveTextContent(/AI is off|Welcome to the desk|Getting started|sample/i)
    expect(screen.queryByRole('button', { name: 'Buy now' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Review my week/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open the day’s review' }))
    expect(onAction).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'client', handler: 'open_evening_review' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open risk style' }))
    expect(onAction).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'route', to: '/settings/risk' }))
  })

  it('answers a common question at once and keeps it; dismiss posts; free text with AI off gets a plain note', async () => {
    const calls = feedApi()
    render(<PartnerPanel session="2026-12-23" />)
    fireEvent.click(await screen.findByRole('button', { name: 'How is my position size worked out?' }))
    await screen.findByText(/The desk divides the amount you are willing to lose/) // at once, from the template
    await waitFor(() => expect(calls).toContain('POST /api/v2/feed/qa {"session":"2026-12-23","key":"sizing"}'))
    await waitFor(() => expect(screen.getAllByText(/The desk divides the amount you are willing to lose/)).toHaveLength(1)) // the kept copy replaces it
    expect(screen.queryByRole('button', { name: 'How is my position size worked out?' })).toBeNull() // asked today
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Today’s summary' }))
    await waitFor(() => expect(calls.some((c) => c.startsWith('POST /api/v2/feed/m1/dismiss'))).toBe(true))
    const input = screen.getByLabelText('Ask or paste news')
    expect(input).toBeEnabled()
    fireEvent.change(input, { target: { value: 'zebra quartz?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/I don’t have an answer for that yet/)).toBeInTheDocument()
    expect(calls.some((c) => c.startsWith('POST /api/v2/ai/turn'))).toBe(false)
  })

  it('an AI prompt button sends its fixed question when AI is on', async () => {
    const calls = feedApi({ enabled: true })
    render(<PartnerPanel session="2026-12-23" />)
    const btn = await screen.findByRole('button', { name: 'Review my week' })
    await waitFor(() => expect(btn).toBeEnabled())
    fireEvent.click(btn)
    await waitFor(() => expect(calls.some((c) => c.startsWith('POST /api/v2/ai/turn') && c.includes('"action":"weekly_review"') && c.includes('"days":7'))).toBe(true))
  })
})

describe('Partner AI failure (mocked model, no API call)', () => {
  it('a failed turn shows the server’s plain message and keeps the question box usable', async () => {
    globalThis.fetch = vi.fn(async (input, init = {}) => {
      const url = new URL(String(input), 'http://localhost')
      const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: true, model: 'mock' } })
      if (url.pathname === '/api/v2/feed') return json({ data: { items: [], stances: {}, questions: [] } })
      if (url.pathname === '/api/v2/ai/turn') return json({ error: 'Partner couldn’t answer just now. Try again in a minute.' }, 502)
      return json({ error: 'not found' }, 404)
    })
    render(<PartnerPanel session="2026-12-23" />)
    const box = await screen.findByRole('textbox', { name: 'Ask or paste news' })
    await waitFor(() => expect(box).toHaveAttribute('placeholder', 'Ask or paste news…'))
    fireEvent.change(box, { target: { value: 'Is NVDA extended?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Partner couldn’t answer just now. Try again in a minute.')
    expect(box).toBeEnabled()
    expect(box).toHaveValue('Is NVDA extended?')
  })
})

describe('Partner event cards', () => {
  const GUARD = { type: 'system', id: 'g1', templateKey: 'stop_guard', title: 'NVDA has no stop at your broker', dismissible: true, at: '2026-12-21T15:03:00Z',
    body: 'Your open position of 100 shares of NVDA does not have a stop-loss order at your broker yet. The desk only reads your account, so add the stop at your broker or confirm that you are watching the price yourself.',
    actions: [{ id: 'copy', label: 'Copy stop order', type: 'client', handler: 'copy_stop_order', text: 'SELL 100 NVDA @ $139.90 STOP DAY', primary: true },
      { id: 'ack', label: 'I’m watching it myself', type: 'client', handler: 'acknowledge_mental_stop', positionId: 'bpos_1' }] }
  const LOCK_DONE = { type: 'system', id: 'l1', templateKey: 'loss_lock', resolved: true, resolvedText: 'Trading is no longer locked for this day, because your recorded trades changed.', dismissible: true, at: '2026-12-21T16:10:00Z', actions: [] }

  function api(items) {
    const calls = []
    let feed = items
    globalThis.fetch = vi.fn(async (input, init = {}) => {
      const url = new URL(String(input), 'http://localhost')
      calls.push(`${init.method ?? 'GET'} ${url.pathname}`)
      const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false } })
      if (url.pathname === '/api/v2/feed') return json({ data: { items: feed, stances: {}, questions: [] } })
      return json({ error: 'not found' }, 404)
    })
    return { calls, set: (next) => { feed = next } }
  }

  it('copies the stop ticket to the clipboard without calling the desk; acknowledging records it and reloads into one line', async () => {
    const { calls, set } = api([GUARD])
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const onAction = vi.fn(async () => { set([{ ...GUARD, resolved: true, resolvedText: 'You confirmed that you are watching the NVDA stop yourself.', resolvedAt: '2026-12-21T15:10:00Z', title: null, body: null, actions: [] }]) })
    render(<PartnerPanel session="2026-12-21" onAction={onAction} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Copy stop order' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('SELL 100 NVDA @ $139.90 STOP DAY'))
    expect(onAction).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'I’m watching it myself' }))
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ handler: 'acknowledge_mental_stop', positionId: 'bpos_1' }))
    expect(await screen.findByText(/You confirmed that you are watching the NVDA stop yourself\./)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Copy stop order' })).toBeNull()
    expect(calls.filter((c) => c === 'GET /api/v2/feed').length).toBeGreaterThan(1)
  })

  it('a resolved issue is one quiet line with no buttons', async () => {
    api([LOCK_DONE])
    render(<PartnerPanel session="2026-12-21" />)
    const line = (await screen.findByText(/Trading is no longer locked/)).closest('li')
    expect(line).toHaveClass('desk-resolved')
    expect(within(line).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Dismiss message'])
  })
})

describe('no budget card', () => {
  it('Partner never shows daily limits or trades left', async () => {
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      const json = (body) => ({ ok: true, status: 200, statusText: '', json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false } })
      if (url.pathname === '/api/v2/feed') return json({ data: { items: [], stances: {}, questions: [] } })
      return json({ data: {} })
    })
    const day = { session: '2026-12-21', today: '2026-12-21', now: '2026-12-21T15:00:00.000Z', calendar: { openAt: '2026-12-21T14:30:00.000Z', closeAt: '2026-12-21T21:00:00.000Z' },
      risk: { lossBudgetLeftCents: 25000, riskPerTradeCents: 10000, tradesTaken: 2, maxTradesPerDay: 3, tradesLeft: 1, locked: false }, events: [], broker: { positions: [] } }
    render(<PartnerPanel session="2026-12-21" day={day} />)
    const panel = await screen.findByRole('region', { name: 'Partner' })
    expect(screen.queryByRole('region', { name: 'Today’s limits' })).toBeNull()
    expect(panel).not.toHaveTextContent(/lose up to|trades today|locks trading/)
  })
})

describe('AI off: typed questions', () => {
  it('answers from the closest written question instead of a dead end', async () => {
    const calls = []
    globalThis.fetch = vi.fn(async (input, init = {}) => {
      const url = new URL(String(input), 'http://localhost')
      calls.push(`${init.method ?? 'GET'} ${url.pathname}${init.body ? ` ${init.body}` : ''}`)
      const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false } })
      if (url.pathname === '/api/v2/feed') return json({ data: { items: [], stances: {}, questions: [] } })
      return json({ data: {} })
    })
    render(<PartnerPanel session="2026-12-23" />)
    const input = await screen.findByLabelText('Ask or paste news')
    fireEvent.change(input, { target: { value: 'my schwab keeps disconnecting' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await screen.findByText(/Schwab ends the desk’s sign-in 7 days after you connect/) // shown at once, then kept by the server
    await waitFor(() => expect(calls).toContain('POST /api/v2/feed/qa {"session":"2026-12-23","key":"schwab"}'))
    expect(calls.some((c) => c.startsWith('POST /api/v2/ai/turn'))).toBe(false)
  })

  it('a question handed over by the command palette is answered with AI off', async () => {
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      const json = (body) => ({ ok: true, status: 200, statusText: '', json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false } })
      if (url.pathname === '/api/v2/feed') return json({ data: { items: [], stances: {}, questions: [] } })
      return json({ data: {} })
    })
    render(<PartnerPanel session="2026-12-23" request={{ id: 1, qaKey: 'orders' }} />)
    await screen.findByText(/Copy order gives you a ready-made order/)
  })
})

describe('Partner output: urgency grouping and structured rows', () => {
  const WELCOME = { type: 'system', id: 'w1', templateKey: 'welcome', title: 'Welcome to the desk', body: 'Hello.', actions: [], dismissible: true, at: '2026-12-21T13:00:00Z' }
  const STOP = { type: 'system', id: 's1', templateKey: 'stop_guard', open: true, title: 'NVDA has no stop at your broker', at: '2026-12-21T15:03:00Z', dismissible: true,
    body: 'Your open position of 100 shares of NVDA does not have a stop-loss order at your broker yet.', preview: 'SELL 100 NVDA @ $139.90 STOP DAY', previewLabel: 'Stop order to place at your broker',
    actions: [{ id: 'copy', label: 'Copy stop order', type: 'client', handler: 'copy_stop_order', text: 'SELL 100 NVDA @ $139.90 STOP DAY' }], rows: [] }
  const EOD = { type: 'system', id: 'e1', templateKey: 'eod_summary', open: false, title: 'Today’s summary', body: 'The market is closed. Here is how today went.', at: '2026-12-21T21:00:00Z', dismissible: true,
    rows: [{ label: 'Closed trades', value: 'Made $45.20' }, { label: 'Trades taken', value: '2 of 3' }, { label: 'Daily limit', value: 'Not reached' }], actions: [] }
  const DONE = { type: 'system', id: 'r1', templateKey: 'loss_lock', open: false, resolved: true, resolvedText: 'Trading is no longer locked for this day, because your recorded trades changed.', at: '2026-12-21T16:00:00Z', dismissible: true, actions: [] }

  function api(items) {
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      const json = (body) => ({ ok: true, status: 200, statusText: '', json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false } })
      if (url.pathname === '/api/v2/feed') return json({ data: { items, stances: {}, questions: [] } })
      return json({ data: {} })
    })
  }

  it('puts open action items first, then a quiet divider, then the log in time order; reports the count', async () => {
    api([WELCOME, STOP, DONE, EOD])
    const onAttention = vi.fn()
    render(<PartnerPanel session="2026-12-21" onAttention={onAttention} />)
    const open = await screen.findByRole('list', { name: 'Needs your attention' })
    expect(within(open).getAllByRole('listitem')).toHaveLength(1)
    expect(open).toHaveTextContent('NVDA has no stop at your broker')
    expect(screen.getByRole('separator')).toHaveTextContent('Earlier messages')
    const log = screen.getByRole('list', { name: 'Messages' })
    expect(within(log).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Welcome to the desk'), expect.stringContaining('Trading is no longer'), expect.stringContaining('Today’s summary'),
    ])
    expect(open.compareDocumentPosition(log) & window.Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(onAttention).toHaveBeenLastCalledWith(1))
  })

  it('shows the stop order as a monospace preview and the day summary as key/value rows', async () => {
    api([STOP, EOD])
    render(<PartnerPanel session="2026-12-21" />)
    const ticket = await screen.findByText('SELL 100 NVDA @ $139.90 STOP DAY', { selector: 'code' })
    expect(ticket).toHaveClass('desk-ticket')
    expect(screen.getByText('Stop order to place at your broker')).toBeInTheDocument()
    const rows = screen.getByText('Closed trades').closest('dl')
    expect(within(rows).getAllByRole('term').map((t) => t.textContent)).toEqual(['Closed trades', 'Trades taken', 'Daily limit'])
    expect(within(rows).getAllByRole('definition').map((t) => t.textContent)).toEqual(['Made $45.20', '2 of 3', 'Not reached'])
  })

  it('no divider when nothing is open; the count goes back to zero', async () => {
    api([WELCOME, EOD])
    const onAttention = vi.fn()
    render(<PartnerPanel session="2026-12-21" onAttention={onAttention} />)
    await screen.findByText('Today’s summary')
    expect(screen.queryByRole('separator')).toBeNull()
    expect(screen.queryByRole('list', { name: 'Needs your attention' })).toBeNull()
    await waitFor(() => expect(onAttention).toHaveBeenLastCalledWith(0))
  })
})

describe('Partner review fixes', () => {
  const STOP = { type: 'system', id: 's1', templateKey: 'stop_guard', open: true, title: 'NVDA has no stop at your broker', at: '2026-12-21T15:03:00Z', dismissible: true,
    body: 'Your open position of 100 shares of NVDA does not have a stop-loss order at your broker yet.', preview: 'SELL 100 NVDA STOP DAY', previewLabel: 'Stop order to place at your broker',
    previewNote: 'Add your stop price to this order before you send it.', actions: [], rows: [] }
  const SCHWAB = { type: 'system', id: 'k1', templateKey: 'schwab_reconnect', open: true, title: 'Schwab needs you to sign in again', at: '2026-12-21T15:04:00Z', dismissible: true, body: 'x.', actions: [], rows: [] }
  const EOD = { type: 'system', id: 'e1', templateKey: 'eod_summary', title: 'Today’s summary', body: 'The market is closed.', at: '2026-12-21T21:00:00Z', dismissible: true, rows: [],
    actions: [{ id: 'review', label: 'Open the day’s review', type: 'client', handler: 'open_evening_review' }, { id: 'week', label: 'Review my week', type: 'prompt', prompt: 'review_week' }] }

  function api(items, { enabled = false } = {}) {
    const feedCalls = { n: 0 }
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      const json = (body) => ({ ok: true, status: 200, statusText: '', json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled, used: 0, limit: 20 } })
      if (url.pathname === '/api/v2/feed') { feedCalls.n += 1; return json({ data: { items, stances: {}, questions: [] } }) }
      return json({ data: {} })
    })
    return feedCalls
  }

  it('reads the feed again as soon as the day data shows a new issue, not at the next minute', async () => {
    const calls = api([])
    const { rerender } = render(<PartnerPanel session="2026-12-21" signal="stops:|lock:0|schwab:0" />)
    await waitFor(() => expect(calls.n).toBe(1))
    rerender(<PartnerPanel session="2026-12-21" signal="stops:|lock:0|schwab:0" />)
    expect(calls.n).toBe(1)
    rerender(<PartnerPanel session="2026-12-21" signal="stops:pos_1|lock:0|schwab:0" />)
    await waitFor(() => expect(calls.n).toBe(2))
  })

  it('clicking the attention count makes a small Partner larger; once large it only scrolls', async () => {
    api([STOP, SCHWAB])
    const onToggleExpand = vi.fn()
    const { rerender } = render(<PartnerPanel session="2026-12-21" onToggleExpand={onToggleExpand} />)
    fireEvent.click(await screen.findByRole('button', { name: '2 items need your attention' }))
    expect(onToggleExpand).toHaveBeenCalledTimes(1)
    rerender(<PartnerPanel session="2026-12-21" onToggleExpand={onToggleExpand} expanded />)
    fireEvent.click(await screen.findByRole('button', { name: '2 items need your attention' }))
    expect(onToggleExpand).toHaveBeenCalledTimes(1)
  })

  it('shows how many items need attention in its own header, and the note for a stop order with no price', async () => {
    api([STOP, SCHWAB])
    render(<PartnerPanel session="2026-12-21" />)
    expect(await screen.findByRole('button', { name: '2 items need your attention' })).toBeInTheDocument()
    expect(screen.getByText('Add your stop price to this order before you send it.')).toBeInTheDocument()
  })

  it('leaves AI buttons out while AI is off and shows them while it is on', async () => {
    api([EOD])
    const { unmount } = render(<PartnerPanel session="2026-12-21" />)
    await screen.findByRole('button', { name: 'Open the day’s review' })
    expect(screen.queryByRole('button', { name: /Review my week/ })).toBeNull()
    unmount()
    api([EOD], { enabled: true })
    render(<PartnerPanel session="2026-12-21" />)
    expect(await screen.findByRole('button', { name: 'Review my week' })).toBeEnabled()
  })

  it('the expanded context line names the AI model only while AI is on', async () => {
    const usage = (enabled) => { globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      const json = (body) => ({ ok: true, status: 200, statusText: '', json: async () => body })
      if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled, model: 'gpt-5.4-mini', used: 0, limit: 20 } })
      if (url.pathname === '/api/v2/feed') return json({ data: { items: [], stances: {}, questions: [] } })
      return json({ data: {} })
    }) }
    usage(false)
    const { unmount } = render(<PartnerPanel session="2026-12-21" expanded />)
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled())
    expect(screen.queryByText('gpt-5.4-mini')).toBeNull()
    expect(screen.queryByText(/AI is off/)).toBeNull()
    unmount()
    usage(true)
    render(<PartnerPanel session="2026-12-21" expanded />)
    expect(await screen.findByText('gpt-5.4-mini')).toBeInTheDocument()
  })

  it('the input placeholder invites typing while AI is off', async () => {
    api([])
    render(<PartnerPanel session="2026-12-21" />)
    expect(await screen.findByPlaceholderText('Type a question, or pick one above.')).toBeInTheDocument()
  })
})
