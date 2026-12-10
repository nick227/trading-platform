/**
 * Deterministic daily-bar historical research for Dashboard Technical Setups.
 *
 * Uses only already-persisted SPY daily OHLCV bars from Alpha Engine.
 * Distinguishes:
 *   - 'historical_observation': deterministic daily-bar measurement (association, not validated edge)
 *   - 'educational_only': intraday-only concept unmeasurable from 1d bars
 *
 * Never fabricates intraday observations or presents historical associations as predictive edge.
 */

function toNum(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function normalizeBars(rawBars, targetDate) {
  if (!Array.isArray(rawBars)) return []
  return rawBars
    .map(b => {
      if (Array.isArray(b) && b.length >= 6) {
        return {
          date: String(b[0]).slice(0, 10),
          open: toNum(b[1]),
          high: toNum(b[2]),
          low: toNum(b[3]),
          close: toNum(b[4]),
          volume: toNum(b[5]) ?? 0
        }
      }
      if (b && typeof b === 'object') {
        return {
          date: String(b.date ?? b.session ?? b.timestamp ?? '').slice(0, 10),
          open: toNum(b.open),
          high: toNum(b.high),
          low: toNum(b.low),
          close: toNum(b.close),
          volume: toNum(b.volume) ?? 0
        }
      }
      return null
    })
    .filter(b => b && /^\d{4}-\d{2}-\d{2}$/.test(b.date) && (!targetDate || b.date <= targetDate) && b.close > 0 && b.high > 0 && b.low > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
}

function sma(bars, idx, period) {
  if (idx + 1 < period) return null
  let sum = 0
  for (let i = idx - period + 1; i <= idx; i += 1) sum += bars[i].close
  return sum / period
}

function avgRange(bars, idx, period) {
  if (idx < period) return null
  let sum = 0
  for (let i = idx - period; i < idx; i += 1) sum += bars[i].high - bars[i].low
  return sum / period
}

function avgVolume(bars, idx, period) {
  if (idx < period) return null
  let sum = 0
  for (let i = idx - period; i < idx; i += 1) sum += bars[i].volume
  return sum / period
}

function pct(frac, signed = true) {
  if (frac == null || !Number.isFinite(frac)) return null
  const val = frac * 100
  if (!signed) return `${Math.abs(val).toFixed(2)}%`
  return `${val >= 0 ? '+' : '−'}${Math.abs(val).toFixed(2)}%`
}

function summarizeForward5d(bars, indices) {
  const returns = []
  for (const idx of indices) {
    if (idx + 5 >= bars.length) continue
    const ret = (bars[idx + 5].close - bars[idx].close) / bars[idx].close
    if (Number.isFinite(ret)) returns.push(ret)
  }
  if (returns.length === 0) {
    return { sampleSize: 0, avg5dReturn: null, positive5dRate: null, avgAbs5dMove: null }
  }
  const avg5dReturn = returns.reduce((a, b) => a + b, 0) / returns.length
  const avgAbs5dMove = returns.reduce((a, b) => a + Math.abs(b), 0) / returns.length
  const positive5dRate = returns.filter(r => r > 0).length / returns.length
  return {
    sampleSize: returns.length,
    avg5dReturn,
    positive5dRate,
    avgAbs5dMove
  }
}

function formatHumanDate(isoDate) {
  if (!isoDate) return 'this session'
  const d = new Date(`${isoDate}T12:00:00.000Z`)
  if (Number.isNaN(d.getTime())) return isoDate
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' })
}

function formatMonthYear(isoDate) {
  if (!isoDate) return ''
  const d = new Date(`${isoDate}T12:00:00.000Z`)
  if (Number.isNaN(d.getTime())) return isoDate
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function formatStudyPeriod(bars) {
  if (!bars || bars.length < 2) return null
  const start = formatMonthYear(bars[0].date)
  const end = formatMonthYear(bars.at(-1).date)
  if (!start || !end) return `${bars.length} daily closes`
  return `${start} – ${end}`
}

const HORIZON = 5

/**
 * Keeps only examples whose 5-day outcome windows do not overlap, so consecutive
 * qualifying days are not counted as independent evidence.
 */
export function declusterIndices(indices, gap = HORIZON) {
  const kept = []
  for (const idx of indices) {
    if (kept.length === 0 || idx - kept.at(-1) >= gap) kept.push(idx)
  }
  return kept
}

function footnoteFor({ sampleSize, sizeOnly = false }) {
  return [
    'Measured after five trading days.',
    sizeOnly ? 'Shows the size of the move, not its direction.' : null,
    'Examples are at least five sessions apart.',
    sampleSize < 30 ? 'Limited historical sample.' : null
  ].filter(Boolean).join(' ')
}

/** Size-only comparison: direction is deliberately not reported. */
function sizeVerdict(label, stats, baseline) {
  if (!(stats.sampleSize > 0) || stats.avgAbs5dMove == null || baseline.avgAbs5dMove == null) return null
  const ratio = stats.avgAbs5dMove / baseline.avgAbs5dMove
  if (ratio >= 1.15) return `Price moves after ${label} were larger than during ordinary SPY sessions.`
  if (ratio <= 0.87) return `Price moves after ${label} were smaller than during ordinary SPY sessions.`
  return `Price moves after ${label} were about the same size as during ordinary SPY sessions.`
}

function stripDirection(stats) {
  return { ...stats, avg5dReturn: null, positive5dRate: null }
}

function summarizeAll5d(bars, startIdx = 20) {
  const allIndices = []
  for (let i = startIdx; i + 5 < bars.length; i += 1) allIndices.push(i)
  return summarizeForward5d(bars, allIndices)
}

function analyzeReclaim(bars) {
  const matches = []
  for (let i = 20; i < bars.length; i += 1) {
    const prevSma20 = sma(bars, i - 1, 20)
    const currSma20 = sma(bars, i, 20)
    if (prevSma20 == null || currSma20 == null) continue
    if (bars[i - 1].close < prevSma20 && bars[i].close >= currSma20) {
      matches.push(i)
    }
  }
  const lastIdx = bars.length - 1
  const lastBar = bars[lastIdx]
  const lastSma20 = sma(bars, lastIdx, 20)
  const triggeredToday = matches.includes(lastIdx)
  const stats = summarizeForward5d(bars, declusterIndices(matches.filter(i => i + 5 < bars.length)))
  const baseline = summarizeAll5d(bars, 20)
  const dateLabel = lastBar ? formatHumanDate(lastBar.date) : 'the latest session'

  const statusHeadline = lastBar && lastSma20 != null
    ? (triggeredToday ? `Pattern observed on ${dateLabel}` : `Pattern not observed on ${dateLabel}`)
    : 'Daily history unavailable'

  const todaySummary = lastBar && lastSma20 != null
    ? (triggeredToday
        ? `SPY closed above its 20-day average ($${lastBar.close.toFixed(2)} vs. $${lastSma20.toFixed(2)}).`
        : `SPY closed below its 20-day average ($${lastBar.close.toFixed(2)} vs. $${lastSma20.toFixed(2)}).`)
    : 'Not enough daily price history to check this pattern.'

  let historicalSummary = 'Not enough completed 5-day periods are available in this sample.'
  let sampleNote = null
  if (stats.sampleSize > 0 && baseline.positive5dRate != null) {
    const diff = stats.positive5dRate - baseline.positive5dRate
    // Only call it different when the gap exceeds both 5 points and one standard error of the sample rate.
    const se = Math.sqrt(baseline.positive5dRate * (1 - baseline.positive5dRate) / stats.sampleSize)
    const margin = Math.max(0.05, se)
    if (diff <= -margin) {
      historicalSummary = 'Prices rose less often after a Reclaim than during ordinary SPY sessions.'
    } else if (diff >= margin) {
      historicalSummary = 'Prices rose more often after a Reclaim than during ordinary SPY sessions.'
    } else {
      historicalSummary = 'Prices rose about as often after a Reclaim as during ordinary SPY sessions.'
    }
    sampleNote = footnoteFor({ sampleSize: stats.sampleSize })
  }
  const prevBelow = lastIdx > 0 && lastSma20 != null && bars[lastIdx - 1].close < (sma(bars, lastIdx - 1, 20) ?? -Infinity)
  const dailyNote = lastBar && lastSma20 != null
    ? (triggeredToday
        ? `SPY closed back above its 20-day average on ${dateLabel}, after closing below it the day before.`
        : lastBar.close < lastSma20
          ? `SPY closed below its 20-day average on ${dateLabel}, so there was no reclaim.`
          : prevBelow
            ? `SPY closed above its 20-day average on ${dateLabel}.`
            : `SPY stayed above its 20-day average on ${dateLabel}, so there was nothing to reclaim.`)
    : null

  return {
    setupId: 'value_reclaim_mean_reversion',
    evidenceClass: 'historical_observation',
    evidenceLabel: 'Measured on daily closing prices',
    studyPeriod: formatStudyPeriod(bars),
    statusHeadline,
    ruleSummary: 'Daily close crosses back above the 20-day simple moving average after closing below it.',
    alphaEngineModule: null,
    triggeredToday,
    todaySummary,
    dailyNote,
    dataThrough: lastBar?.date ?? null,
    historicalSummary,
    sampleNote,
    caveat: 'Past patterns do not guarantee future results.',
    stats: {
      ...stats,
      baselineAvg5dReturn: baseline.avg5dReturn,
      baselinePositive5dRate: baseline.positive5dRate,
      baselineAvgAbs5dMove: baseline.avgAbs5dMove
    }
  }
}

function analyzeBreakout(bars) {
  const buffer = 0.0025
  const minRangeExpansion = 1.15
  const minVolumeRatio = 1.2
  const upMatches = []
  const downMatches = []

  for (let i = 20; i < bars.length; i += 1) {
    let hi20 = -Infinity
    let lo20 = Infinity
    for (let j = i - 20; j < i; j += 1) {
      if (bars[j].high > hi20) hi20 = bars[j].high
      if (bars[j].low < lo20) lo20 = bars[j].low
    }
    const avgR = avgRange(bars, i, 20)
    const avgV = avgVolume(bars, i, 20)
    const rangeExp = avgR && avgR > 0 ? (bars[i].high - bars[i].low) / avgR : 1
    const volRatio = avgV && avgV > 0 ? bars[i].volume / avgV : 1
    if (rangeExp < minRangeExpansion || volRatio < minVolumeRatio) continue
    if (bars[i].close >= hi20 * (1 + buffer)) upMatches.push(i)
    else if (bars[i].close <= lo20 * (1 - buffer)) downMatches.push(i)
  }

  const lastIdx = bars.length - 1
  const lastBar = bars[lastIdx]
  const triggeredUp = upMatches.includes(lastIdx)
  const triggeredDown = downMatches.includes(lastIdx)
  const triggeredToday = triggeredUp || triggeredDown

  const allMatches = [...upMatches, ...downMatches].sort((a, b) => a - b)
  const stats = summarizeForward5d(bars, declusterIndices(allMatches.filter(i => i + 5 < bars.length)))
  const baseline = summarizeAll5d(bars, 20)

  const dateLabel = lastBar ? formatHumanDate(lastBar.date) : 'the latest session'
  const statusHeadline = lastBar
    ? (triggeredToday ? `Pattern observed on ${dateLabel}` : `Pattern not observed on ${dateLabel}`)
    : 'Daily history unavailable'

  let todaySummary = 'Not enough daily price history to check this pattern.'
  if (lastBar) {
    if (triggeredUp) todaySummary = `SPY broke above its 20-day high on ${dateLabel} with heavier volume and wider range.`
    else if (triggeredDown) todaySummary = `SPY broke below its 20-day low on ${dateLabel} with heavier volume and wider range.`
    else todaySummary = `SPY stayed inside its recent 20-day trading range on ${dateLabel}.`
  }

  const verdict = sizeVerdict('a breakout', stats, baseline)
  const historicalSummary = verdict ?? 'No qualifying 20-day breakouts occurred in this historical window.'
  const sampleNote = verdict
    ? footnoteFor({ sampleSize: stats.sampleSize, sizeOnly: true })
    : null
  const dailyNote = lastBar
    ? (triggeredUp
        ? `SPY closed above its 20-day high on ${dateLabel}, on heavier volume.`
        : triggeredDown
          ? `SPY closed below its 20-day low on ${dateLabel}, on heavier volume.`
          : `SPY closed inside its recent trading range on ${dateLabel}.`)
    : null

  return {
    setupId: 'range_breakout_squeeze',
    evidenceClass: 'historical_observation',
    evidenceLabel: 'Measured on daily closing prices',
    studyPeriod: formatStudyPeriod(bars),
    statusHeadline,
    ruleSummary: 'Close beyond the 20-day high or low with heavier volume and wider daily range.',
    alphaEngineModule: 'range_breakout_continuation',
    triggeredToday,
    todaySummary,
    dailyNote,
    dataThrough: lastBar?.date ?? null,
    historicalSummary,
    sampleNote,
    caveat: 'Small historical sample.',
    stats: {
      ...stripDirection(stats),
      baselineAvg5dReturn: null,
      baselinePositive5dRate: null,
      baselineAvgAbs5dMove: baseline.avgAbs5dMove
    }
  }
}

function analyzeVolatilityCompression(bars) {
  const rangePcts = bars.map(b => (b.high - b.low) / b.close)
  const avg5Series = rangePcts.map((_, idx) => {
    if (idx < 4) return null
    let s = 0
    for (let k = idx - 4; k <= idx; k += 1) s += rangePcts[k]
    return s / 5
  })

  const matches = []
  let lastPctRank = null
  for (let i = 64; i < bars.length; i += 1) {
    const curr = avg5Series[i]
    if (curr == null) continue
    const window = avg5Series.slice(i - 60, i).filter(v => v != null)
    if (window.length < 20) continue
    const rank = window.filter(v => v <= curr).length / window.length
    if (i === bars.length - 1) lastPctRank = rank
    if (rank <= 0.2) matches.push(i)
  }

  const lastIdx = bars.length - 1
  const lastBar = bars[lastIdx]
  const triggeredToday = matches.includes(lastIdx)
  const stats = summarizeForward5d(bars, declusterIndices(matches.filter(i => i + 5 < bars.length)))
  const baseline = summarizeForward5d(bars, bars.map((_, idx) => idx).filter(i => i >= 64 && i + 5 < bars.length))

  const statusHeadline = lastBar && lastPctRank != null
    ? (triggeredToday ? `Pattern observed on ${formatHumanDate(lastBar.date)}` : `Pattern not observed on ${formatHumanDate(lastBar.date)}`)
    : 'Daily history unavailable'

  const todaySummary = lastBar && lastPctRank != null
    ? (triggeredToday
        ? `Price swings narrowed into the quietest 20% of the past 60 days on ${formatHumanDate(lastBar.date)}.`
        : `Price swings on ${formatHumanDate(lastBar.date)} were within their normal recent range.`)
    : 'Not enough daily price history to check this pattern.'

  const verdict = sizeVerdict('a quiet stretch', stats, baseline)
  const historicalSummary = verdict ?? 'Not enough completed 5-day periods are available in this sample.'
  const sampleNote = verdict ? footnoteFor({ sampleSize: stats.sampleSize, sizeOnly: true }) : null
  const dailyNote = lastBar && lastPctRank != null
    ? (triggeredToday
        ? `Price swings narrowed into the quietest fifth of the past 60 sessions on ${formatHumanDate(lastBar.date)}.`
        : `Price swings stayed within their normal recent range on ${formatHumanDate(lastBar.date)}.`)
    : null

  return {
    setupId: 'volatility_compression_coil',
    evidenceClass: 'historical_observation',
    evidenceLabel: 'Measured on daily closing prices',
    studyPeriod: formatStudyPeriod(bars),
    statusHeadline,
    ruleSummary: '5-day average price swings fall into the quietest 20% of the past 60 sessions.',
    alphaEngineModule: 'vol_expansion_continuation / vol_crush_reversion',
    triggeredToday,
    todaySummary,
    dailyNote,
    dataThrough: lastBar?.date ?? null,
    historicalSummary,
    sampleNote,
    caveat: 'Measures how much prices moved afterward, not direction.',
    stats: {
      ...stripDirection(stats),
      baselineAvg5dReturn: null,
      baselinePositive5dRate: null,
      baselineAvgAbs5dMove: baseline.avgAbs5dMove
    }
  }
}

function intradayOnly(setupId, ruleSummary, limitation) {
  return {
    setupId,
    evidenceClass: 'educational_only',
    evidenceLabel: 'Educational example',
    statusHeadline: 'Not measured on daily closes',
    ruleSummary,
    alphaEngineModule: setupId === 'value_reclaim_mean_reversion' ? null : (setupId === 'liquidity_sweep_fade' ? 'vwap_reclaim (15m)' : null),
    triggeredToday: false,
    todaySummary: 'Identifying this pattern requires intraday price history.',
    historicalSummary: limitation,
    caveat: null,
    stats: null
  }
}

export function buildSetupResearchMap(rawBars, targetDate = null) {
  const bars = normalizeBars(rawBars, targetDate)
  const hasBars = bars.length >= 25

  const unavailable = (setupId, ruleSummary) => ({
    setupId,
    evidenceClass: 'unavailable',
    evidenceLabel: 'Daily bar history unavailable',
    ruleSummary,
    alphaEngineModule: null,
    triggeredToday: false,
    todaySummary: 'Stored daily bars were unavailable for this session.',
    historicalSummary: 'Historical occurrence counts require stored SPY daily bars.',
    caveat: 'No external market-data calls are made on page view.',
    stats: null
  })

  return {
    value_reclaim_mean_reversion: hasBars
      ? analyzeReclaim(bars)
      : unavailable('value_reclaim_mean_reversion', 'Daily close crosses back above the 20-day simple moving average.'),
    range_breakout_squeeze: hasBars
      ? analyzeBreakout(bars)
      : unavailable('range_breakout_squeeze', 'Close beyond 20-day high/low (±0.25% buffer) with range and volume expansion.'),
    volatility_compression_coil: bars.length >= 70
      ? analyzeVolatilityCompression(bars)
      : unavailable('volatility_compression_coil', '5-day average daily range in bottom 20% of trailing 60 sessions.'),
    liquidity_sweep_fade: intradayOnly(
      'liquidity_sweep_fade',
      'Price sweeps below a prior intraday level and reverses.',
      'Intraday sweeps and 5-minute reversals cannot be detected from daily closing bars alone.'
    ),
    failed_auction_reversal: intradayOnly(
      'failed_auction_reversal',
      'Price breaks above or below a prior level and fails back inside the range.',
      'Intraday failed breakouts cannot be verified without intraday bar history.'
    ),
    opening_balance_rotation: intradayOnly(
      'opening_balance_rotation',
      'Price range established during the opening hour of the cash session.',
      'Opening-hour range studies require 9:30–10:30 AM ET intraday bars not stored on this daily desk.'
    )
  }
}

/**
 * Deterministically evaluates which daily-bar setups were observed on each historical session date.
 */
export function evaluateSessionsDailySetups(rawBars, sessionDates = [], throughDate = null) {
  const bars = normalizeBars(rawBars, throughDate)
  const out = new Map()
  if (bars.length < 25 || !Array.isArray(sessionDates)) return out

  const byDate = new Map(bars.map((b, idx) => [b.date, idx]))
  const rangePcts = bars.map(b => (b.high - b.low) / b.close)
  const avg5Series = rangePcts.map((_, idx) => {
    if (idx < 4) return null
    let s = 0
    for (let k = idx - 4; k <= idx; k += 1) s += rangePcts[k]
    return s / 5
  })

  const INTRADAY = ['Bounce', 'Rejection', 'Opening Balance']
  const DAILY = ['Reclaim', 'Breakout', 'Volatility Compression']

  for (const session of sessionDates) {
    const idx = byDate.get(session)
    if (idx == null || idx < 20) {
      // Not enough stored history: nothing can be claimed either way.
      out.set(session, { observed: [], notObserved: [], notEvaluated: [...DAILY, ...INTRADAY], insufficientHistory: true })
      continue
    }
    const triggered = []

    const prevSma20 = sma(bars, idx - 1, 20)
    const currSma20 = sma(bars, idx, 20)
    if (prevSma20 != null && currSma20 != null && bars[idx - 1].close < prevSma20 && bars[idx].close >= currSma20) {
      triggered.push('Reclaim')
    }

    let hi20 = -Infinity
    let lo20 = Infinity
    for (let j = idx - 20; j < idx; j += 1) {
      if (bars[j].high > hi20) hi20 = bars[j].high
      if (bars[j].low < lo20) lo20 = bars[j].low
    }
    const avgR = avgRange(bars, idx, 20)
    const avgV = avgVolume(bars, idx, 20)
    const rangeExp = avgR && avgR > 0 ? (bars[idx].high - bars[idx].low) / avgR : 1
    const volRatio = avgV && avgV > 0 ? bars[idx].volume / avgV : 1
    if (rangeExp >= 1.15 && volRatio >= 1.2 && (bars[idx].close >= hi20 * 1.0025 || bars[idx].close <= lo20 * 0.9975)) {
      triggered.push('Breakout')
    }

    let compressionEvaluable = false
    if (idx >= 64 && avg5Series[idx] != null) {
      const window = avg5Series.slice(idx - 60, idx).filter(v => v != null)
      if (window.length >= 20) {
        compressionEvaluable = true
        const rank = window.filter(v => v <= avg5Series[idx]).length / window.length
        if (rank <= 0.2) triggered.push('Volatility Compression')
      }
    }

    const evaluatedDaily = compressionEvaluable ? DAILY : DAILY.filter(n => n !== 'Volatility Compression')
    out.set(session, {
      observed: triggered,
      notObserved: evaluatedDaily.filter(n => !triggered.includes(n)),
      notEvaluated: [...(compressionEvaluable ? [] : ['Volatility Compression']), ...INTRADAY],
      insufficientHistory: false
    })
  }
  return out
}
