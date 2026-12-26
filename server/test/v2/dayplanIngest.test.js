import { describe, it, expect } from 'vitest'
import { predictionRows, ingestDayplan, ingestOutcomes, ingestTick } from '../../src/v2/dayplanIngest.js'
import { openingRangeLevels, fillOrbBlocks } from '../../src/v2/orbLevels.js'
import { planFromIdea, setState } from '../../src/v2/events.js'
import { evidenceLine } from '../../src/v2/explain.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const EV = { backtest: { n: 83, avg_r: -0.0827, evidence_kind: 'backtest' }, forward: { n: 0, baseline: 1 / 3, evidence_kind: 'forward' }, verdict: 'no_proven_edge' }
const PLAN = {
  contract: 'alpha-engine-dayplan/v1', session: '2026-12-21', as_of_session: '2026-12-18', generated_at: '2026-12-18T23:30:00+00:00',
  freshness: { is_current: true },
  tickers: [{ ticker: 'NVDA', static_levels: { prev_high: 141.715, prev_low: 134.57, prev_close: 141.3, typical_range: 7.28, typical_sessions: 20 },
    setups: [
      { prediction_id: 'dp1:2026-12-21:NVDA:orb:v1', setup_id: 'orb', version: 'v1', side: 'long', window_start: '2026-12-21T14:35:00+00:00', window_end: '2026-12-21T15:30:00+00:00',
        rules: { entry: { rule: 'opening_range_high' }, stop: { rule: 'opening_range_low' }, goal: { rule: 'reward_multiple', r: 2 } }, evidence: EV },
      { prediction_id: 'dp1:2026-12-21:NVDA:pd_reclaim:v1', setup_id: 'pd_reclaim', version: 'v1', side: 'long', window_start: '2026-12-21T15:00:00+00:00', window_end: '2026-12-21T19:30:00+00:00',
        rules: { entry: { price: 141.72 }, stop: { price: 139.9 }, goal: { price: 145.36 } }, evidence: EV },
    ] }],
}
const bar = (hhmm, h, l) => ({ symbol: 'NVDA', feed: 'iex', session: '2026-12-21', ts: new Date(`2026-12-21T${hhmm}:00Z`), high: h, low: l, open: l, close: h })

describe('Alpha Engine day plan → SetupPrediction', () => {
  it('maps the contract, keeps unknown levels null, freezes at publish', () => {
    const [orb, pd] = predictionRows(PLAN)
    expect(orb).toMatchObject({ id: 'dp1:2026-12-21:NVDA:orb:v1', symbol: 'NVDA', setupId: 'orb', source: 'live', rules: { entry: null, stop: null, goal: null } })
    expect(pd.rules).toMatchObject({ entry: 141.72, stop: 139.9, goal: 145.36 })
    expect(pd.staticLevels).toMatchObject({ prevHigh: 141.715, typicalRange: 7.28 })
    expect(pd.frozenAt).toEqual(new Date('2026-12-18T23:30:00Z'))
    expect(() => predictionRows({ ...PLAN, contract: 'alpha-engine-dayplan/v2' })).toThrow('Unsupported')
  })

  it('writes once and never updates; no plan is reported, not invented', async () => {
    const db = memoryPrisma()
    expect(await ingestDayplan(db, { session: '2026-12-21', fetchPlan: async () => PLAN })).toMatchObject({ created: 2 })
    const changed = { ...PLAN, generated_at: '2026-12-19T00:00:00Z' }
    expect(await ingestDayplan(db, { session: '2026-12-21', fetchPlan: async () => changed })).toMatchObject({ created: 0, kept: 2 })
    expect(db.setupPrediction.rows[0].publishedAt).toEqual(new Date('2026-12-18T23:30:00Z'))
    expect(await ingestDayplan(db, { session: '2026-12-22', fetchPlan: async () => null })).toEqual({ session: '2026-12-22', state: 'no_plan' })
  })

  it('stores official outcomes and the tick scores only what is missing', async () => {
    const db = memoryPrisma()
    await ingestDayplan(db, { session: '2026-12-21', fetchPlan: async () => PLAN })
    const outcomes = { contract: 'alpha-engine-setup-outcomes/v1', outcomes: [{ prediction_id: 'dp1:2026-12-21:NVDA:orb:v1', result: 'stopped', r: -1.02, fill: 141.9, exit: 140.7, scored_at: '2026-12-21T21:25:00Z' }] }
    await ingestOutcomes(db, { session: '2026-12-21', fetchOutcomes: async () => outcomes })
    expect(db.setupOutcome.rows[0]).toMatchObject({ basis: 'sip_official', result: 'stopped', rMultiple: -1.02, entryPrice: 141.9 })
    let calls = 0
    const deps = { fetchPlan: async () => null, fetchOutcomes: async () => { calls += 1; return outcomes }, isTradingDay: (s) => !['2026-12-19', '2026-12-20'].includes(s), previousSession: () => '2026-12-18' }
    await ingestTick(db, { ...deps, now: new Date('2026-12-21T21:00:00Z') }) // 16:00 ET: too early
    expect(calls).toBe(0)
    await ingestTick(db, { ...deps, now: new Date('2026-12-21T21:35:00Z') })
    expect(calls).toBe(1)
  })
})

