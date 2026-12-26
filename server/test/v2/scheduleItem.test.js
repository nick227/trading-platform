import { describe, it, expect } from 'vitest'
import { facetsOf, statusLabel, suggestionFacets, environmentLabel } from '../../src/v2/scheduleItem.js'

const ev = (over = {}) => ({ kind: 'trade', state: 'planned', predictionId: null, origin: 'planned', fills: [], current: { mode: 'watching' }, ...over })
const buy = (source = 'manual', extra = {}) => ({ side: 'buy', source, supersededById: null, ...extra })

describe('schedule item facets: type, source, status and environment are independent', () => {
  it('a suggested trade the user scheduled, then watched, then recorded by hand', () => {
    expect(facetsOf(ev({ predictionId: 'p1' }))).toEqual({ type: 'trade', source: 'suggested', status: 'scheduled', environment: 'none' })
    expect(facetsOf(ev({ predictionId: 'p1', state: 'watching' })).status).toBe('watching')
    expect(facetsOf(ev({ predictionId: 'p1', state: 'in_trade', fills: [buy()] }))).toEqual({ type: 'trade', source: 'suggested', status: 'open', environment: 'manual' })
  })

  it('broker fills make the environment broker; a superseded manual fill does not count', () => {
    expect(facetsOf(ev({ state: 'in_trade', fills: [buy('manual', { supersededById: 'f9' }), buy('broker')] })).environment).toBe('broker')
    expect(facetsOf(ev({ origin: 'unplanned_broker', state: 'in_trade', fills: [buy('broker')] })).source).toBe('broker')
  })

  it('practice is simulated whatever the stored state says, and its own record decides open / completed / expired', () => {
    const p = ev({ predictionId: 'p1', state: 'watching', current: { mode: 'practice' } })
    expect(facetsOf(p)).toEqual({ type: 'trade', source: 'suggested', status: 'watching', environment: 'simulated' })
    expect(facetsOf(p, { practice: { status: 'open' } }).status).toBe('open')
    expect(facetsOf({ ...p, state: 'done' }, { practice: { status: 'closed' } }).status).toBe('completed')
    expect(facetsOf({ ...p, state: 'done' }, { practice: { status: 'expired' } }).status).toBe('expired')
  })

  it('a finished trade with nothing bought is expired; reminders and price alerts complete', () => {
    expect(facetsOf(ev({ state: 'done' })).status).toBe('expired')
    expect(facetsOf(ev({ state: 'done', fills: [buy(), { ...buy(), side: 'sell' }] })).status).toBe('completed')
    expect(facetsOf(ev({ kind: 'reminder', state: 'done', symbol: null })).status).toBe('completed')
    expect(facetsOf(ev({ kind: 'alert', state: 'done' })).type).toBe('price_alert')
  })

  it('housekeeping states never leak into type: drafts, sit-outs, archive', () => {
    expect(facetsOf(ev({ state: 'unscheduled' })).status).toBe('draft')
    expect(facetsOf(ev({ kind: 'rule', state: 'active_rule' }))).toMatchObject({ type: 'sit_out', status: 'scheduled' })
    expect(facetsOf(ev({ state: 'archived' })).status).toBe('archived')
  })
})

describe('status label: the owner’s five words plus the plain words for your own trades', () => {
  it('maps facets to one word', () => {
    expect(statusLabel(suggestionFacets())).toBe('Suggested')
    expect(statusLabel({ type: 'trade', status: 'watching', environment: 'none' })).toBe('Watching')
    expect(statusLabel({ type: 'trade', status: 'watching', environment: 'simulated' })).toBe('Practicing')
    expect(statusLabel({ type: 'trade', status: 'open', environment: 'simulated' })).toBe('Practicing')
    expect(statusLabel({ type: 'trade', status: 'open', environment: 'manual' })).toBe('Holding')
    expect(statusLabel({ type: 'trade', status: 'completed', environment: 'simulated' })).toBe('Completed')
    expect(statusLabel({ type: 'trade', status: 'expired', environment: 'none' })).toBe('Expired')
    expect(statusLabel({ type: 'reminder', status: 'completed', environment: 'none' })).toBe('Done')
  })
  it('names where numbers came from', () => {
    expect(environmentLabel('simulated')).toBe('Simulated')
    expect(environmentLabel('broker')).toBe('From your broker')
    expect(environmentLabel('none')).toBeNull()
  })
})
