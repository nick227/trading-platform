import { describe, it, expect, vi } from 'vitest'
import { summarizeWeeklyReview } from '../../src/v2/weeklyReview.js'
import { chooseReads, deskTurn } from '../../src/v2/ai/desk.js'

const NOW = new Date('2026-12-22T22:00:00.000Z')

const makeTrade = (id, symbol, { session = '2026-12-22', entry = 100, stop = 98, buy = 100, sell = 104, qty = 50, checkIn = 'followed', origin = null, boughtAt = '2026-12-22T15:00:00Z', soldAt = '2026-12-22T15:30:00Z' } = {}) => ({
  id,
  symbol,
  kind: 'trade',
  session,
  checkIn,
  origin,
  current: { entryPrice: entry, stopPrice: stop, sizingInputs: { riskStop: stop }, windowStartAt: boughtAt },
  fills: [
    { side: 'buy', price: buy, qty, filledAt: boughtAt },
    { side: 'sell', price: sell, qty, filledAt: soldAt },
  ],
})

describe('Weekly Review Discipline vs. Outcome Scorecard', () => {
  it('computes disciplineScorecard, winRatePct, avgR, avgHoldMinutes, and checkInBreakdown', () => {
    const events = [
      // Followed win: +$200 (+2R), 30m hold
      makeTrade('e1', 'NVDA', { entry: 100, stop: 98, buy: 100, sell: 104, qty: 50, checkIn: 'followed', boughtAt: '2026-12-22T15:00:00Z', soldAt: '2026-12-22T15:30:00Z' }),
      // Followed win: +$100 (+1R), 20m hold
      makeTrade('e2', 'SPY', { entry: 200, stop: 198, buy: 200, sell: 202, qty: 50, checkIn: 'followed', boughtAt: '2026-12-21T15:00:00Z', soldAt: '2026-12-21T15:20:00Z' }),
      // Broke loss (moved_stop): -$150 (-1.5R), 40m hold
      makeTrade('e3', 'AAPL', { entry: 150, stop: 148, buy: 150, sell: 147, qty: 50, checkIn: 'moved_stop', boughtAt: '2026-12-20T15:00:00Z', soldAt: '2026-12-20T15:40:00Z' }),
      // Unplanned broker loss: -$50, 10m hold
      makeTrade('e4', 'TSLA', { entry: 300, stop: 298, buy: 300, sell: 299, qty: 50, checkIn: null, origin: 'unplanned_broker', boughtAt: '2026-12-19T15:00:00Z', soldAt: '2026-12-19T15:10:00Z' }),
    ]

    const res = summarizeWeeklyReview(events, { days: 7, now: NOW })
    expect(res.totalTrades).toBe(4)
    expect(res.closedTrades).toBe(4)
    expect(res.wins).toBe(2)
    expect(res.losses).toBe(2)
    expect(res.winRatePct).toBe(50)
    expect(res.realizedPnlCents).toBe(10_000)
    expect(res.avgHoldMinutes).toBe(25)
    expect(res.checkInBreakdown).toEqual({
      followed: 2,
      late: 0,
      moved_stop: 1,
      other: 0,
      unplanned: 1,
      unrated: 0,
    })
    expect(res.disciplineScorecard.followed).toEqual({
      trades: 2,
      closed: 2,
      wins: 2,
      losses: 0,
      scratches: 0,
      winRatePct: 100,
      pnlCents: 30_000,
      avgR: 1.5,
      expectancyCents: 15_000,
    })
    expect(res.disciplineScorecard.broke).toEqual({
      trades: 1,
      closed: 1,
      wins: 0,
      losses: 1,
      scratches: 0,
      winRatePct: 0,
      pnlCents: -15_000,
      avgR: -1.5,
      expectancyCents: -15_000,
    })
    expect(res.disciplineScorecard.unplanned).toMatchObject({
      trades: 1,
      closed: 1,
      pnlCents: -5_000,
    })
  })
})

describe('Ask AI weekly_review grounding', () => {
  const day = {
    session: '2026-12-22',
    previousSession: '2026-12-21',
    risk: { riskPerTradeCents: 10_000, dailyLossLimitCents: 25_000, maxTradesPerDay: 3, tradesLeft: 2 },
    events: [],
    plan: { predictions: [] },
    feed: { symbols: [] },
    macro: { items: [] },
    earnings: { items: [] },
    journal: [],
  }

  it('attaches weekly_review read for action=weekly_review and coaching keywords, grounding cited numbers', async () => {
    const fakeReview = {
      windowDays: 30,
      totalTrades: 4,
      closedTrades: 4,
      realizedPnlCents: 10_000,
      adherence: { followed: 2, broke: 1, unrated: 0, unplanned: 1, pct: 67 },
      disciplineScorecard: {
        followed: { trades: 2, closed: 2, winRatePct: 100, pnlCents: 30_000, avgR: 1.5 },
        broke: { trades: 1, closed: 1, winRatePct: 0, pnlCents: -15_000, avgR: -1.5 },
      },
    }
    const fetchWeeklyReview = vi.fn(async () => fakeReview)

    const readsByAction = await chooseReads(day, { action: 'weekly_review', message: '', days: 30, deps: { fetchWeeklyReview } })
    expect(fetchWeeklyReview).toHaveBeenCalledWith(30)
    expect(readsByAction.find((r) => r.tool === 'weekly_review')?.result).toEqual(fakeReview)

    fetchWeeklyReview.mockClear()
    const readsByText = await chooseReads(day, { action: 'chat', message: 'How is my discipline and slippage this week?', deps: { fetchWeeklyReview } })
    expect(fetchWeeklyReview).toHaveBeenCalledTimes(1)
    expect(readsByText.some((r) => r.tool === 'weekly_review')).toBe(true)

    const turn = await deskTurn({
      day,
      action: 'weekly_review',
      days: 30,
      message: 'Review my past 30 days.',
      deps: {
        fetchWeeklyReview,
        llm: async () => ({
          model: 'test-model',
          usage: { prompt_tokens: 10, completion_tokens: 10 },
          json: {
            input_kind: 'question',
            claims: [
              { text: 'Over 30 days you logged 4 trades with 67% adherence.', source: 'measured' },
              { text: 'Focus on cutting rule breaks before adding size.', source: 'opinion' },
            ],
            stance_updates: [],
            proposal: null,
            impact: null,
            request_reads: [],
          },
        }),
      },
    })
    expect(turn.reply.removed).toEqual([])
    expect(turn.reply.claims).toHaveLength(2)
  })
})
