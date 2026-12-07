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
  it('cites profile, volume, and stored volatility without inventing Alpha Engine data', () => {
    const lines = dataSources(snapshot)
    expect(lines.map(line => line.label)).toEqual([
      'Prior session profile',
      'Bar volume',
      'Volatility / gamma estimate'
    ])
    expect(lines[0].text).toMatch(/20,080–20,120/)
    expect(lines[0].text).toMatch(/20,100/)
    expect(lines[1].text).toMatch(/22,000/)
    expect(lines[1].text).toMatch(/20,000/)
    expect(lines[2].text).toMatch(/neutral/)
    expect(lines[2].text).toMatch(/20,050/)
    expect(lines[2].text).toMatch(/No overnight Alpha Engine regime snapshot/)
  })
})
