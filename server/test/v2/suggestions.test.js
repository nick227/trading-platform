import { describe, it, expect, afterEach } from 'vitest'
import { pickSuggestions, planSteps, lineage, conditionShort, sellByAt } from '../../src/v2/suggestions.js'
import { setDisplayZone } from '../../src/v2/displayTime.js'

// Shapes copied from the production 2026-12-28 Alpha Engine plan.
const S = '2026-12-28'
const ev = (avg, goal = 0.22) => ({ verdict: 'no_proven_edge', backtest: { n: 214, avg_r: avg, goal_rate: goal, stock_days: 254, validated: false }, forward: { n: 4, avg_r: 0.21 } })
const pd = (symbol, entry, stop, goal, avg) => ({ id: `dp1:${S}:${symbol}:pd_reclaim:v1`, session: S, symbol, setupId: 'pd_reclaim',
  windowStartAt: `${S}T15:00:00.000Z`, windowEndAt: `${S}T19:30:00.000Z`, publishedAt: `${S}T13:55:00.000Z`,
  rules: { entry, stop, goal, spec: { goal: { r: 2 }, stop: { rule: 'below_entry', distance: +(entry - stop).toFixed(2) } } },
  staticLevels: { prevHigh: entry - 0.01, typicalRange: 9.6372, typicalSessions: 20 }, evidence: ev(avg) })
const orb = (symbol, avg) => ({ id: `dp1:${S}:${symbol}:orb:v1`, session: S, symbol, setupId: 'orb',
  windowStartAt: `${S}T14:35:00.000Z`, windowEndAt: `${S}T15:30:00.000Z`, publishedAt: `${S}T13:55:00.000Z`,
  rules: { entry: null, stop: null, goal: null, spec: { goal: { r: 2 }, entry: { rule: 'opening_range_high', minutes: 5 } } }, staticLevels: {}, evidence: ev(avg) })
const vwap = (symbol, avg) => ({ id: `dp1:${S}:${symbol}:vwap_reclaim:v1`, session: S, symbol, setupId: 'vwap_reclaim',
  windowStartAt: `${S}T15:00:00.000Z`, windowEndAt: `${S}T19:30:00.000Z`, publishedAt: `${S}T13:55:00.000Z`,
  rules: { entry: null, stop: null, goal: null, spec: { goal: { r: 2 }, stop: { distance: 2.41 } } }, staticLevels: { typicalRange: 9.6372 }, evidence: ev(avg) })

const day = (over = {}) => ({
  session: S, now: `${S}T13:00:00.000Z`, calendar: { openAt: `${S}T14:30:00.000Z`, closeAt: `${S}T21:00:00.000Z` },
  risk: { closeOutMinutesBeforeClose: 5, riskPerTradeCents: 10_000 },
  plan: { published: true, predictions: [orb('SPY', 0.05), pd('SPY', 740.48, 738.07, 745.3, 0.02), vwap('SPY', 0.4),
    orb('QQQ', 0.01), pd('QQQ', 683.5, 680.45, 689.6, 0.03), pd('NVDA', 143.58, 142.17, 146.4, 0.04)] },
  events: [], ...over })

afterEach(() => setDisplayZone('America/Chicago'))

describe('pickSuggestions', () => {
  it('one per stock first, in time order; alertable setups before moving ones; past results never decide', () => {
    const { picks, more } = pickSuggestions(day(), { count: 3 })
    expect(picks.map((p) => `${p.symbol}:${p.setupId}`)).toEqual(['SPY:orb', 'QQQ:orb', 'NVDA:pd_reclaim'])
    expect(more.at(-1).setupId).toBe('vwap_reclaim') // a moving level is suggested last
    // A much better past average does not move a setup ahead (no setup has a proven edge).
    const boosted = day({ plan: { published: true, predictions: [orb('SPY', 0.01), pd('NVDA', 143.58, 142.17, 146.4, 5)] } })
    expect(pickSuggestions(boosted, { count: 2 }).picks.map((p) => p.symbol)).toEqual(['SPY', 'NVDA'])
  })

  it('leaves out what the user scheduled or skipped and windows that already closed; honours the count', () => {
    const d = day({ events: [{ predictionId: `dp1:${S}:NVDA:pd_reclaim:v1` }] })
    expect(pickSuggestions(d, { count: 2 }).picks.map((p) => p.symbol)).toEqual(['SPY', 'QQQ'])
    const late = day({ now: `${S}T16:00:00.000Z` }) // ORB windows ended at 9:30 CT
    expect(pickSuggestions(late, { count: 6 }).picks.every((p) => p.setupId !== 'orb')).toBe(true)
    expect(pickSuggestions(day({ plan: { predictions: [] } })).picks).toEqual([])
  })
})

