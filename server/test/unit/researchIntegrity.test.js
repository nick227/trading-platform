import { describe, expect, it } from 'vitest'
import {
  classifyPublicationTiming,
  extractExpectationRecord,
  summarizeMarketQuotes
} from '../../src/dashboard/researchIntegrity.js'

describe('researchIntegrity (MR 1)', () => {
  it('marks an entry created on or before its session as prospective', () => {
    const entry = {
      id: 'e1',
      openedSession: '2026-12-04',
      createdAt: new Date('2026-12-04T13:00:00.000Z'),
      revisions: [{ revision: 1, session: '2026-12-04', createdAt: new Date('2026-12-04T13:00:00.000Z'), body: {} }]
    }
    const res = classifyPublicationTiming(entry, '2026-12-04')
    expect(res.isProspective).toBe(true)
    expect(res.timing).toBe('prospective')
  })

  it('never classifies backfilled/retrospective research as a prospective prediction', () => {
    const backfilled = {
      id: 'e2',
      openedSession: '2026-09-30',
      createdAt: new Date('2026-12-08T02:29:16.420Z'),
      revisions: [{ revision: 1, session: '2026-09-30', createdAt: new Date('2026-12-08T02:29:16.420Z'), body: {} }]
    }
    const res = classifyPublicationTiming(backfilled, '2026-09-30')
    expect(res.isProspective).toBe(false)
    expect(res.timing).toBe('retrospective')
  })

  it('preserves immutable revision 1 expectation alongside deterministic outcome assessment', () => {
    const entry = {
      id: 'w1',
      kind: 'watch_item',
      status: 'reviewed',
      title: 'SPY close check',
      symbol: 'SPY',
      ownerId: 'victor',
      openedSession: '2026-12-04',
      closedSession: '2026-12-05',
      dueSession: '2026-12-05',
      createdAt: new Date('2026-12-04T13:00:00.000Z'),
      revisions: [
        {
          revision: 1,
          session: '2026-12-04',
          createdAt: new Date('2026-12-04T13:00:00.000Z'),
          body: { expectation: 'SPY closes above 725' }
        },
        {
          revision: 2,
          session: '2026-12-05',
          createdAt: new Date('2026-12-05T22:00:00.000Z'),
          body: { expectationMet: false, outcome: 'SPY closed at 721.14', grade: { passed: false } }
        }
      ]
    }
    const rec = extractExpectationRecord(entry)
    expect(rec.original.revision).toBe(1)
    expect(rec.original.expectation).toBe('SPY closes above 725')
    expect(rec.assessment.status).toBe('not_supported')
    expect(rec.assessment.outcome).toBe('SPY closed at 721.14')
    expect(rec.assessment.isDeterministic).toBe(true)
  })

  it('reports daily_close granularity honestly for 1d_close LiveQuote rows', () => {
    const summary = summarizeMarketQuotes([
      {
        ticker: 'SPY',
        last: 739.18,
        source: 'alpha-engine',
        feed: 'price_bars',
        priceKind: '1d_close',
        observedAt: new Date('2026-12-08T00:00:00.000Z'),
        ageMs: 0
      }
    ], new Date('2026-12-09T14:00:00.000Z').getTime())
    expect(summary.granularity).toBe('daily_close')
    expect(summary.quotes[0].symbol).toBe('SPY')
  })
})
