import { describe, expect, it } from 'vitest'
import { capitalFieldLabel, decisionCounts, decisionLabel, ORDER_SIZE_LABEL, strategyDisplayName, strategyWindowOptions } from '../strategyPresentation'

describe('strategy presentation', () => {
  it('shows only forward evaluation for autonomous AI strategies', () => {
    expect(strategyWindowOptions(['5Y', '1Y', 'forward', 'development', 'holdout'], {}, { forwardOnly: true })).toEqual(['forward'])
  })
  it('omits inapplicable holdout windows for strategies without development data', () => {
    expect(strategyWindowOptions(['5Y', 'forward', 'development', 'holdout'], {})).toEqual(['5Y', 'forward'])
    expect(strategyWindowOptions(['5Y', 'forward', 'development', 'holdout'], { developmentEnd: '2025-01-01' })).toHaveLength(4)
  })
  it('counts decisions without treating HOLD as an order signal', () => {
    expect(decisionCounts([{ action: 'HOLD' }, { action: 'BUY' }, { action: 'SELL' }])).toEqual({ evaluated: 3, actionable: 2 })
  })
  it('uses the current name for the legacy AI template', () => {
    expect(strategyDisplayName({ templateId: 'tmpl_ai_catalyst_momentum', name: 'AI Catalyst & Momentum' })).toBe('AI Momentum & Technical Breakout')
    expect(strategyDisplayName({ templateId: 'tmpl_momentum_buy', name: 'Momentum Buy' })).toBe('Price trigger')
    expect(strategyDisplayName({ templateId: 'tmpl_momentum_buy', name: 'My SPY buyer' })).toBe('My SPY buyer')
    expect(strategyDisplayName({ templateId: 'other', name: 'Momentum Buy' })).toBe('Momentum Buy')
    expect(capitalFieldLabel('tmpl_momentum_buy')).toBe('Most it will invest ($)')
    expect(capitalFieldLabel('tmpl_loss_guard')).toBe('Working capital ($)')
    expect(capitalFieldLabel('tmpl_alpha_research')).toBe('Working capital ($)')
    expect(ORDER_SIZE_LABEL).toBe('Order size ($)')
  })
  it('does not present unknown actions as valid trading decisions', () => {
    expect(decisionLabel('HOLD')).toBe('HOLD')
    expect(decisionLabel('UNKNOWN')).toBe('—')
  })
})
