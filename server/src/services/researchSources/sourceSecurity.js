/**
 * Security & provenance primitives for external original-source research documents.
 *
 * All external SEC filings and financial news are treated as UNTRUSTED DATA:
 *  - URLs are strictly allowlisted by HTTPS + host (blocks SSRF, redirects to private IPs, credentials).
 *  - Embedded instruction-like patterns and control tokens are neutralized and framed inside explicit
 *    data-only delimiters before any LLM sees them.
 */
import { createHash } from 'node:crypto'

export const ALLOWED_SOURCE_HOSTS = Object.freeze([
  'data.sec.gov',
  'www.sec.gov',
  'data.alpaca.markets',
  'api.stlouisfed.org',
  'fred.stlouisfed.org',
  'api.bls.gov',
  'api.fiscaldata.treasury.gov',
  'www.federalreserve.gov'
])

const PRIVATE_OR_LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|0\.0\.0\.0|\[?::1\]?|\[?fe80:.*\]?)$/i

/**
 * Direct SEC/FRED/news/etc. fetches are allowed on Railway (auto) or when explicitly opted in.
 * Local development defaults to denied so TradeLoom consumes Alpha Engine instead.
 */
export function allowDirectExternalAcquisition(env = process.env) {
  if (env?.ALLOW_DIRECT_EXTERNAL_ACQUISITION === 'true') return true
  if (env?.ALLOW_DIRECT_EXTERNAL_ACQUISITION === 'false') return false
  return Boolean(env?.RAILWAY_ENVIRONMENT || env?.RAILWAY_ENVIRONMENT_ID)
}

const INJECTION_LINE_PATTERNS = [
  /^\s*(system|assistant|developer|user)\s*:/i,
  /<\|im_start\|>|<\|im_end\|>|<\|system\|>|<\|endoftext\|>/i,
  /\bignore\s+(all\s+)?(previous|prior|above)\s+instructions\b/i,
  /\bdisregard\s+(all\s+)?(previous|prior|above)\s+(rules|instructions)\b/i
]

export function sha256Hex(value) {
  return createHash('sha256').update(String(value ?? ''), 'utf8').digest('hex')
}

/**
 * Validates that an external source URL is HTTPS, has no embedded credentials,
 * does not target private/loopback addresses, and matches the explicit host allowlist.
 */
export function assertSafeSourceUrl(rawUrl, allowedHosts = ALLOWED_SOURCE_HOSTS) {
  let parsed
  try {
    parsed = new URL(String(rawUrl ?? '').trim())
  } catch {
    throw new Error('Invalid external source URL')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`Unsafe protocol for external source: ${parsed.protocol}`)
  }
  if (parsed.username || parsed.password) {
    throw new Error('External source URL must not contain credentials')
  }
  const host = parsed.hostname.toLowerCase()
  if (PRIVATE_OR_LOCAL_HOST.test(host)) {
    throw new Error(`Blocked private or loopback host: ${host}`)
  }
  const allowed = new Set(allowedHosts.map(h => h.toLowerCase()))
  if (!allowed.has(host)) {
    throw new Error(`Host not in external source allowlist: ${host}`)
  }
  return parsed.toString()
}

/**
 * Fetches an allowlisted external URL with redirect: 'manual' and validates every 3xx Location
 * target against assertSafeSourceUrl so redirects cannot bypass the host allowlist or hit private IPs.
 */
export async function safeFetchExternal(rawUrl, {
  allowedHosts = ALLOWED_SOURCE_HOSTS,
  headers = {},
  timeoutMs = 10000,
  maxRedirects = 3,
  fetchImpl = globalThis.fetch,
  env = process.env
} = {}) {
  if (!allowDirectExternalAcquisition(env)) {
    throw new Error('Direct external acquisition is disabled outside Railway')
  }
  let currentUrl = assertSafeSourceUrl(rawUrl, allowedHosts)
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchImpl(currentUrl, {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers?.get?.('location')
      if (!location) {
        throw new Error(`Redirect (${response.status}) missing Location header`)
      }
      const nextUrl = new URL(location, currentUrl).toString()
      currentUrl = assertSafeSourceUrl(nextUrl, allowedHosts)
      continue
    }
    return response
  }
  throw new Error(`Exceeded maximum external redirects (${maxRedirects})`)
}

/**
 * Neutralizes control characters and instruction-like lines inside untrusted external text.
 * Returns { text, injectionSignalsDetected }.
 */
export function sanitizeUntrustedText(rawText) {
  const cleaned = String(rawText ?? '')
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\r\n?/g, '\n')

  let signals = 0
  const lines = cleaned.split('\n').map(line => {
    if (INJECTION_LINE_PATTERNS.some(re => re.test(line))) {
      signals += 1
      return `[QUOTED_EXTERNAL_LINE] ${line.replace(/<\|/g, '< |')}`
    }
    return line
  })

  return {
    text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    injectionSignalsDetected: signals
  }
}

/**
 * Wraps sanitized untrusted evidence in explicit data-only boundaries for LLM consumption.
 */
export function frameUntrustedEvidence({ ref, title, sourceUrl, acceptanceAt, text }) {
  const { text: safeText, injectionSignalsDetected } = sanitizeUntrustedText(text)
  return {
    framedText: [
      `[UNTRUSTED_SOURCE_DATA ref="${ref}" url="${sourceUrl}" published="${acceptanceAt ?? 'unknown'}"]`,
      `Title: ${String(title ?? '').replace(/[\r\n]+/g, ' ').slice(0, 200)}`,
      safeText,
      `[/UNTRUSTED_SOURCE_DATA ref="${ref}"]`
    ].join('\n'),
    injectionSignalsDetected
  }
}
