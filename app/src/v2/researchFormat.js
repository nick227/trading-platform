// Plain-English formatting and grouping helpers for CadenceDesk Explore.
// Translates internal API identifiers and research contract enums into approachable language
// without altering or inventing underlying statistical values.

const STRENGTH_LABELS = {
  strong: 'Strong',
  moderate: 'Moderate',
  weak: 'Weak',
  none: 'No clear relationship',
}

const RELIABILITY_LABELS = {
  supported: 'Historically supported',
  not_supported: 'Not statistically supported',
  insufficient_sample: 'Not enough data',
  exploratory: 'Exploratory',
}

const PHASE_LABELS = {
  queued: 'Waiting to start',
  running: 'Research in progress',
  load: 'Loading historical data',
  align: 'Aligning dates',
  correlate: 'Measuring relationship',
  pair: 'Comparing data series',
  multiple_testing: 'Statistical validation',
  validate: 'Checking reliability',
  write: 'Preparing result',
  cancelled: 'Cancelled',
}

const FREQUENCY_LABELS = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Annual',
  irregular: 'Irregular',
}

const EXAMPLE_QUESTIONS = {
  wti_xle_v2: 'Do crude oil prices and energy stocks move together?',
  wti_brent_v1: 'How closely do US and global oil prices track each other?',
  spy_unrate_v1: 'Does the stock market move with the unemployment rate?',
  unrate_icsa_v1: 'Do jobless claims move with the unemployment rate?',
}

const TRANSFORM_LABELS = {
  pct_change: 'percentage change',
  rate_pp: 'percentage-point change',
  rate_bp: 'basis-point change',
  diff: 'period change',
  count_change: 'count change',
  level: 'recorded level',
}

const AVAILABILITY_LABELS = {
  pit_validated: 'Historical availability verified',
  point_in_time: 'Historical availability verified',
  declared: 'Historical availability verified',
  realtime_start: 'Historical availability verified',
  session_close: 'Historical availability verified',
  sec_filed: 'Historical availability verified',
  descriptive_only: 'Historical release timing unverified',
  unknown: 'Historical release timing unverified',
}

export function formatExampleQuestion(example) {
  if (!example) return ''
  return EXAMPLE_QUESTIONS[example.id] ?? example.title ?? example.id ?? ''
}

export function formatTransformLabel(transform) {
  if (!transform) return null
  const key = String(transform).toLowerCase()
  return TRANSFORM_LABELS[key] ?? key.replace(/_/g, ' ')
}

export function formatTransformedValue(value, transform) {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const n = Number(value)
  const key = String(transform ?? '').toLowerCase()
  if (key === 'pct_change') {
    const pct = n * 100
    if (Math.abs(pct) < 1e-9) return '0%'
    const formatted = Math.abs(pct) >= 10
      ? pct.toLocaleString('en-US', { maximumFractionDigits: 1 })
      : pct.toLocaleString('en-US', { maximumFractionDigits: 2 })
    return `${formatted}%`
  }
  if (key === 'rate_pp') return `${formatValue(n)} pp`
  if (key === 'rate_bp') return `${formatValue(n)} bp`
  return formatValue(n)
}

export function datasetDisplayName(row) {
  if (!row) return ''
  if (typeof row === 'string') {
    const cleaned = row.replace(/^(alfred|etf|user|fred|series):/i, '').replace(/[_-]+/g, ' ').trim()
    return cleaned || row
  }
  const explicit = row.name || row.title
  if (explicit && String(explicit).trim()) return String(explicit).trim()
  const raw = String(row.dataset_id ?? '')
  const cleaned = raw.replace(/^(alfred|etf|user|fred|series):/i, '').replace(/[_-]+/g, ' ').trim()
  return cleaned || raw
}

export function slugifyDatasetName(title) {
  const base = String(title ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!base) return 'personal_data'
  const prefixed = /^[a-z]/.test(base) ? base : `d_${base}`
  return prefixed.slice(0, 48).replace(/_+$/, '') || 'personal_data'
}

