/**
 * Which Alpha Engine price-range horizons users may see.
 *
 * Only the 5-session band is shown. The 21-session band was withdrawn on 2026-12-27: its backtest
 * coverage is 74.6% against an 80% target (status `too_narrow`). Alpha Engine keeps computing it for
 * research; it must not reach a user, an analyst's evidence or a graded check until it passes the
 * promotion rule in alpha-engine docs/contracts/OUTPUTS.md §5 and the owner approves.
 */
export const USER_FACING_RANGE_HORIZONS = Object.freeze(['5'])

const allowed = (h) => USER_FACING_RANGE_HORIZONS.includes(String(h))

/** A horizons map of range bands ({ '5': { lower80, upper80, … }, '21': … }). */
const isRangeHorizons = (v) => v && typeof v === 'object' && !Array.isArray(v)
  && Object.entries(v).some(([k, x]) => /^\d+$/.test(k) && x && typeof x === 'object' && ('lower80' in x || 'upper80' in x))

/** A calibration or forecast row for one range horizon. */
const rangeHorizonOf = (row) => row && typeof row === 'object'
  ? (row.horizon_sessions ?? row.horizonSessions ?? null)
  : null
const isRangeRow = (row) => rangeHorizonOf(row) != null
  && ('coverage80' in row || 'lower80' in row || 'upper80' in row || 'coverage50' in row)

/**
 * A copy of `value` without withdrawn range horizons, at any depth. Other "horizons" maps (base rates,
 * horizon studies) carry no range bounds and are left as they are.
 */
export function stripWithdrawnRanges(value, depth = 0) {
  if (depth > 12 || value == null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    return value.filter((row) => !isRangeRow(row) || allowed(rangeHorizonOf(row))).map((x) => stripWithdrawnRanges(x, depth + 1))
  }
  if (isRangeHorizons(value)) {
    return Object.fromEntries(Object.entries(value).filter(([k]) => !/^\d+$/.test(k) || allowed(k))
      .map(([k, x]) => [k, stripWithdrawnRanges(x, depth + 1)]))
  }
  const out = {}
  for (const [k, x] of Object.entries(value)) out[k] = stripWithdrawnRanges(x, depth + 1)
  return out
}
