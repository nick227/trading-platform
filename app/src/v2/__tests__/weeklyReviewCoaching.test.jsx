import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DetailsPanel } from '../DetailsPanel.jsx'
import { PartnerPanel } from '../PartnerPanel.jsx'

const DAY = {
  session: '2026-12-22',
  today: '2026-12-22',
  now: '2026-12-22T22:00:00.000Z',
  calendar: { openAt: '2026-12-22T14:30:00.000Z', closeAt: '2026-12-22T21:00:00.000Z' },
  events: [],
  plan: { predictions: [] },
  unscheduled: [],
  watchlist: ['NVDA'],
  loggedTrades: 4,
  risk: { lossBudgetLeftCents: 25000, riskPerTradeCents: 10000, tradesLeft: 3, locked: false },
}

const weeklyPayload = (days = 7) => ({
  data: {
    windowDays: days,
    totalTrades: days === 30 ? 12 : 4,
    closedTrades: days === 30 ? 12 : 4,
    realizedPnlCents: days === 30 ? 45000 : 10000,
    avgHoldMinutes: 25,
    adherence: { followed: 2, broke: 1, unrated: 0, unplanned: 1, pct: 67 },
    avgEntrySlippageCents: 0,
    disciplineScorecard: {
      followed: { trades: 2, closed: 2, winRatePct: 100, pnlCents: 30000, avgR: 1.5 },
      broke: { trades: 1, closed: 1, winRatePct: 0, pnlCents: -15000, avgR: -1.5 },
      unplanned: { trades: 1, closed: 1, winRatePct: 0, pnlCents: -5000, avgR: null },
      unrated: { trades: 0, closed: 0, winRatePct: null, pnlCents: 0, avgR: null },
    },
    byWindow: [{ id: 'mid_morning', label: 'Mid-morning (9:30–11:30)', trades: 4, pnlCents: 10000 }],
  },
})

describe('Post-Trade Review & Coaching Loop UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('DetailsPanel Past tab shows Discipline vs Outcome scorecard, 7d/30d toggle, and Review my week button', async () => {
    const requestedDays = []
    globalThis.fetch = vi.fn(async (input) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/v2/events/agenda') {
        return { ok: true, status: 200, json: async () => ({ data: { upcoming: [], past: [] } }) }
      }
      if (url.pathname === '/api/v2/review/weekly') {
        const d = Number(url.searchParams.get('days') || 7)
        requestedDays.push(d)
        return { ok: true, status: 200, json: async () => weeklyPayload(d) }
      }
      return { ok: true, status: 200, json: async () => ({ data: {} }) }
    })

    const onReviewWeek = vi.fn()
    render(
      <MemoryRouter>
        <DetailsPanel
          selected={null}
          day={DAY}
          today={DAY}
          railTab="schedule"
          onRailTab={() => {}}
          onClose={() => {}}
          onSelect={() => {}}
          actions={{}}
          onReviewWeek={onReviewWeek}
        />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('tab', { name: 'Past' }))
    const card = await screen.findByRole('region', { name: 'Weekly review' })
    expect(card).toHaveTextContent('7-day review')
    expect(card).toHaveTextContent('Avg. hold 25 min')
    expect(card).toHaveTextContent('Followed plan')
    expect(card).toHaveTextContent('100% win')
    expect(card).toHaveTextContent('+1.5R')
    expect(card).toHaveTextContent('Rule breaks')
    expect(card).toHaveTextContent('1 unplanned')

    fireEvent.click(within(card).getByRole('button', { name: 'Review my week' }))
    expect(onReviewWeek).toHaveBeenCalledWith(7)

    fireEvent.click(within(card).getByRole('button', { name: '30d' }))
    await waitFor(() => expect(requestedDays).toContain(30))
    expect(await screen.findByText('30-day review')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Review 30 days' }))
    expect(onReviewWeek).toHaveBeenCalledWith(30)
  })

  it('PartnerPanel shows Review my week chip only when loggedTrades > 0 and sends action=weekly_review', async () => {
    const sent = []
    globalThis.fetch = vi.fn(async (input, init = {}) => {
      const url = new URL(String(input), 'http://localhost')
      if (url.pathname === '/api/v2/ai/usage') {
        return { ok: true, status: 200, json: async () => ({ data: { enabled: true, model: 'test', budgetCents: 2500, spentCents: 0 } }) }
      }
      if (url.pathname === '/api/v2/feed') {
        return { ok: true, status: 200, json: async () => ({ data: { items: [], stances: {} } }) }
      }
      if (url.pathname === '/api/v2/ai/turn') {
        sent.push(JSON.parse(init.body))
        return { ok: true, status: 200, json: async () => ({ data: { turn: { id: 't1' } } }) }
      }
      return { ok: true, status: 200, json: async () => ({ data: {} }) }
    })

    const { rerender } = render(
      <PartnerPanel day={{ ...DAY, loggedTrades: 0 }} session="2026-12-22" />,
    )
    expect(screen.queryByRole('button', { name: 'Review my week' })).toBeNull()

    rerender(<PartnerPanel day={DAY} session="2026-12-22" />)
    const chip = await screen.findByRole('button', { name: 'Review my week' })
    fireEvent.click(chip)
    await waitFor(() => expect(sent[0]).toMatchObject({
      session: '2026-12-22',
      action: 'weekly_review',
      days: 7,
    }))
  })
})
