import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const api = vi.hoisted(() => ({ data: null, posts: [] }))
vi.mock('../api.js', () => ({
  usePolling: () => ({ data: api.data, error: null }),
  postV2: vi.fn(async (path, body) => { api.posts.push([path, body]); return {} }),
}))

const { CloseOutRitual, BudgetBar } = await import('../Rituals.jsx')

const TRADE = {
  id: 'e1', symbol: 'NVDA', qty: 10, buy: 100.03, sell: 100.8, closed: true, pnlCents: 770,
  planned: { entry: 100 }, slippage: { entry: { cents: 30 }, exit: null, exitKind: 'manual' },
  excursions: { best: 100.9, worst: 99.9, mfe: { cents: 870 }, mae: { cents: 130 } },
  afterExit: { minutes: 30, high: { price: 101.6, perShare: 0.8, cents: 800 }, close: { price: 100.5 } },
  checkIn: 'followed', note: 'Took the goal early',
}
const EVENING = { session: '2026-12-22', openTrades: [], missingCheckIns: [], process: null, realizedPnlCents: 770, tradesTaken: 1, drafts: [], trades: [TRADE], reconciliation: { connected: false, report: null } }
const day = { session: '2026-12-22' }

beforeEach(() => { api.data = EVENING; api.posts.length = 0 })

describe('wrap-up review', () => {
  it('shows each trade’s facts: slippage, best / worst, after-exit move, check-in and note', () => {
    render(<CloseOutRitual day={day} onClose={() => {}} onChanged={async () => {}} onSelect={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    const list = screen.getByRole('list', { name: 'Today’s trades' })
    expect(list.textContent).toContain('NVDA · 10 shares · bought $100.03 (planned $100.00) · sold $100.80 by hand · +$7.70')
    expect(list.textContent).toContain('Entry slippage cost $0.30')
    expect(list.textContent).toContain('While you held: best $100.90 (+$8.70), worst $99.90 (−$1.30)')
    expect(list.textContent).toContain('After you sold: up to $101.60 within 30 min (+$8 on your shares), closed at $100.50')
    expect(list.textContent).toContain('Check-in: Followed the plan · “Took the goal early”')
    expect(list.textContent).not.toMatch(/score/i)
  })

  it('"Skip for today" saves the dismissal and closes the panel', async () => {
    const onClose = vi.fn()
    render(<CloseOutRitual day={day} onClose={onClose} onChanged={async () => {}} onSelect={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Skip for today' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(api.posts).toEqual([['/v2/rituals/2026-12-22/evening', { skip: true }]])
  })

  it('shows No broker connected on the review step when sync is inactive', () => {
    render(<CloseOutRitual day={day} onClose={() => {}} onChanged={async () => {}} onSelect={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('No broker connected')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Broker reconciliation' })).toBeNull()
  })

  it('mounts the reconciliation card from the evening report when a broker is connected', () => {
    api.data = {
      ...EVENING,
      reconciliation: {
        connected: true,
        report: {
          deskRealizedPnlCents: 770, pnlDriftCents: 0, isExactMatch: true,
          unplannedCount: 0, unplannedSymbols: [], entrySlippageByEvent: {},
          untrackedBrokerPositions: [], shortNotTrackedCount: 0,
        },
      },
    }
    render(<CloseOutRitual day={day} onClose={() => {}} onChanged={async () => {}} onSelect={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('region', { name: 'Broker reconciliation' })).toBeTruthy()
    expect(screen.getByRole('status')).toHaveTextContent('Exact match')
    expect(screen.queryByText('No broker connected')).toBeNull()
    expect(screen.getByRole('region', { name: 'Lock and risk events today' })).toHaveTextContent('No lock or risk events today.')
  })

  it('renders today lock-change events next to the close-out review', () => {
    api.data = {
      ...EVENING,
      lockEvents: [
        { kind: 'lock', at: '2026-12-22T20:50:00.000Z', locked: true, lockReason: 'consecutive_losses' },
        { kind: 'mental_stop', at: '2026-12-22T21:10:00.000Z', symbol: 'NVDA' },
      ],
    }
    render(<CloseOutRitual day={day} onClose={() => {}} onChanged={async () => {}} onSelect={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    const feed = screen.getByRole('region', { name: 'Lock and risk events today' })
    expect(feed).toHaveTextContent('Desk locked · losses in a row')
    expect(feed).toHaveTextContent('Mental stop noted · NVDA')
  })

  it('the budget bar stops offering "Close Out" once it was skipped and hides when empty', () => {
    const empty = { session: '2026-12-22', today: '2026-12-22', calendar: {}, riskBudget: { dailyLossLimitCents: 25_000, realizedLossCents: 0, openTradeRiskCents: 0, watchingRiskCents: 0, plannedRiskCents: 0 }, closeOutTimer: { wrapUp: false }, risk: {} }
    const { container, rerender } = render(<BudgetBar day={{ ...empty, ritual: {} }} onWrapUp={() => {}} />)
    expect(container.firstChild).toBeNull()
    const base = { ...empty, closeOutTimer: { wrapUp: true } }
    rerender(<BudgetBar day={{ ...base, ritual: {} }} onWrapUp={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Close Out' })).toBeTruthy()
    rerender(<BudgetBar day={{ ...base, ritual: { eveningSkippedAt: '2026-12-22T21:05:00Z' } }} onWrapUp={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Close Out' })).toBeNull()
  })

  it('renders the canonical AE regime tag and out-of-universe Not checked fallback on Step 2', () => {
    api.data = {
      ...EVENING,
      regimeBackdrop: {
        symbol: 'NVDA',
        status: 'available',
        label: 'Uptrend · Calm VIX',
        detail: 'AE daily · 5d episodes n=84 · descriptive, not a forecast',
        tone: 'up',
        asOfSession: '2026-12-22',
      },
    }
    const { rerender } = render(<CloseOutRitual day={day} onClose={() => {}} onChanged={async () => {}} onSelect={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByTestId('evening-regime-backdrop')).toHaveTextContent('AE multi-session backdrop (NVDA)')
    expect(screen.getByTestId('regime-backdrop-tag')).toHaveTextContent('Uptrend · Calm VIX')

    api.data = {
      ...EVENING,
      regimeBackdrop: {
        symbol: 'COIN',
        status: 'not_checked',
        label: 'Not checked',
        detail: 'Core 10 only · AE daily bars',
        tone: 'neutral',
      },
    }
    rerender(<CloseOutRitual day={day} onClose={() => {}} onChanged={async () => {}} onSelect={() => {}} />)
    expect(screen.getByTestId('evening-regime-backdrop')).toHaveTextContent('AE multi-session backdrop (COIN)')
    expect(screen.getByTestId('regime-backdrop-tag')).toHaveTextContent('Not checked · Core 10 only')
    expect(screen.getByTestId('regime-backdrop-tag')).toHaveAttribute('data-status', 'not_checked')
  })
})
