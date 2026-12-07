import { price } from './copy.js'

function latestBar(chart) {
  return chart?.bars?.find(bar => bar.isBarUnderReview) ?? chart?.bars?.at(-1) ?? null
}

function pts(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  const abs = Math.abs(n)
  const text = abs.toLocaleString('en-US', { maximumFractionDigits: 1, minimumFractionDigits: Number.isInteger(abs) ? 0 : 1 })
  if (n > 0) return `+${text}`
  if (n < 0) return `-${text}`
  return text
}

const VOL_POSTURE = {
  positive_gamma: 'positive-gamma',
  negative_gamma: 'negative-gamma',
  neutral: 'neutral'
}

/** Live strip items from the latest bar vs locked zone, volume floor, and stop. */
export function setupReadiness(snapshot) {
  const bar = latestBar(snapshot.chart)
  const zoneLow = snapshot.chart?.lockedZone?.low
  const zoneHigh = snapshot.chart?.lockedZone?.high
  const stop = snapshot.chart?.hardInvalidation
  const floor = snapshot.guardrails?.minFiveMinVolume
  const close = bar?.close
  const volume = bar?.volume

  let zone = { label: 'Zone proximity', value: 'No bar yet' }
  if (Number.isFinite(close) && Number.isFinite(zoneLow) && Number.isFinite(zoneHigh)) {
    if (close >= zoneLow && close <= zoneHigh) zone = { label: 'Zone proximity', value: 'Inside entry zone' }
    else if (close > zoneHigh) zone = { label: 'Zone proximity', value: `${pts(close - zoneHigh).replace('+', '')} pts above entry zone` }
    else zone = { label: 'Zone proximity', value: `${pts(zoneLow - close).replace('+', '')} pts below entry zone` }
  }

  let volumeCheck = { label: 'Volume check', value: 'No bar yet' }
  if (Number.isFinite(volume) && Number.isFinite(floor)) {
    const mark = volume >= floor ? '✓' : '✗'
    volumeCheck = { label: 'Volume check', value: `${price(volume)} / ${price(floor)} min ${mark}` }
  }

  let stopBuffer = { label: 'Stop buffer', value: 'No bar yet' }
  if (Number.isFinite(close) && Number.isFinite(stop)) {
    const gap = close - stop
    stopBuffer = {
      label: 'Stop buffer',
      value: gap >= 0
        ? `${pts(gap).replace('+', '')} pts above stop (${price(stop)})`
        : `${pts(Math.abs(gap)).replace('+', '')} pts below stop (${price(stop)})`
    }
  }

  return [zone, volumeCheck, stopBuffer]
}

/** Reward to yesterday mid vs risk to stop, measured from the entry-zone low. */
export function payoffGeometry(chart) {
  const from = chart?.lockedZone?.low
  const mid = chart?.valueArea?.poc
  const stop = chart?.hardInvalidation
  if (![from, mid, stop].every(Number.isFinite)) return '—'
  return `${pts(mid - from)} pts to mid / ${pts(stop - from)} pts to stop`
}

/** Matter-of-fact attribution lines for the Morning Plan card. */
export function dataSources(snapshot) {
  const chart = snapshot.chart
  const bar = latestBar(chart)
  const floor = snapshot.guardrails?.minFiveMinVolume
  const volState = VOL_POSTURE[snapshot.context?.volatilityState] ?? snapshot.context?.volatilityState ?? 'unspecified'
  const flip = chart?.gammaLevels?.gammaFlip
  const lines = [
    {
      label: 'Prior session profile',
      text: `Yesterday’s range is ${price(chart.valueArea.val)}–${price(chart.valueArea.vah)} (LOW–HIGH) with midpoint ${price(chart.valueArea.poc)} (MID) from the stored session profile.`
    }
  ]
  if (Number.isFinite(bar?.volume) && Number.isFinite(floor)) {
    lines.push({
      label: 'Bar volume',
      text: `Latest 5-minute bar volume is ${price(bar.volume)} against a minimum floor of ${price(floor)}.`
    })
  } else {
    lines.push({
      label: 'Bar volume',
      text: `Minimum 5-minute volume floor is ${price(floor)}. No latest bar volume is on the snapshot yet.`
    })
  }
  const gammaBit = Number.isFinite(flip)
    ? ` Gamma flip on the session estimate is ${price(flip)} (${chart.gammaLevels?.badge ?? 'naive'}).`
    : ''
  const aeBit = snapshot.context?.overnightRegime
    ? ` Overnight Alpha Engine regime on file: ${snapshot.context.overnightRegime}.`
    : ' No overnight Alpha Engine regime snapshot is attached to this session.'
  lines.push({
    label: 'Volatility / gamma estimate',
    text: `Stored session volatility posture is ${volState}.${gammaBit}${aeBit}`
  })
  return lines
}
