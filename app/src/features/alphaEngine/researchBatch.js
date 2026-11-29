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
  const counts = new Map()
  for (const row of rows ?? []) {
    const strategy = row.strategy_id || row.strategy
    if (!strategy) continue
    counts.set(strategy, (counts.get(strategy) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([strategy, count]) => ({ strategy, count }))
    .sort((a, b) => b.count - a.count || a.strategy.localeCompare(b.strategy))
}
