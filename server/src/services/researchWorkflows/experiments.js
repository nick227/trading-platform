/**
 * Commissioned research: agents propose bounded experiments to Alpha Engine's laboratory
 * (Antigravity, AE #81). TradeLoom checks the proposal against the lab's vocabulary so agents
 * get a clear refusal instead of a wasted run; Alpha Engine validates again, pre-registers the
 * spec (hash), forbids holdout, deduplicates and enforces quotas. Results arrive signed and are
 * recorded on the agent's ledger as experiment entries with their verdict.
 */
export const LAB_TARGETS = Object.freeze({
  range_5s: { h: 5, baseline: 'price_range_v2', label: '5-session price range calibration' },
  range_21s: { h: 21, baseline: 'price_range_v2', label: '21-session price range calibration' },
  range_63s: { h: 63, baseline: 'price_range_v2', label: '63-session price range calibration' },
  rank_5s: { h: 5, baseline: 'zero', label: '5-session cross-sectional ranking (direction)' },
  rank_21s: { h: 21, baseline: 'zero', label: '21-session cross-sectional ranking (direction)' },
  bigmove_5s: { h: 5, baseline: 'base_rate', label: 'probability of a large 5-session move' }
})
export const LAB_METHODS = Object.freeze(['scale', 'ridge', 'lightgbm', 'lightgbm_quantile', 'knn'])
/** pit_v4 per-stock features (stock lane). */
export const STOCK_COLUMNS = Object.freeze(['r1', 'r5', 'r21', 'r63', 'r126', 'mom_12_1', 'vol21', 'vol63', 'beta63', 'idio63', 'max21',
  'log_dv', 'dv_trend', 'gap21', 'range21', 'dist_high126', 'rsi14', 'z20'])
/** sandbox_v1 per-entity features plus market-wide inputs (macro lane). */
export const MACRO_COLUMNS = Object.freeze(['r1', 'r5', 'r21', 'r63', 'vol21', 'vol63', 'sigma_v2', 'beta63', 'idio63', 'dist_high126', 'z20', 'mac_VIXCLS'])
const FUNCTIONS = new Set(['lag', 'change', 'zscore', 'rank_within_day', 'sector_relative', 'log', 'sqrt', 'abs', 'coalesce', 'days_to'])
const CALENDARS = new Set(['opex', 'month_end', 'quarter_end'])

function checkExpression(expr, columns) {
  if (typeof expr !== 'string' || !expr.trim() || expr.length > 160) return 'empty or too long'
  if (/[^A-Za-z0-9_+\-*/()., ]/.test(expr)) return 'only columns, the listed functions, numbers and + - * / are allowed'
  for (const token of expr.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
    if (FUNCTIONS.has(token) || CALENDARS.has(token) || columns.includes(token)) continue
    return `unknown name "${token}"`
  }
  return null
}

const slug = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64)

/** Builds the lab request or returns { error } with a reason the agent can act on. */
export function buildExperimentRequest({ handle, proposal, ledgerRef }) {
  const p = proposal && typeof proposal === 'object' ? proposal : {}
  const target = LAB_TARGETS[p.target]
  if (!target) return { error: `target must be one of ${Object.keys(LAB_TARGETS).join(', ')}` }
  const method = LAB_METHODS.includes(p.method) ? p.method : 'ridge'
  const inputs = (Array.isArray(p.inputs) ? p.inputs : []).map(x => String(x).trim()).filter(Boolean).slice(0, 6)
  if (!inputs.length) return { error: 'an experiment needs 1-6 input expressions' }
  const macro = inputs.some(x => /\b(mac|mkt|xa)_/.test(x))
  const columns = macro ? MACRO_COLUMNS : STOCK_COLUMNS
  for (const x of inputs) {
    const why = checkExpression(x, columns)
    if (why) return { error: `input "${x}": ${why}` }
  }
  const hypothesis = String(p.hypothesis ?? '').trim()
  if (hypothesis.length < 10 || hypothesis.length > 500) return { error: 'hypothesis must be 10-500 characters' }
  const family = slug(p.family) || slug(`${handle}_${p.target}`)
  if (family.length < 2) return { error: 'family must be a short slug' }
  return {
    request: {
      requested_by_agent: handle, ledger_question_ref: ledgerRef ?? null, hypothesis, family,
      dataset: macro ? 'sandbox_v1' : 'pit_v4', lane: macro ? 'macro' : 'stock',
      target: p.target, method, baseline: target.baseline, horizon: target.h, inputs, params: {}
    }
  }
}

/** The vocabulary shown to agents, so proposals are valid by construction. */
export function labCatalogText() {
  return [
    `Targets: ${Object.entries(LAB_TARGETS).map(([k, v]) => `${k} (${v.label})`).join('; ')}.`,
    `Methods: ${LAB_METHODS.join(', ')} (default ridge).`,
    `Stock-lane columns: ${STOCK_COLUMNS.join(', ')}.`,
    `Macro-lane columns (any mac_ input moves the experiment to the macro sandbox): ${MACRO_COLUMNS.join(', ')}.`,
    'Functions (all look backward only): lag(x,k), change(x,k), zscore(x,window), rank_within_day(x), sector_relative(x), log, sqrt, abs, coalesce(x,y), days_to(opex|month_end|quarter_end).',
    'Stage is always "screen"; the holdout period is never used. Results take time: they arrive in a later session.'
  ].join('\n')
}

/** Ledger status for a lab request status. */
export const LAB_STATUS = Object.freeze({ queued: 'queued', running: 'running', published: 'published', failed: 'failed', cancelled: 'cancelled' })
