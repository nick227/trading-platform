import { money } from '../../ui/format'

export function transformHistory(data) {
  const points = Array.isArray(data?.points) ? data.points : Array.isArray(data) ? data : []
  return points.map(point => {
    const dt = new Date(point.t ?? point.date)
    const close = point.c ?? point.close ?? 0
    return {
      ts: Number.isFinite(dt.getTime()) ? dt.getTime() : null,
      date: Number.isFinite(dt.getTime()) ? dt.toISOString().split('T')[0] : null,
      open: point.o ?? point.open ?? close,
      high: point.h ?? point.high ?? close,
      low: point.l ?? point.low ?? close,
      close,
      volume: point.v ?? point.volume ?? 0,
      price: close
    }
  }).filter(point => point.ts != null)
}

export function computeRange(points) {
  let min = Infinity
  let max = -Infinity
  for (const point of points) {
    if (Number.isFinite(point.low) && point.low < min) min = point.low
    if (Number.isFinite(point.high) && point.high > max) max = point.high
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 0, range: 0 }
  return { min, max, range: max - min }
}

export function compactMoney(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  const abs = Math.abs(num)
  const sign = num < 0 ? '-' : ''
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(1).replace(/\.0$/, '')}t`
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(1).replace(/\.0$/, '')}b`
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1).replace(/\.0$/, '')}m`
  return money(num)
}

export function readRecommendation(recommendation) {
  const rec = recommendation?.recommendation ?? recommendation ?? null
  if (!rec || typeof rec !== 'object') return null
  const raw = Number(rec.confidence)
  const confidence = !Number.isFinite(raw) ? null : raw <= 1 ? Math.round(raw * 100) : raw <= 100 ? Math.round(raw) : null
  const thesis = Array.isArray(rec.explanations) ? rec.explanations : Array.isArray(rec.thesis) ? rec.thesis : typeof rec.thesis === 'string' ? [rec.thesis] : []
  return { action: rec.action || null, confidence, thesis: thesis.filter(Boolean).slice(0, 3) }
}

export function holdingFor(valuation, symbol) {
  const positions = valuation?.positions || valuation?.data?.positions || []
  return positions.find(position => String(position.symbol || '').toUpperCase() === symbol) || null
}
