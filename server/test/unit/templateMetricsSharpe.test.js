import { describe, expect, it, vi, beforeEach } from 'vitest'

const upsert = vi.fn()
vi.mock('../../src/loaders/prisma.js', () => ({
  default: {
    tradeMetricFact: {
      findMany: vi.fn(async () => Array.from({ length: 40 }, (_, i) => ({
        templateId: 't1', userId: `u${i % 4}`, date: new Date(), eventType: 'fill',
        isWin: i % 2 === 0, pnl: i % 2 ? -5 : 10, returnPct: i % 2 ? -0.01 : 0.02
      })))
    },
    templateMetricCurrent: { upsert }
  }
}))

const { default: metricsService } = await import('../../src/services/metricsService.js')

describe('template metrics (P7): no Sharpe from per-trade returns', () => {
  beforeEach(() => upsert.mockReset())

  it('does not write a sharpeRatio computed from trade returns', async () => {
    await metricsService.refreshTemplateCurrent('t1')
    expect(upsert).toHaveBeenCalledTimes(1)
    const { update, create } = upsert.mock.calls[0][0]
    expect(update).not.toHaveProperty('sharpeRatio')
    expect(create).not.toHaveProperty('sharpeRatio')
    expect(update).toMatchObject({ totalTrades: 40, winningTrades: 20 })
  })
})
