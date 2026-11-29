/** A stored evidence string or reference, with no invented fields. */
export function evidenceLines(items) {
  return (Array.isArray(items) ? items : []).map(evidenceText).filter(Boolean)
}

export function evidenceText(item) {
  if (typeof item === 'string' && item.trim()) return item.trim()
  if (!item || typeof item !== 'object') return null
  const parts = [item.source || item.sourceId, item.sourceItemId || item.id, item.asOf || item.availableAt]
    .filter(value => typeof value === 'string' && value.trim())
  return parts.length ? parts.join(' · ') : null
}
