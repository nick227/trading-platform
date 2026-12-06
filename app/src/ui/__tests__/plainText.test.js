import { describe, it, expect } from 'vitest'
import { plainText, plainProse, PROSE_PATHS } from '../plainText'

describe('plain language at render time', () => {
  it('rewrites machine tokens and long decimals in prose', () => {
    expect(plainText('Both SPY and QQQ are in risk_off regimes until a risk_on signal.')).toBe('Both SPY and QQQ are in risk-off regimes until a risk-on signal.')
    expect(plainText('Regime: risk_off; VIX: 21.670000076293945.')).toBe('Regime: risk-off; VIX: 21.67.')
    expect(plainText('The trend_confirmation workflow ran.')).toBe('The trend confirmation workflow ran.')
  })

  it('leaves identifiers, codes, tickers and model ids alone', () => {
    expect(plainText('risk_off')).toBe('risk_off')
    expect(plainText('research:trend_confirmation:2026-12-04')).toBe('research:trend_confirmation:2026-12-04')
    expect(plainText('Model trend_momentum_v1 on SPY at 703.33')).toBe('Model trend_momentum_v1 on SPY at 703.33')
    expect(plainText(42)).toBe(42)
  })

  it('walks payloads without changing keys or single-token values', () => {
    const out = plainProse({ regime: 'risk_off', type: 'thesis_opened', items: [{ claim: 'Now risk_off.' }] })
    expect(out).toEqual({ regime: 'risk_off', type: 'thesis_opened', items: [{ claim: 'Now risk-off.' }] })
  })

  it('applies to research and profile endpoints only', () => {
    expect(PROSE_PATHS.test('/public/research/findings')).toBe(true)
    expect(PROSE_PATHS.test('/public/profiles/evelyn/research')).toBe(true)
    expect(PROSE_PATHS.test('/public/alpha-engine/stocks/NVDA')).toBe(false)
    expect(PROSE_PATHS.test('/account/valuation')).toBe(false)
  })
})
