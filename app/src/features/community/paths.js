/** One place for public profile, list, and program URLs. */

export const LEGACY_PROFILE_HANDLES = Object.freeze({
  'trend-hold': 'evelyn',
  'buy-with-a-stop': 'marcus',
  'momentum-ai': 'julian',
  'price-trigger': 'claire',
  'rise-and-exit': 'adrian',
  'stock-trader-ai': 'maya',
  'alpha-research-follower': 'victor',
  'scheduled-buy': 'eleanor'
})

export function canonicalHandle(handle) {
  const cleaned = String(handle || '').trim().replace(/^@/, '').toLowerCase()
  return LEGACY_PROFILE_HANDLES[cleaned] || cleaned
}

export function profilePath(handle) {
  return `/u/${encodeURIComponent(canonicalHandle(handle))}`
}

export function listPath(list) {
  if (list?.authorHandle && list?.slug) return `${profilePath(list.authorHandle)}/lists/${encodeURIComponent(list.slug)}`
  if (list?.slug) return `/lists/${encodeURIComponent(list.slug)}`
  return `/lists/${encodeURIComponent(list?.id || '')}`
}

export function programPath(handle, slug) {
  return `${profilePath(handle)}/programs/${encodeURIComponent(slug)}`
}
