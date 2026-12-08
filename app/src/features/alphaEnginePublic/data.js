/**
 * Live data loaders for /alpha-engine scientific research surfaces.
 * Never returns placeholder numbers; failed sections hide cleanly or surface unavailability.
 */
import { get } from '../../api/client'

export const VERDICT = { shipped: 'Shipped', passed: 'Passed', did_not_help: "Didn't help", testing: 'Still testing' }
/** The public page's three chips. */
export const CHIP = { shipped: 'passed', passed: 'passed', did_not_help: 'failed', testing: 'testing' }

export const loadAccuracy = () => get('/alpha-engine/public/accuracy')
export const loadEvidence = () => get('/alpha-engine/public/evidence')
/** Live methods from Alpha Engine's output inventory (Validation; replaces the static potions list). */
export const loadMethods = () => get('/alpha-engine/public/methods')

export const loadOverview = () => get('/alpha-engine/public/overview')
export const loadPipeline = () => get('/alpha-engine/public/pipeline')
export const loadEvaluation = () => get('/alpha-engine/public/evaluation')
export const loadRefreshStatus = () => get('/alpha-engine/public/refresh-status')
export const loadSyntheses = () => get('/alpha-engine/public/syntheses')
export const loadSynthesis = (id) => get(`/alpha-engine/public/syntheses/${encodeURIComponent(String(id))}`)
export const loadStocks = () => get('/alpha-engine/public/stocks')
export const loadStockDossier = (ticker) => get(`/alpha-engine/public/stocks/${encodeURIComponent(String(ticker).toUpperCase())}/dossier`)

export const loadIndustries = (params = {}) => {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') qs.set(k, String(v))
  }
  const s = qs.toString()
  return get(`/alpha-engine/public/industries${s ? `?${s}` : ''}`)
}

export const loadContradictions = (params = {}) => {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') qs.set(k, String(v))
  }
  const s = qs.toString()
  return get(`/alpha-engine/public/contradictions${s ? `?${s}` : ''}`)
}

const HORIZON_PLAIN = {
  1: '1 day',
  5: '1 week',
  21: '1 month',
  63: '3 months',
  126: '6 months',
  252: '1 year',
}

export function formatHorizonPlain(sessions) {
  const n = Number(sessions)
  return HORIZON_PLAIN[n] ?? `${n} days`
}

export const loadLibrary = (params = {}) => {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') qs.set(k, String(v))
  }
  const s = qs.toString()
  return get(`/alpha-engine/public/library${s ? `?${s}` : ''}`)
}

export const loadRecord = (id) => get(`/alpha-engine/public/records/${encodeURIComponent(String(id))}`)

export const loadAnalogs = ({ mode = 'macro', symbol = 'SPY', horizon = 21, topK = 15 } = {}) => {
  const qs = new URLSearchParams({ mode, symbol, horizon: String(horizon), top_k: String(topK) })
  return get(`/alpha-engine/public/analogs?${qs.toString()}`)
}

export const loadHorizons = (params = {}) => {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') qs.set(k, String(v))
  }
  const s = qs.toString()
  return get(`/alpha-engine/public/horizons${s ? `?${s}` : ''}`)
}

export const loadFundamentals = (ticker = null) =>
  get(`/alpha-engine/public/fundamentals${ticker ? `?ticker=${encodeURIComponent(String(ticker).toUpperCase())}` : ''}`)

export const loadMacro = (params = {}) => {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') qs.set(k, String(v))
  }
  const s = qs.toString()
  return get(`/alpha-engine/public/macro${s ? `?${s}` : ''}`)
}

export const loadGraph = (params = {}) => {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') qs.set(k, String(v))
  }
  const s = qs.toString()
  return get(`/alpha-engine/public/graph${s ? `?${s}` : ''}`)
}

/** Canonical public status vocabulary used consistently across Alpha Engine tabs & dossiers. */
export const STATUS_LABELS = {
  supported: 'Supported',
  pass: 'Supported',
  unsupported: 'Did not hold',
  not_supported: 'Did not hold',
  closed: 'Did not hold',
  failed: 'Did not hold',
  cancelled: 'Did not hold',
  inconclusive: 'Inconclusive',
  experimental: 'Inconclusive',
  open: 'Inconclusive',
  mixed: 'Inconclusive',
  tentative: 'Inconclusive',
  insufficient_sample: 'Inconclusive',
  regime_explained: 'Inconclusive',
  sample_limited: 'Inconclusive',
  unresolved: 'Inconclusive',
  contradiction: 'Disagreement',
  synthesis: 'Synthesis',
  published: 'Synthesis',
  calibration: 'Measured',
  measured: 'Measured',
  queued: 'In progress',
  running: 'In progress',
}

export function statusLabel(raw, fallback = 'Inconclusive') {
  const key = String(raw ?? '').trim().toLowerCase()
  return STATUS_LABELS[key] ?? (raw ? String(raw).replace(/_/g, ' ') : fallback)
}

export function humanizeRecordId(id) {
  const raw = String(id ?? '')
  const body = raw.includes(':') ? raw.split(':').slice(1).join(' ') : raw
  return body
    .replace(/[:_]+/g, ' ')
    .replace(/\bgt(\d+)\b/gi, '>$1')
    .replace(/\blt(\d+)\b/gi, '<$1')
    .trim()
}

/** Sanitize engine labels/descriptions against judgement-adjective words prohibited in public copy. */
export function cleanScientificCopy(text) {
  return String(text ?? '')
    .replace(/\bcalm\b/gi, 'quiet')
    .replace(/\belevated\b/gi, 'higher')
    .replace(/\bstressed\b/gi, 'high-volatility')
    .replace(/\bquiet day\b/gi, 'low-volatility day')
}
