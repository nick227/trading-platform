import { describe, expect, it } from 'vitest'
import { morningNote, pageIdentity } from '../briefing.js'
import { dayHelperLines } from '../dayHelper.js'
import {
  ledgerLine, money, realizedUsd, riskPerContract, suggestedContracts, targetPerContract
} from '../dollarRisk.js'
import { buildMessageLog } from '../messageLog.js'
import { nextActionLine, standDownWhyNow } from '../nextAction.js'

const snapshot = {
  symbol: 'MNQ',
  sessionDate: '2026-01-08',
  timeframe: '5m',
  lifecycleState: 'PRE_MARKET_LOCK',
  standDownReason: null,
  adherenceStatus: null,
  provenance: { isReplay: true, isProxy: false },
  context: { structureState: 'balanced', volatilityState: 'neutral', activePlaybookId: 'liquidity_sweep_fade', hourlyDriftNote: null },
  fourGates: { barTimestamp: null, qualified: false, blockedByGate: null },
  guardrails: { consecutiveLosses: 0, maxConsecutiveLosses: 2, sessionWindowMinutes: 90, minFiveMinVolume: 20000, isMicroHabitMode: false },
  chart: {
    bars: [{ timestamp: '2026-01-08T15:10:00.000Z', close: 20090, volume: 22000, isBarUnderReview: true }],
    valueArea: { vah: 20120, poc: 20100, val: 20080 },
    lockedZone: { low: 20090, high: 20110 },
    hardInvalidation: 20070
  }
}

describe('page identity', () => {
  it('names the instrument and keeps the subtitle to the session date only', () => {
    const identity = pageIdentity(snapshot)
    expect(identity.instrument).toBe('MNQ · Micro E-mini Nasdaq-100 Futures')
    expect(identity.sessionLine).toBe('Thursday, Jan 8, 2026')
  })
})

describe('dollar risk', () => {
  it('prices MNQ risk and target per contract from zone mid', () => {
    // entry mid 20100, stop 20070 → 30 pts × $2 = $60; target mid 20100 → $0
    expect(riskPerContract('MNQ', snapshot.chart)).toBe(60)
    expect(targetPerContract('MNQ', {
      ...snapshot.chart,
      valueArea: { ...snapshot.chart.valueArea, poc: 20130 }
    })).toBe(60)
    expect(suggestedContracts(150, 60)).toBe(2)
    expect(suggestedContracts(null, 60)).toBeNull()
    expect(money(60)).toBe('$60')
    expect(realizedUsd('MNQ', 'LONG', 20100, 20130, 2)).toBe(120)
    expect(realizedUsd('MNQ', 'SHORT', 20100, 20070, 1)).toBe(60)
    expect(ledgerLine(84, 1.2)).toBe('+$84 · +1.2000 R')
    expect(ledgerLine(-40, -1)).toBe('-$40 · -1.0000 R')
  })
})

describe('morning note', () => {
  it('keeps context and risk prose without repeating wait instructions or strip numbers', () => {
    const note = morningNote(snapshot)
    expect(note.title).toBe('Buy the bounce in the green zone')
    expect(note.paragraphs).toHaveLength(2)
    expect(note.paragraphs[0]).toMatch(/Yesterday MNQ mostly traded between 20,080–20,120/)
    expect(note.paragraphs[1]).toMatch(/stand down for the rest of the watch window/i)
    expect(note.paragraphs[1]).not.toMatch(/wait for a 5-minute candle/i)
    expect(note.paragraphs.join(' ')).not.toMatch(/20,090–20,110|20,070/)
    expect(note.rules.map(rule => rule.label)).toEqual([
      'Entry zone', 'Stop', 'Target mid', 'Risk $/ct', 'Target $/ct', 'Min volume', 'Watch window', 'Max losses'
    ])
    expect(note.rules.find(rule => rule.label === 'Risk $/ct').value).toBe('$60')
  })

  it('adds a sizing chip when a risk budget can fund at least one contract', () => {
    const note = morningNote(snapshot, snapshot.context.activePlaybookId, 150)
    expect(note.rules.at(-1)).toEqual({ label: 'Size', value: '2 ct · $120 @ 2 ct' })
  })

  it('retargets context when another playbook is selected', () => {
    const note = morningNote(snapshot, 'range_breakout_squeeze')
    expect(note.title).toBe('Hold the breakout')
    expect(note.paragraphs[0]).toMatch(/leaving that balance and holding outside/i)
  })
})

