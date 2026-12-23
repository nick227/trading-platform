import { describe, expect, it } from 'vitest'
import {
  ENVIRONMENT,
  LIFECYCLE,
  VERIFICATION,
  classifyTrade,
  environmentOf,
  fillSourceForMetric,
  isConfirmedFill,
  lifecycleOf,
  normalizeBrokerEnvironment,
  verificationOf,
} from '../../src/v2/tradeClassification.js'
import { fillSourceOf, tradeMetricOf } from '../../src/v2/tradeMetricRollup.js'
import { classifyTradeFillSource } from '../../src/v2/profiles.js'

const S = '2026-12-22'
const at = (hhmm) => new Date(`${S}T${hhmm}:00Z`)
let seq = 0
const fill = (side, price, qty, hhmm, over = {}) => ({
  id: `f_${++seq}`,
  side,
  price,
  qty,
  filledAt: at(hhmm),
  source: 'manual',
  supersededById: null,
  matchStatus: null,
  brokerConnectionId: null,
  ...over,
})

describe('tradeClassification', () => {
  it('normalizes environments consistently', () => {
    expect(normalizeBrokerEnvironment('schwab_live')).toBe(ENVIRONMENT.LIVE)
    expect(normalizeBrokerEnvironment('alpaca_live')).toBe(ENVIRONMENT.LIVE)
    expect(normalizeBrokerEnvironment('live')).toBe(ENVIRONMENT.LIVE)
    expect(normalizeBrokerEnvironment('alpaca_paper')).toBe(ENVIRONMENT.PAPER)
    expect(normalizeBrokerEnvironment('internal_sim')).toBe(ENVIRONMENT.PAPER)
    expect(normalizeBrokerEnvironment(null)).toBe(ENVIRONMENT.UNSPECIFIED)
    expect(normalizeBrokerEnvironment('unknown')).toBe(ENVIRONMENT.UNSPECIFIED)
  })

  it('keeps reminders (0 tracked fills) out of open/closed and returns null verification', () => {
    expect(classifyTrade({ state: 'planned' }, [])).toEqual({
      lifecycle: LIFECYCLE.PLANNED,
      verification: null,
      environment: ENVIRONMENT.UNSPECIFIED,
      isTrackedTrade: false,
      hasFills: false,
    })
    expect(lifecycleOf({ state: 'watching' }, [])).toBe(LIFECYCLE.PLANNED)
    expect(lifecycleOf({ state: 'skipped' }, [])).toBe(LIFECYCLE.SKIPPED)
    expect(verificationOf([])).toBeNull()
  })

  it('never treats submitted/rejected/cancelled/shadow orders as confirmed fills', () => {
    // Only TradeFill rows with source === 'broker' confirm a fill.
    expect(isConfirmedFill({ source: 'manual', matchStatus: null, supersededById: null })).toBe(false)
    expect(isConfirmedFill({ source: 'paper', matchStatus: null, supersededById: null })).toBe(false)
    expect(isConfirmedFill({ source: 'broker', matchStatus: 'auto', supersededById: 'newer' })).toBe(false)
    expect(isConfirmedFill({ source: 'broker', matchStatus: 'short_untracked', supersededById: null })).toBe(false)
    expect(isConfirmedFill({ source: 'broker', matchStatus: 'untracked_exit', supersededById: null })).toBe(false)
    expect(isConfirmedFill({ source: 'broker', matchStatus: 'auto', supersededById: null })).toBe(true)
    // A planned event with no TradeFill rows remains planned even if orders were attempted.
    expect(classifyTrade({ state: 'planned', brokerOrderStatus: 'SUBMITTED' }, []).lifecycle).toBe(LIFECYCLE.PLANNED)
    expect(classifyTrade({ state: 'watching', brokerOrderStatus: 'REJECTED' }, []).isTrackedTrade).toBe(false)
  })

  it('classifies self-logged, partially confirmed, and confirmed trades accurately', () => {
    const manualOpen = [fill('buy', 100, 10, '14:40')]
    expect(classifyTrade({ state: 'in_trade' }, manualOpen)).toMatchObject({
      lifecycle: LIFECYCLE.OPEN,
      verification: VERIFICATION.SELF_LOGGED,
      environment: ENVIRONMENT.UNSPECIFIED,
      isTrackedTrade: true,
    })

    const connById = new Map([
      ['c_paper', { id: 'c_paper', environment: 'alpaca_paper' }],
      ['c_live', { id: 'c_live', environment: 'alpaca_live' }],
    ])

    const mixedClosed = [
      fill('buy', 100, 10, '14:40', { source: 'broker', brokerConnectionId: 'c_paper' }),
      fill('sell', 102, 10, '15:00', { source: 'manual' }),
    ]
    expect(classifyTrade({ state: 'done' }, mixedClosed, { connById })).toMatchObject({
      lifecycle: LIFECYCLE.CLOSED,
      verification: VERIFICATION.PARTIALLY_CONFIRMED,
      environment: ENVIRONMENT.PAPER,
    })
    expect(fillSourceForMetric(mixedClosed)).toBe('mixed')
    expect(fillSourceOf(mixedClosed)).toBe('mixed')
    expect(classifyTradeFillSource(mixedClosed, connById)).toEqual({ fillSource: 'mixed', verificationTier: 'none' })

    const liveClosed = [
      fill('buy', 100, 10, '14:40', { source: 'broker', brokerConnectionId: 'c_live' }),
      fill('sell', 103, 10, '15:00', { source: 'broker', brokerConnectionId: 'c_live' }),
    ]
    expect(classifyTrade({ state: 'done' }, liveClosed, { connById })).toMatchObject({
      lifecycle: LIFECYCLE.CLOSED,
      verification: VERIFICATION.CONFIRMED,
      environment: ENVIRONMENT.LIVE,
    })
    expect(fillSourceForMetric(liveClosed)).toBe('broker')
    expect(classifyTradeFillSource(liveClosed, connById)).toEqual({ fillSource: 'broker', verificationTier: 'live_verified' })
  })

  it('upgrades a superseded manual fill cleanly to confirmed', () => {
    const connById = new Map([['c_paper', { id: 'c_paper', environment: 'alpaca_paper' }]])
    const brokerBuy = fill('buy', 100.05, 10, '14:41', { source: 'broker', brokerConnectionId: 'c_paper' })
    const fills = [
      fill('buy', 100, 10, '14:40', { source: 'manual', supersededById: brokerBuy.id }),
      brokerBuy,
    ]
    expect(classifyTrade({ state: 'in_trade' }, fills, { connById })).toMatchObject({
      lifecycle: LIFECYCLE.OPEN,
      verification: VERIFICATION.CONFIRMED,
      environment: ENVIRONMENT.PAPER,
    })
    expect(fillSourceForMetric(fills)).toBe('broker')
  })

  it('marks conflicting live + paper tracked fills as unspecified environment', () => {
    const connById = new Map([
      ['c_paper', { id: 'c_paper', environment: 'alpaca_paper' }],
      ['c_live', { id: 'c_live', environment: 'alpaca_live' }],
    ])
    const fills = [
      fill('buy', 100, 10, '14:40', { source: 'broker', brokerConnectionId: 'c_live' }),
      fill('sell', 101, 10, '15:00', { source: 'broker', brokerConnectionId: 'c_paper' }),
    ]
    expect(environmentOf(fills, connById)).toBe(ENVIRONMENT.UNSPECIFIED)
  })

  it('tradeMetricOf emits fillSource "mixed" for partially confirmed trades', () => {
    const fact = tradeMetricOf(
      { id: 'evt_mix', userId: 'u1', session: S, symbol: 'NVDA', origin: 'planned', checkIn: 'followed', current: { entryPrice: 140, stopPrice: 139, sizingInputs: { riskStop: 139 } } },
      [
        fill('buy', 140, 10, '14:40', { source: 'broker' }),
        fill('sell', 142, 10, '15:00', { source: 'manual' }),
      ],
    )
    expect(fact).toMatchObject({ fillSource: 'mixed', closed: true, outcome: 'win', pnl: 20 })
  })
})