export function formatStrength(strength) {
  return STRENGTH_LABELS[String(strength ?? '').toLowerCase()] ?? 'No clear relationship'
}

export function formatReliability(status) {
  const key = String(status ?? '').toLowerCase()
  return RELIABILITY_LABELS[key] ?? (status ? String(status).replace(/_/g, ' ') : 'Unverified')
}

export function reliabilityTone(status) {
  const key = String(status ?? '').toLowerCase()
  if (key === 'supported') return 'supported'
  if (key === 'not_supported' || key === 'insufficient_sample') return 'unsupported'
  return 'neutral'
}

export function formatDirection(direction, lag) {
  const raw = String(direction ?? '').toLowerCase().trim()
  if (!raw || raw === 'unclear') return 'No clear direction'
  const hasLag = Number(lag) > 0 || raw.includes('leads')
  const core = raw.replace(/^.*leads.*?;\s*/, '')
  let label = 'No clear direction'
  if (core.includes('together')) label = 'Moved together'
  else if (core.includes('opposite')) label = 'Moved oppositely'
  else if (core.includes('higher')) label = 'Higher than baseline'
  else if (core.includes('lower')) label = 'Lower than baseline'
  else label = direction
  return hasLag ? `${label} (time delay)` : label
}

export function niceTicks(rawMin, rawMax, targetCount = 3) {
  let min = Number(rawMin)
  let max = Number(rawMax)
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1, [0, 0.5, 1]]
  if (min === max) {
    const pad = Math.abs(min) > 0 ? Math.abs(min) * 0.2 : 1
    min -= pad
    max += pad
  }
  const span = max - min
  const roughStep = span / Math.max(1, targetCount)
  const magnitude = 10 ** Math.floor(Math.log10(roughStep))
  const norm = roughStep / magnitude
  let niceFactor = 1
  if (norm <= 1) niceFactor = 1
  else if (norm <= 2) niceFactor = 2
  else if (norm <= 2.5) niceFactor = 2.5
  else if (norm <= 5) niceFactor = 5
  else niceFactor = 10
  const step = niceFactor * magnitude
  const domainMin = Math.floor(min / step) * step
  const domainMax = Math.ceil(max / step) * step
  const ticks = []
  const count = Math.round((domainMax - domainMin) / step)
  for (let i = 0; i <= count; i += 1) {
    const val = domainMin + i * step
    // Avoid floating-point noise like -0 or 0.30000000000000004
    const cleaned = Math.abs(val) < step * 1e-9 ? 0 : Number(val.toPrecision(10))
    ticks.push(cleaned)
  }
  return [domainMin, domainMax, ticks]
}

export function formatPhase(phase) {
  const key = String(phase ?? '').toLowerCase()
  return PHASE_LABELS[key] ?? 'Research in progress'
}

export function formatFrequency(frequency) {
  if (!frequency) return null
  const key = String(frequency).toLowerCase()
  return FREQUENCY_LABELS[key] ?? (key.charAt(0).toUpperCase() + key.slice(1))
}

export function formatAvailability(knowable) {
  if (knowable === true) return 'Historical availability verified'
  if (knowable === false) return 'Historical release timing unverified'
  if (!knowable) return null
  const text = String(knowable).trim()
  const key = text.toLowerCase()
  if (AVAILABILITY_LABELS[key]) return AVAILABILITY_LABELS[key]
  if (key.startsWith('published ')) return 'Historical availability verified'
  if (key.includes('forward-only') || key.includes('no history')) return 'Collected forward-only'
  return null
}

export function formatDateShort(isoDate) {
  if (!isoDate) return '—'
  const text = String(isoDate).slice(0, 10)
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return text
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const monthIdx = Number(match[2]) - 1
  return `${months[monthIdx] ?? match[2]} ${Number(match[3])}, ${match[1]}`
}

export function formatDateRange(start, end) {
  if (!start && !end) return null
  if (start && end) return `${String(start).slice(0, 4)}–${String(end).slice(0, 4)}`
  return String(start || end).slice(0, 4)
}

