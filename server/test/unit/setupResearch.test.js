import { describe, expect, it } from 'vitest'
import { buildSetupResearchMap, declusterIndices, evaluateSessionsDailySetups } from '../../src/dashboard/setupResearch.js'

function makeDailyBars(count = 100) {
  const bars = []
  const start = new Date('2026-06-01T00:00:00.000Z')
  let price = 600
  for (let i = 0; i < count; i += 1) {
    const dt = new Date(start)
    dt.setUTCDate(start.getUTCDate() + i)
    const date = dt.toISOString().slice(0, 10)
    // Create a breakout at i=50, then a dip (i=60..68) and reclaim (i=69..75) with >5 bars remaining
    if (i === 50) price += 18
    else if (i >= 60 && i <= 68) price -= 2.5
    else if (i >= 69 && i <= 75) price += 4.5
    else price += (i % 3 === 0 ? 1.2 : -0.4)
    const high = price + (i === 50 ? 10 : 2)
    const low = price - 2
    const volume = i === 50 ? 120_000_000 : 50_000_000
    bars.push([date, price - 0.5, high, low, price, volume])
  }
  return bars
}

describe('buildSetupResearchMap', () => {
  it('computes deterministic daily-bar historical observations for Reclaim, Breakout, and Volatility Compression', () => {
    const bars = makeDailyBars(100)
    const targetDate = bars.at(-1)[0]
    const map = buildSetupResearchMap(bars, targetDate)

    expect(map.value_reclaim_mean_reversion.evidenceClass).toBe('historical_observation')
    expect(map.value_reclaim_mean_reversion.studyPeriod).toMatch(/2026/)
    expect(map.value_reclaim_mean_reversion.stats.sampleSize).toBeGreaterThanOrEqual(1)
    expect(map.value_reclaim_mean_reversion.stats.baselinePositive5dRate).toBeTypeOf('number')
    expect(map.value_reclaim_mean_reversion.caveat).toMatch(/Past patterns do not guarantee/i)

    const sessionMap = evaluateSessionsDailySetups(bars, [targetDate, bars[5][0]])
    const latest = sessionMap.get(targetDate)
    expect(latest.insufficientHistory).toBe(false)
    expect([...latest.observed, ...latest.notObserved].length).toBe(3)
    expect(latest.notEvaluated).toEqual(expect.arrayContaining(['Bounce', 'Rejection', 'Opening Balance']))
    // Too little history: nothing may be reported as "not observed".
    const early = sessionMap.get(bars[5][0])
    expect(early.insufficientHistory).toBe(true)
    expect(early.notObserved).toEqual([])
    expect(early.notEvaluated).toContain('Reclaim')

    expect(map.range_breakout_squeeze.evidenceClass).toBe('historical_observation')
    expect(map.range_breakout_squeeze.alphaEngineModule).toBe('range_breakout_continuation')
    expect(map.range_breakout_squeeze.stats.sampleSize).toBeGreaterThanOrEqual(1)

    expect(map.volatility_compression_coil.evidenceClass).toBe('historical_observation')
    expect(map.volatility_compression_coil.caveat).toMatch(/not direction/i)
  })

  it('writes plain daily notes and keeps direction out of size-only studies', () => {
    const bars = makeDailyBars(100)
    const map = buildSetupResearchMap(bars, bars.at(-1)[0])
    for (const id of ['value_reclaim_mean_reversion', 'range_breakout_squeeze', 'volatility_compression_coil']) {
      expect(map[id].dailyNote).toMatch(/^SPY (closed|stayed) |^Price swings /)
      expect(map[id].dailyNote).not.toMatch(/similar past examples|\d+%/)
      expect(map[id].dataThrough).toBe(bars.at(-1)[0])
    }
    for (const id of ['range_breakout_squeeze', 'volatility_compression_coil']) {
      const s = map[id].stats
      expect(s.avg5dReturn).toBeNull()
      expect(s.positive5dRate).toBeNull()
      expect(s.baselinePositive5dRate).toBeNull()
      if (s.sampleSize > 0) expect(map[id].sampleNote).toMatch(/size of the move, not its direction/)
    }
  })

  it('keeps a comparable movement-size baseline for size-only studies', () => {
    const bars = makeDailyBars(100)
    const map = buildSetupResearchMap(bars, bars.at(-1)[0])
    expect(map.range_breakout_squeeze.stats.baselineAvgAbs5dMove).toBeTypeOf('number')
    expect(map.volatility_compression_coil.stats.baselineAvgAbs5dMove).toBeTypeOf('number')
  })

  it('declusters overlapping five-day windows', () => {
    expect(declusterIndices([10, 11, 12, 16, 30])).toEqual([10, 16, 30])
  })

  it('computes Reclaim exactly on a hand-built series', () => {
    const closes = [...Array(20).fill(100), 90, 105, 105, 105, 105, 105, 110.25]
    const bars = closes.map((c, i) => [`2026-01-${String(i + 1).padStart(2, '0')}`, c, c + 1, c - 1, c, 1000])
    const r = buildSetupResearchMap(bars, bars.at(-1)[0]).value_reclaim_mean_reversion
    // Only index 21 closes back above the 20-day average after closing below it.
    expect(r.stats.sampleSize).toBe(1)
    expect(r.stats.avg5dReturn).toBeCloseTo(0.05, 10)
    expect(r.stats.positive5dRate).toBe(1)
    // Baseline = every eligible session from index 20 with five later closes (20, 21).
    expect(r.stats.baselineAvg5dReturn).toBeCloseTo((105 / 90 - 1 + 0.05) / 2, 10)
  })

  it('never uses data after the requested date', () => {
    const bars = makeDailyBars(100)
    const early = bars[80][0]
    const map = buildSetupResearchMap(bars, early)
    expect(map.value_reclaim_mean_reversion.dataThrough).toBe(early)
  })

  it('marks intraday-only setups as educational_only without fabricating observations', () => {
    const bars = makeDailyBars(100)
    const map = buildSetupResearchMap(bars, bars.at(-1)[0])

    expect(map.liquidity_sweep_fade.evidenceClass).toBe('educational_only')
    expect(map.liquidity_sweep_fade.triggeredToday).toBe(false)
    expect(map.failed_auction_reversal.evidenceClass).toBe('educational_only')
    expect(map.opening_balance_rotation.evidenceClass).toBe('educational_only')
  })

  it('degrades cleanly when daily bars are unavailable', () => {
    const map = buildSetupResearchMap([], '2026-12-09')
    expect(map.value_reclaim_mean_reversion.evidenceClass).toBe('unavailable')
    expect(map.range_breakout_squeeze.evidenceClass).toBe('unavailable')
    expect(map.volatility_compression_coil.evidenceClass).toBe('unavailable')
  })
})
