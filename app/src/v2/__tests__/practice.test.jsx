// Practice (MP2) in the cockpit: simulated activity is always labelled, never shown as a real holding or result,
// and offered only where the simulator can run it.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { TradeScreen } from '../TradeScreen.jsx'
import { practiceStatus, practiceSentence } from '../practiceCopy.js'
import { buildBlocks } from '../blocks.js'

const day = { practiceEnabled: true, session: '2026-12-21', today: '2026-12-21', now: '2026-12-21T15:00:00Z', risk: {}, plan: { predictions: [
  { id: 'p1', symbol: 'SPY', setupId: 'pd_reclaim', rules: { entry: 681.9 } },
  { id: 'p2', symbol: 'SPY', setupId: 'vwap_reclaim', rules: {} },
] } }
const future = '2099-01-01T21:00:00Z'
const trade = (over = {}) => ({ id: 'e1', kind: 'trade', symbol: 'SPY', state: 'planned', predictionId: 'p1', fills: [],
  current: { version: 1, mode: 'watching', entryPrice: '681.90', stopPrice: '681.69', goalPrice: '682.30', sizedQty: 47,
    windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: future }, ...over })

describe('practice copy', () => {
  it('names every simulator state plainly, and a real plan gets none', () => {
    expect(practiceStatus(trade())).toBeNull()
    const armed = trade({ current: { ...trade().current, mode: 'practice' } })
    expect(practiceStatus(armed, 'Above $681.90')).toMatchObject({ badge: 'Practicing', text: 'Practicing · Above $681.90' })
    expect(practiceStatus({ ...armed, practice: { status: 'open', qty: 47, entryPrice: 681.96 } }).text).toBe('Practicing · holding 47 from $681.96')
    expect(practiceStatus({ ...armed, practice: { status: 'closed', pnlCents: 1551, exitReason: 'goal' } })).toMatchObject({ badge: 'Practice done', text: 'Practice · +$15.51 at target', tone: 'up' })
    expect(practiceStatus({ ...armed, practice: { status: 'expired', exitReason: 'window_closed' } }).text).toBe('Practice · condition never met')
    expect(practiceSentence({ practice: { status: 'closed', qty: 47, entryPrice: 681.96, exitPrice: null, exitReason: 'sell_by' } })).toMatch(/no result/)
  })
})

describe('practice on the Trade screen', () => {
  it('a scheduled plan offers Practice this; pressing it asks the API to practice', async () => {
    const actions = { practice: vi.fn(async () => {}), setState: vi.fn(), fill: vi.fn() }
    render(<TradeScreen item={{ kind: 'event', event: trade() }} day={day} actions={actions} />)
    fireEvent.click(screen.getByRole('button', { name: 'Practice this' }))
    await waitFor(() => expect(actions.practice).toHaveBeenCalledWith('e1', true))
  })

  it('not offered for a moving price, after the window, or once a real buy exists', () => {
    const actions = { practice: vi.fn() }
    const { rerender } = render(<TradeScreen item={{ kind: 'event', event: trade({ predictionId: 'p2', current: { ...trade().current, entryPrice: null } }) }} day={day} actions={actions} />)
    expect(screen.queryByRole('button', { name: 'Practice this' })).toBeNull()
    rerender(<TradeScreen item={{ kind: 'event', event: trade({ current: { ...trade().current, windowEndAt: '2020-01-01T00:00:00Z' } }) }} day={day} actions={actions} />)
    expect(screen.queryByRole('button', { name: 'Practice this' })).toBeNull()
  })

  it('a practice plan is labelled Simulated, never offers I bought, and can be stopped until it buys', async () => {
    const actions = { practice: vi.fn(async () => {}), fill: vi.fn() }
    const armed = trade({ state: 'watching', current: { ...trade().current, mode: 'practice' } })
    const { rerender } = render(<TradeScreen item={{ kind: 'event', event: armed }} day={day} actions={actions} />)
    expect(screen.getByText('Simulated')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'I bought' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Stop practicing' }))
    await waitFor(() => expect(actions.practice).toHaveBeenCalledWith('e1', false))

    rerender(<TradeScreen item={{ kind: 'event', event: { ...armed, state: 'done', practice: { status: 'closed', qty: 47, entryPrice: 681.96, exitPrice: 682.29, exitReason: 'goal', pnlCents: 1551, assumptions: { frictionPerShare: 0.02 } } } }} day={day} actions={actions} />)
    expect(screen.getByText(/Simulated result: \+\$15\.51/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Stop practicing' })).toBeNull()
    expect(screen.queryByText(/Did you follow the plan/)).toBeNull() // check-in is for real trades
  })
})

describe('practice on the grid', () => {
  it('a practice card is marked Simulated and never wears a real result stamp', () => {
    const e = trade({ state: 'done', current: { ...trade().current, mode: 'practice' }, practice: { status: 'closed', qty: 47, entryPrice: 681.96, exitPrice: 682.29, exitReason: 'goal', pnlCents: 1551 } })
    const b = buildBlocks({ ...day, events: [e], calendar: null }).blocks.find((x) => x.id === 'event:e1')
    expect(b).toMatchObject({ practice: true, badge: 'Practice done', stamp: null })
    expect(b.title).toBe('SPY · +$15.51 at target')
  })
})

describe('practice in the day summary', async () => {
  const { dayStatus } = await import('../dayPlan.js')
  it('a practice plan counts as practicing, never as watching or holding', () => {
    const p = trade({ state: 'watching', current: { ...trade().current, mode: 'practice' } })
    const real = trade({ id: 'e2', state: 'watching' })
    expect(dayStatus({ ...day, events: [p, real] }).counts).toMatchObject({ watching: 1, practicing: 1, holding: 0 })
  })
})

describe('practice straight from a suggestion', () => {
  it('Suggested offers Practice this next to Add to schedule, except for a moving price', async () => {
    const onAdded = vi.fn(async () => {})
    const suggestion = { id: 'p1', symbol: 'SPY', setupId: 'pd_reclaim', rules: { entry: 681.9, stop: 681.69, goal: 682.3 },
      windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T20:55:00Z' }
    const { rerender } = render(<TradeScreen item={{ kind: 'suggestion', prediction: suggestion }} day={day} actions={{}} onAdded={onAdded} />)
    fireEvent.click(screen.getByRole('button', { name: 'Practice this' }))
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(suggestion, expect.objectContaining({ practice: true })))
    rerender(<TradeScreen item={{ kind: 'suggestion', prediction: { ...suggestion, id: 'p2', setupId: 'vwap_reclaim', rules: {} } }} day={day} actions={{}} onAdded={onAdded} />)
    expect(screen.queryByRole('button', { name: 'Practice this' })).toBeNull()
  })
})

describe('simulator switched off (production until the live-session check)', () => {
  it('no Practice this button anywhere while the day says practice is off', () => {
    const off = { ...day, practiceEnabled: false }
    const p = { id: 'p1', symbol: 'SPY', setupId: 'pd_reclaim', rules: { entry: 681.9, stop: 681.69, goal: 682.3 }, windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T20:55:00Z' }
    render(<TradeScreen item={{ kind: 'suggestion', prediction: p }} day={off} actions={{}} onAdded={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Practice this' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Add to schedule' })).toBeInTheDocument()
  })
})