export function formatValue(value) {
  if (value == null || Number.isNaN(Number(value))) return '—'
  const n = Number(value)
  const abs = Math.abs(n)
  if (abs >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 1 })
  if (abs >= 10) return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (abs >= 0.1) return n.toLocaleString('en-US', { maximumFractionDigits: 3 })
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 })
}

export function formatCount(n) {
  if (n == null || Number.isNaN(Number(n))) return '—'
  return Number(n).toLocaleString('en-US')
}

function rowRankTuple(row) {
  const supported = row?.validation_status === 'supported' ? 0 : 1
  const lagZero = Number(row?.lag ?? 0) === 0 ? 0 : 1
  const absR = Math.abs(Number(row?.relationship_strength ?? row?.effect ?? 0))
  return [supported, lagZero, -absR]
}

function compareRankTuples(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

export function pickPrimaryComparison(relationships = []) {
  const list = Array.isArray(relationships) ? relationships.filter(Boolean) : []
  if (list.length === 0) return null
  const sorted = [...list].sort((a, b) => compareRankTuples(rowRankTuple(a), rowRankTuple(b)))
  return sorted[0]
}

export function summarizeReliability(relationships = [], primary = null) {
  const list = Array.isArray(relationships) ? relationships.filter(Boolean) : []
  const total = list.length
  const chosen = primary ?? pickPrimaryComparison(list)
  if (total === 0) {
    return { label: formatReliability(chosen?.validation_status), tone: reliabilityTone(chosen?.validation_status), detail: null }
  }
  const supportedTotal = list.filter((r) => r.validation_status === 'supported').length
  const primaryLag = Number(chosen?.lag ?? 0)
  const sameLag = list.filter((r) => Number(r.lag ?? 0) === primaryLag)
  const supportedAtLag = sameLag.filter((r) => r.validation_status === 'supported').length
  if (sameLag.length > 0 && supportedAtLag === sameLag.length) {
    return {
      label: 'Historically supported',
      tone: 'supported',
      detail: total > 1 ? `${supportedTotal} of ${total} checks supported` : null,
    }
  }
  if (supportedTotal > 0) {
    return {
      label: 'Mixed results',
      tone: 'mixed',
      detail: `${supportedTotal} of ${total} checks supported`,
    }
  }
  if (chosen?.validation_status === 'insufficient_sample') {
    return { label: 'Not enough data', tone: 'unsupported', detail: null }
  }
  if (chosen?.validation_status === 'exploratory') {
    return { label: 'Exploratory', tone: 'neutral', detail: null }
  }
  return {
    label: 'Not statistically supported',
    tone: 'unsupported',
    detail: total > 1 ? `0 of ${total} checks supported` : null,
  }
}

export function groupDiscoveryRelationships(relationships = []) {
  const list = Array.isArray(relationships) ? relationships.filter(Boolean) : []
  const byDataset = new Map()
  for (const row of list) {
    const key = row.right_dataset_id || row.right_name
    if (!key) continue
    const existing = byDataset.get(key)
    if (!existing) {
      byDataset.set(key, { key, datasetId: row.right_dataset_id, primary: row, rows: [row] })
      continue
    }
    existing.rows.push(row)
    if (compareRankTuples(rowRankTuple(row), rowRankTuple(existing.primary)) < 0) {
      existing.primary = row
    }
  }
  return Array.from(byDataset.values())
    .map((group) => ({
      datasetId: group.datasetId || group.key,
      name: group.primary.right_name || datasetDisplayName(group.datasetId || group.key),
      primary: group.primary,
      rows: group.rows,
      testCount: group.rows.length,
      reliability: summarizeReliability(group.rows, group.primary),
    }))
    .sort((a, b) => compareRankTuples(rowRankTuple(a.primary), rowRankTuple(b.primary)))
}

export function titleFromFilename(filename) {
  const base = String(filename ?? '')
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!base) return 'Personal data'
  return base.charAt(0).toUpperCase() + base.slice(1)
}
