import { describe, expect, it } from 'vitest'
import { dataSources, payoffGeometry, setupReadiness } from '../setupTelemetry.js'

const snapshot = {
  context: { volatilityState: 'neutral', structureState: 'balanced' },
  guardrails: { minFiveMinVolume: 20000 },
  chart: {
    bars: [{ close: 20090, volume: 22000, isBarUnderReview: true }],
    valueArea: { vah: 20120, poc: 20100, val: 20080 },
    lockedZone: { low: 20090, high: 20110 },
    hardInvalidation: 20070,
    gammaLevels: { gammaFlip: 20050, badge: 'naive' }
  }
}

describe('setup readiness', () => {
  it('reports zone, volume, and stop buffer from the latest bar', () => {
    expect(setupReadiness(snapshot)).toEqual([
      { label: 'Zone proximity', value: 'Inside entry zone' },
      { label: 'Volume check', value: '22,000 / 20,000 min ✓' },
      { label: 'Stop buffer', value: '20 pts above stop (20,070)' }
    ])
  })

  it('measures distance when price sits above the zone', () => {
    const above = {
      ...snapshot,
      chart: { ...snapshot.chart, bars: [{ close: 20125.5, volume: 18000, isBarUnderReview: true }] }
    }
    const [zone, volume] = setupReadiness(above)
    expect(zone.value).toBe('15.5 pts above entry zone')
    expect(volume.value).toBe('18,000 / 20,000 min ✗')
  })
})

describe('payoff geometry', () => {
  it('compares points to mid vs stop from the entry-zone low', () => {
    expect(payoffGeometry(snapshot.chart)).toBe('+10 pts to mid / -20 pts to stop')
  })
})

describe('data sources', () => {
  it('states facts in plain English without plumbing jargon', () => {
    const lines = dataSources(snapshot)
    expect(lines).toEqual([
      { label: 'Yesterday', text: '20,080 to 20,120, midpoint 20,100' },
      { label: 'Volume', text: 'Latest bar 22,000 contracts · need 20,000' },
      { label: 'Pace', text: 'Range-bound, not trending' }
    ])
    const blob = JSON.stringify(lines)
    expect(blob).not.toMatch(/\bLOW\b|\bHIGH\b|\bMID\b|gamma|naive|Alpha Engine|stored session|snapshot/i)
  })
})