describe('Morning Breakout levels at 8:35', () => {
  it('measures the first five minutes, refuses too-tight ranges and incomplete data', () => {
    const open = '2026-12-21T14:30:00Z'
    const bars = [bar('14:30', 141.5, 140.9), bar('14:31', 141.86, 141.2), bar('14:32', 141.7, 140.75), bar('14:35', 150, 100)]
    const late = { now: '2026-12-21T14:37:00Z' } // past the grace: the bars there are decide
    expect(openingRangeLevels(bars, open)).toEqual({ reason: 'OPENING_RANGE_INCOMPLETE' }) // 8:34's bar isn't in yet
    expect(openingRangeLevels(bars, open, late)).toMatchObject({ entry: 141.87, stop: 140.74, goal: 144.13, feed: 'iex' })
    expect(openingRangeLevels(bars.slice(0, 2), open, late)).toEqual({ reason: 'OPENING_RANGE_INCOMPLETE' })
    expect(openingRangeLevels([bar('14:30', 100.02, 100), bar('14:31', 100.02, 100), bar('14:32', 100.02, 100)], open, late).reason).toBe('STOP_TOO_TIGHT')
  })

  it('a block armed before 8:35 gets its levels from the live range, then can fire', async () => {
    const bars = [bar('14:30', 141.5, 140.9), bar('14:31', 141.86, 141.2), bar('14:32', 141.7, 140.75)]
    const db = memoryPrisma({ bars })
    await ingestDayplan(db, { session: '2026-12-21', fetchPlan: async () => PLAN })
    const { event } = await planFromIdea(db, { userId: 'u1', predictionId: 'dp1:2026-12-21:NVDA:orb:v1', now: new Date('2026-12-21T14:00:00Z') })
    await setState(db, { userId: 'u1', eventId: event.id, state: 'watching', now: new Date('2026-12-21T14:00:00Z') })
    const openAtFor = () => '2026-12-21T14:30:00Z'
    expect(await fillOrbBlocks(db, { now: new Date('2026-12-21T14:34:00Z'), openAtFor })).toEqual([])
    expect(await fillOrbBlocks(db, { now: new Date('2026-12-21T14:35:05Z'), openAtFor })).toEqual([]) // last minute missing
    expect(await fillOrbBlocks(db, { now: new Date('2026-12-21T14:37:05Z'), openAtFor })).toEqual([event.id])
    const v = db.calendarEventVersion.rows.at(-1)
    expect(v).toMatchObject({ version: 2, author: 'system', entryPrice: 141.87, stopPrice: 140.74, goalPrice: 144.13, sizedQty: 88 })
    expect(db.calendarEvent.rows[0]).toMatchObject({ state: 'watching', currentVersionId: v.id })
  })

  it('evidence says practice and no proven edge until the live record passes', () => {
    expect(evidenceLine(EV)).toBe('Practice · no proven edge · past year: −0.08R a trade over 83 tries · live: 0 so far')
    expect(evidenceLine({ ...EV, backtest: { n: 1766, avg_r: -0.0095 } })).toBe('Practice · no proven edge · past year: about break-even (−0.01R a trade) over 1766 tries · live: 0 so far')
    expect(evidenceLine({ ...EV, verdict: 'passed_forward_rule', forward: { n: 41, hit_rate: 0.51, baseline: 1 / 3 } })).toBe('Passed the live test · 41 live trades · won 51% (break-even is 33%)')
  })
})
