import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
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

describe('Post-Trade Review & Coaching Loop UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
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
