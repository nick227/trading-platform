import { describe, expect, it } from 'vitest'
import { resolveSessionFreshness } from '../../src/services/fleet/sessionFreshnessService.js'

describe('MR1 unified session freshness', () => {
  // 2026-12-03 18:00 UTC = 13:00 ET (before 16:30 ET close), so expected completed session is 2026-12-02
  const middayDec3 = new Date('2026-12-03T18:00:00Z')

  it('flags stale bars in exchange mode when latestSession < expectedSession', () => {
    const res = resolveSessionFreshness({
      latestSession: '2026-11-30',
      now: middayDec3,
      clockMode: 'exchange',
    })
    expect(res).toMatchObject({
      fresh: false,
      reasonCode: 'stale_market_data',
      latestSession: '2026-11-30',
      expectedSession: '2026-12-02',
    })
    expect(res.humanSummary).toContain('2026-11-30')
    expect(res.humanSummary).toContain('2026-12-02')
  })

  it('flags missing market data consistently', () => {
    const res = resolveSessionFreshness({
      latestSession: null,
      now: middayDec3,
      clockMode: 'exchange',
    })
    expect(res).toMatchObject({
      fresh: false,
      reasonCode: 'fresh_market_data_unavailable',
      latestSession: null,
      expectedSession: '2026-12-02',
    })
  })

  it('accepts exact or newer completed session in exchange mode', () => {
    expect(resolveSessionFreshness({
      latestSession: '2026-12-02',
      now: middayDec3,
      clockMode: 'exchange',
    })).toMatchObject({ fresh: true, reasonCode: null, latestSession: '2026-12-02', expectedSession: '2026-12-02' })
  })

  it('validates fixed session equality in isolated replay mode', () => {
    expect(resolveSessionFreshness({
      latestSession: '2026-11-20',
      expectedSession: '2026-11-20',
      clockMode: 'replay',
    })).toMatchObject({ fresh: true })

    expect(resolveSessionFreshness({
      latestSession: '2026-11-19',
      expectedSession: '2026-11-20',
      clockMode: 'replay',
    })).toMatchObject({ fresh: false, reasonCode: 'stale_market_data' })
  })
})
