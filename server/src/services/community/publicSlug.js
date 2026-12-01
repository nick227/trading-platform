/** Stable public slug. Apostrophes drop so "Julian's Buy List" is julians-buy-list. */
export function publicSlug(name, fallback = 'item') {
  const slug = String(name || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
  return slug || fallback
}