describe('plan copy keeps the "if"', () => {
  it('a known level reads as a condition with numbers, a share count and a sell-by time', () => {
    const p = pd('SPY', 740.48, 738.07, 745.3, 0.02)
    const plan = planSteps(p, day(), { riskCents: 10_000 })
    expect(plan.steps.map((s) => s.label)).toEqual(['If', 'Then', 'Stop', 'Target', 'Sell by', 'Otherwise'])
    expect(plan.steps[0].text).toBe('SPY trades above $740.48 (Thursday’s high), between 9 AM and 1:30 PM CT.')
    expect(plan.steps[4].text).toBe('If neither happens, sell by 2:55 PM.')
    expect(plan.size).toMatchObject({ qty: 41 })
    expect(conditionShort(p)).toBe('If it trades above $740.48')
  })

  it('an opening-range setup before 8:35 names no price it cannot know', () => {
    const plan = planSteps(orb('NVDA', 0), day(), { riskCents: 10_000 })
    expect(plan.steps[0].text).toMatch(/first 5-minute high \(known at 8:35 AM\)/)
    expect(plan.steps.map((s) => s.text).join(' ')).not.toMatch(/\$\d/)
    expect(plan.size).toBeNull()
    const resolved = { ...orb('NVDA', 0), resolved: { entry: 141.72, stop: 139, goal: 147.16 } }
    expect(planSteps(resolved, day()).steps[0].text).toMatch(/NVDA trades above \$141.72 \(the first 5-minute high\)/)
  })

  it('a moving level says so and is not alertable', () => {
    const plan = planSteps(vwap('SPY', 0), day())
    expect(plan.alertable).toBe(false)
    expect(plan.steps[2].text).toBe('Sell if it falls $2.41 below your buy price.')
  })

  it('sell-by follows the close-out setting and half days', () => {
    expect(sellByAt(day({ calendar: { closeAt: `${S}T18:00:00.000Z` }, risk: { closeOutMinutesBeforeClose: 10 } }))).toBe(`${S}T17:50:00.000Z`)
  })
})

describe('lineage', () => {
  it('explains the numbers, reports the record in dollars at the user’s risk, and is honest about the edge', () => {
    const lines = lineage(pd('SPY', 740.48, 738.07, 745.3, 0.0239), day(), { riskCents: 10_000 })
    const by = Object.fromEntries(lines.map((l) => [l.key, l.text]))
    expect(by.numbers).toMatch(/Thursday’s high was \$740.47/)
    expect(by.numbers).toMatch(/a quarter of SPY’s typical daily range \(\$9.64 over 20 trading days\)/)
    expect(by.record).toBe('Tested on 254 past days, it would have triggered 214 times. 22% would have reached the target. On average a trade would have made +$2.39 on a $100 risk, after trading costs. This is history, not a forecast.')
    expect(by.honest).toMatch(/not shown a reliable edge/)
    expect(by.source).toMatch(/^Alpha Engine day plan, published Mon, Dec 28, 7:55 AM CT\. Plan id dp1:2026-12-28:SPY:pd_reclaim:v1\.$/)
  })

  it('every suggestion has a past-tests line, even with no evidence, and the target follows the published multiple', () => {
    const p = { id: 'x', symbol: 'SPY', setupId: 'orb', windowStartAt: '2026-12-28T14:35:00Z', windowEndAt: '2026-12-28T19:30:00Z', rules: { spec: { goal: { r: 3 } } } }
    const lines = lineage(p, {}, { riskCents: 10_000 })
    expect(lines.find((l) => l.key === 'record').text).toBe('No test results for this setup yet.')
    const steps = planSteps(p, {}).steps
    expect(steps.find((x) => x.label === 'Target').text).toBe('Sell when it is up three times what you risked.')
    expect(steps.find((x) => x.label === 'If').text).toMatch(/first 5-minute high/)
    expect(steps.map((x) => x.text).join(' ')).not.toMatch(/\$\d/) // no price before the range is known
  })
})

