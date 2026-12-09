import { describe, expect, it, vi } from 'vitest'
import { readDailyDesk } from '../../src/dashboard/dailyDeskService.js'

describe('dailyDeskService (MR 2)', () => {
  it('assembles a meaningful morning briefing and historical river from persisted records without AI calls', async () => {
    const prismaMock = {
      liveQuote: {
        findMany: vi.fn().mockResolvedValue([
          {
            ticker: 'SPY',
            last: 724.36,
            source: 'alpha-engine',
            feed: 'price_bars',
            priceKind: '1d_close',
            observedAt: new Date('2026-12-08T00:00:00.000Z'),
            ageMs: 0
          }
        ])
      },
      marketRegime: {
        findMany: vi.fn().mockResolvedValue([
          { symbol: 'SPY', asOf: new Date('2026-12-08T00:00:00.000Z'), regime: 'risk_off', priceClose: 724.36, sma20: 731.96, sma200: 732.84 }
        ])
      },
      researchLedgerEntry: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'out1',
            kind: 'outlook',
            status: 'published',
            title: 'Outlook 2026-12-04',
            ownerId: 'victor',
            openedSession: '2026-12-04',
            closedSession: '2026-12-04',
            createdAt: new Date('2026-12-04T17:00:00.000Z'),
            revisions: [
              {
                revision: 1,
                session: '2026-12-04',
                createdAt: new Date('2026-12-04T17:00:00.000Z'),
                body: { stance: 'Cautious while VIX stays above 20.', expectations: [{ statement: 'SPY stays below 735.' }] }
              }
            ]
          },
          {
            id: 'f1',
            kind: 'finding',
            status: 'published',
            title: '10-Year Minus 2-Year Treasury Spread Release',
            ownerId: 'victor',
            openedSession: '2026-12-06',
            createdAt: new Date('2026-12-08T02:30:56.000Z'),
            revisions: [{ revision: 1, session: '2026-12-06', createdAt: new Date('2026-12-08T02:30:56.000Z'), body: { claim: 'Spread stands at 0.22%.' } }]
          }
        ])
      },
      researchLedgerEvidence: {
        groupBy: vi.fn().mockResolvedValue([{ evidenceClass: 'measured', _count: 97 }])
      }
    }

    const engineMock = {
      getSessions: vi.fn().mockResolvedValue({
        sessions: [
          { session: '2026-12-08', status: 'complete', headline: { outcomes_scored: 25 } },
          { session: '2026-12-04', status: 'complete', headline: { outcomes_scored: 4 } }
        ]
      }),
      getMarketResearchContext: vi.fn().mockImplementation(async (_sym, session) => ({
        summary: `SPY closed session ${session}.`,
        regime: { close: session === '2026-12-08' ? 724.36 : 728.08, regime: 'risk_off', sma20: 731.96, sma200: 732.84 },
        analogs: { summary: '30 historical episodes reviewed.' }
      }))
    }

    const desk = await readDailyDesk({
      date: '2026-12-09',
      prismaClient: prismaMock,
      engine: engineMock,
      now: new Date('2026-12-09T14:00:00.000Z')
    })

    expect(desk.date).toBe('2026-12-09')
    expect(desk.market.granularity).toBe('daily_close')
    expect(desk.morning.headline).toContain('Market')
    expect(desk.morning.messages.length).toBeGreaterThan(1)
    expect(desk.morning.whatHappened).toContain('SPY')
    expect(desk.morning.whatWeStudy).toContain('735')
    expect(desk.morning.findings).toHaveLength(1)
    expect(desk.morning.findings[0].href).toBe('/research/f1')
    expect(desk.history).toHaveLength(2)
    expect(desk.history[1].expectations).toHaveLength(1)
    expect(desk.history[1].expectations[0].isProspective).toBe(true)
  })
})
