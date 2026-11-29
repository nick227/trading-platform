export function sessionsOf(horizon) {
  const match = String(horizon ?? '').match(/^(\d+)/)
  return match ? Number(match[1]) : null
}

export function withRanges(rows, ranges) {
  const map = new Map((ranges ?? []).map((row) => [`${row.ticker}|${row.horizon_sessions}`, row]))
  return (rows ?? []).map((row) => {
    const range = map.get(`${row.ticker}|${sessionsOf(row.horizon)}`)
    if (!range) return row
    return { ...row, range_low: range.lower80, range_median: range.median, range_high: range.upper80 }
  })
}

export function sortRows(rows, sort) {
  const copy = [...(rows ?? [])]
  copy.sort((left, right) => {
    const a = left[sort.key]
    const b = right[sort.key]
    const an = Number(a)
    const bn = Number(b)
    const compared = Number.isFinite(an) && Number.isFinite(bn) ? an - bn : String(a ?? '').localeCompare(String(b ?? ''))
    return sort.dir === 'asc' ? compared : -compared
  })
  return copy
}