describe('suggested count includes trades already scheduled', () => {
  const mk = (id, symbol) => ({ id, symbol, setupId: 'pd_reclaim', windowStartAt: '2026-12-28T15:00:00Z', windowEndAt: '2026-12-28T19:30:00Z' })
  const preds = [mk('a', 'SPY'), mk('b', 'QQQ'), mk('c', 'NVDA'), mk('d', 'SPY')]
  it('fills only the room left, and moves the rest to more', () => {
    const day = { now: '2026-12-28T14:00:00Z', plan: { predictions: preds }, events: [{ id: 'e1', kind: 'trade', state: 'planned', predictionId: 'a' }, { id: 'e2', kind: 'trade', state: 'planned', predictionId: null }] }
    const { picks, more } = pickSuggestions(day, { count: 3 })
    expect(picks.map((p) => p.id)).toEqual(['b'])
    expect(more.map((p) => p.id)).toEqual(['c', 'd'])
  })
  it('skipped and cancelled trades do not count', () => {
    const day = { now: '2026-12-28T14:00:00Z', plan: { predictions: preds }, events: [{ id: 'e1', kind: 'trade', state: 'skipped', predictionId: 'a' }] }
    expect(pickSuggestions(day, { count: 3 }).picks).toHaveLength(3)
  })
})

describe('past-tests wording when a setup never traded', () => {
  it('says it was tested but never traded, instead of "no results"', () => {
    const p = { id: 'x', symbol: 'SPY', setupId: 'pd_reclaim', windowStartAt: '2026-12-28T15:00:00Z', windowEndAt: '2026-12-28T19:30:00Z', evidence: { backtest: { n: 0, stock_days: 34 } } }
    expect(lineage(p, {}).find((l) => l.key === 'record').text).toBe('Tested on 34 past days, it would not have traded once. There is no track record to judge it by.')
  })
})

describe('track record precision at small risk', () => {
  it('a micro risk shows cents instead of rounding to $0', () => {
    const p = { id: 'x', symbol: 'SPY', setupId: 'pd_reclaim', windowStartAt: '2026-12-28T15:00:00Z', windowEndAt: '2026-12-28T19:30:00Z', evidence: { backtest: { n: 20, stock_days: 100, avg_r: 0.02 } } }
    expect(lineage(p, {}, { riskCents: 1000 }).find((l) => l.key === 'record').text).toMatch(/\+\$0\.20 on a \$10 risk/)
  })
})

describe('since going live', () => {
  it('a handful of live results is a count, not a track record', () => {
    const p = { id: 'x', session: '2026-12-28', symbol: 'SPY', setupId: 'pd_reclaim', windowStartAt: '2026-12-28T15:00:00Z', windowEndAt: '2026-12-28T19:30:00Z',
      evidence: { backtest: { n: 20, stock_days: 100, avg_r: 0.1 }, forward: { n: 2, avg_r: 1.99 }, promotion_rule: { min_n: 30 } } }
    expect(lineage(p, {}).find((l) => l.key === 'live').text).toBe('2 trades so far (averaging +$199 on a $100 risk). That is too few to judge; Alpha Engine waits for 30.')
  })
  it('names the real prior session: Thursday before a Monday after Christmas, yesterday mid-week', () => {
    const mon = { id: 'x', session: '2026-12-28', symbol: 'SPY', setupId: 'pd_reclaim', rules: { entry: 1, stop: 0.5 }, windowStartAt: '2026-12-28T15:00:00Z', windowEndAt: '2026-12-28T19:30:00Z' }
    const wed = { ...mon, session: '2026-12-30', windowStartAt: '2026-12-30T15:00:00Z', windowEndAt: '2026-12-30T19:30:00Z' }
    expect(planSteps(mon, {}).steps[0].text).toMatch(/\(Thursday’s high\)/)
    expect(planSteps(wed, {}).steps[0].text).toMatch(/\(yesterday’s high\)/)
  })
})