describe('status line', () => {
  it('names the blocking gate and playbook wait without a Next action prefix', () => {
    expect(nextActionLine(snapshot)).toBe(
      'LOCATION · wait for zone entry close + min volume + confirmation'
    )
    expect(nextActionLine(snapshot, 'value_reclaim_mean_reversion')).toBe(
      'LOCATION · wait for reclaim close into range + min volume + confirmation'
    )
    const stood = {
      ...snapshot,
      lifecycleState: 'STAND_DOWN',
      standDownReason: 'MAX_CONSECUTIVE_LOSSES',
      fourGates: { ...snapshot.fourGates, barTimestamp: '2026-01-08T15:10:00.000Z' },
      guardrails: { ...snapshot.guardrails, consecutiveLosses: 2 }
    }
    expect(standDownWhyNow(stood)).toMatch(/^STAND DOWN · Max losses 2\/2/)
    expect(nextActionLine(stood)).toBe(standDownWhyNow(stood))
  })
})

describe('message log', () => {
  it('uses a title-only plan card with status, then dated updates', () => {
    const stood = {
      ...snapshot,
      lifecycleState: 'STAND_DOWN',
      standDownReason: 'MAX_CONSECUTIVE_LOSSES',
      fourGates: { ...snapshot.fourGates, barTimestamp: '2026-01-08T15:10:00.000Z' },
      guardrails: { ...snapshot.guardrails, consecutiveLosses: 2 }
    }
    const cards = buildMessageLog(
      stood,
      [
        { barTimestamp: '2026-01-08T15:10:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'PARTICIPATION' }
      ],
      'failed_auction_reversal'
    )
    expect(cards[0].title).toBe('Fade a failed breakout')
    expect(cards[0].kind).toBeUndefined()
    expect(cards[0].playbook).toBeUndefined()
    expect(cards[0].status).toMatch(/^STAND DOWN · Max losses 2\/2/)
    expect(cards[0].rules).toHaveLength(8)
    expect(cards[1].when).toMatch(/2026/)
    expect(cards.map(card => card.paragraphs[0]).join(' ')).toMatch(/Volume fail/)
  })
})

describe('day helper', () => {
  it('emits crisp timestamped cards for zone, volume, drift, flow, and stand-down', () => {
    const lines = dayHelperLines(
      {
        ...snapshot,
        context: { hourlyDriftNote: 'ignored raw' },
        standDownReason: 'MAX_CONSECUTIVE_LOSSES',
        fourGates: { ...snapshot.fourGates, barTimestamp: '2026-01-08T16:05:00.000Z' },
        guardrails: { ...snapshot.guardrails, consecutiveLosses: 2 }
      },
      [
        { barTimestamp: '2026-01-08T15:10:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'PARTICIPATION' },
        { barTimestamp: '2026-01-08T16:00:00.000Z', cadence: 'HOURLY', location: false, blockReason: 'REGIME' },
        { barTimestamp: '2026-01-08T16:05:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'STAND_DOWN' },
        { barTimestamp: '2026-01-08T16:10:00.000Z', cadence: 'FIVE_MIN', location: false, blockReason: 'FLOW' }
      ]
    )
    expect(lines.map(line => line.text)).toEqual([
      'Zone entry · price closed inside entry zone',
      'Volume fail · below min participation — setup skipped',
      'Hourly drift · price stalled back inside yesterday’s range',
      'Confirmation fail · flow did not confirm — setup skipped',
      standDownWhyNow({
        ...snapshot,
        standDownReason: 'MAX_CONSECUTIVE_LOSSES',
        fourGates: { ...snapshot.fourGates, barTimestamp: '2026-01-08T16:05:00.000Z' },
        guardrails: { ...snapshot.guardrails, consecutiveLosses: 2 }
      })
    ])
  })
})
