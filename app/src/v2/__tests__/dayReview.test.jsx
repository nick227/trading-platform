import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ data: null, posts: [] }))
vi.mock('../api.js', () => ({
  usePolling: () => ({ data: api.data, error: null, reload: async () => {} }),
  postV2: vi.fn(async (path, body) => { api.posts.push([path, body]); return {} }),
}))

const { DayReview } = await import('../DayReview.jsx')

const TRADE = {
  id: 'e1', symbol: 'NVDA', qty: 10, buy: 100.03, sell: 100.8, closed: true, pnlCents: 770,
  slippage: { exitKind: 'goal' },
  excursions: { best: 100.9, worst: 99.9 },
  afterExit: { minutes: 30, high: { price: 101.6, perShare: 0.8 } },
  checkIn: 'followed', note: 'Took the goal early',
}
const EVENING = { session: '2026-12-22', ritual: null, openTrades: [], missingCheckIns: [{ id: 'e2', symbol: 'SPY' }], realizedPnlCents: 770, tradesTaken: 1, trades: [TRADE] }
const day = { session: '2026-12-22' }

beforeEach(() => { api.data = EVENING; api.posts.length = 0 })

describe('Day review', () => {
  it('shows the result, what needs you and each trade in plain sentences, with no grades or limits', () => {
    render(<DayReview day={day} onClose={() => {}} onOpenTrade={() => {}} />)
    const region = screen.getByRole('region', { name: 'Day review' })
    expect(region).toHaveTextContent('+$7.70 · 1 trade')
    expect(screen.getByRole('region', { name: 'Needs you' })).toHaveTextContent('SPY: did you follow the plan?')
    const trades = screen.getByRole('list', { name: 'Trades' })
    expect(trades).toHaveTextContent('Bought 10 at $100.03, sold at $100.80 at your target')
    expect(trades).toHaveTextContent('Followed the plan · “Took the goal early”')
    expect(trades).toHaveTextContent('as high as $100.90 and as low as $99.90')
    expect(trades).toHaveTextContent('reached $101.60 within 30 minutes')
    expect(region).not.toHaveTextContent(/Tilt|lock|limit|slippage|regime/i)
  })

  it('Open on a needs-you item opens that trade', () => {
    const onOpenTrade = vi.fn()
    render(<DayReview day={day} onClose={() => {}} onOpenTrade={onOpenTrade} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(onOpenTrade).toHaveBeenCalledWith('e2')
  })

  it('Finish the day saves the note and marks the day finished', async () => {
    render(<DayReview day={day} onClose={() => {}} onOpenTrade={() => {}} />)
    fireEvent.change(screen.getByRole('textbox', { name: 'Note for tomorrow' }), { target: { value: 'Wait for the 5-min close.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Finish the day' }))
    await waitFor(() => expect(api.posts).toEqual([['/v2/rituals/2026-12-22/evening', { note: 'Wait for the 5-min close.', complete: true }]]))
  })
})
