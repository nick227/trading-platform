/**
 * Plain language at render time. AI-written research prose sometimes carries machine
 * tokens ("risk_off", "trend_confirmation") and unrounded numbers ("21.670000076293945").
 * Only prose is touched: a string with whitespace. Single tokens are identifiers and codes
 * that logic depends on, so they pass through unchanged.
 */
const SNAKE = /\b[a-z]+(?:_[a-z]+)+\b/g
const LONG_DECIMAL = /\b(\d+\.\d{2})\d{3,}\b/g

export function plainText(value) {
  if (typeof value !== 'string' || !/\s/.test(value)) return value
  return value
    .replace(SNAKE, token => token.replace(/_/g, token.startsWith('risk_') ? '-' : ' '))
    .replace(LONG_DECIMAL, '$1')
}

/** Applies plainText to every prose string in a JSON payload, leaving keys and codes alone. */
export function plainProse(data) {
  if (typeof data === 'string') return plainText(data)
  if (Array.isArray(data)) return data.map(plainProse)
  if (data && typeof data === 'object') {
    const out = {}
    for (const [key, value] of Object.entries(data)) out[key] = plainProse(value)
    return out
  }
  return data
}

/** Research and profile endpoints carry analyst prose. Alpha Engine's own API is presented by its maintainer. */
export const PROSE_PATHS = /^\/public\/(research|profiles|ai-stock-trader)(\/|$|\?)/
