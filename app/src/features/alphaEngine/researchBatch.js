export function latestBatch(rows, following, followingPending) {
  if (!rows?.length) return null
  const stamp = rows[0].timestamp
  const batch = rows.filter((row) => row.timestamp === stamp)
  if (batch.length < rows.length) return batch
  if (rows.length < 100) return batch
  if (followingPending) return null
  if (following?.timestamp === stamp) return null
  return batch
}

export function predictionGroups(rows) {
  const groups = new Map()
  for (const row of rows ?? []) {
    const strategy = row.strategy_id || row.strategy
    if (!strategy) continue
    const group = groups.get(strategy) || { strategy, count: 0, directions: {} }
    group.count += 1
    const direction = String(row.prediction || row.direction || '').toLowerCase()
    if (direction) group.directions[direction] = (group.directions[direction] || 0) + 1
    groups.set(strategy, group)
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.strategy.localeCompare(b.strategy))
}

export function advantagePoints(precision, baseline) {
  const gap = Number(precision) - Number(baseline)
  return Number.isFinite(gap) ? gap * 100 : null
}

function mean(values) {
  const nums = values.filter((value) => Number.isFinite(Number(value))).map(Number)
  if (!nums.length) return null
  return nums.reduce((sum, value) => sum + value, 0) / nums.length
}

export function forecastSummary(rows) {
  const scored = (rows ?? []).filter((row) => Number.isFinite(Number(row.total_return_pred)) && Number.isFinite(Number(row.total_return_actual)))
  if (!scored.length) return null
  const matched = scored.filter((row) => {
    const predicted = Number(row.total_return_pred)
    const actual = Number(row.total_return_actual)
    return predicted !== 0 && Math.sign(predicted) === Math.sign(actual)
  }).length
  return {
    count: scored.length,
    matched,
    meanError: mean(scored.map((row) => Math.abs(Number(row.total_return_pred) - Number(row.total_return_actual)))),
    meanPredicted: mean(scored.map((row) => row.total_return_pred)),
    meanActual: mean(scored.map((row) => row.total_return_actual)),
  }
}

export function performanceSummary(rows) {
  const scored = (rows ?? []).filter((row) => Number.isFinite(Number(row.accuracy)) && Number.isFinite(Number(row.avg_return)))
  if (!scored.length) return null
  return {
    count: scored.length,
    meanAccuracy: mean(scored.map((row) => row.accuracy)),
    meanReturn: mean(scored.map((row) => row.avg_return)),
  }
}

export function statusTally(rows) {
  const tally = {}
  for (const row of rows ?? []) {
    const status = row.dataset_status || 'unreported'
    tally[status] = (tally[status] || 0) + 1
  }
  return tally
}
