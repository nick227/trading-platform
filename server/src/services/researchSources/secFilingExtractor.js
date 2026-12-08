/**
 * SEC EDGAR filing retrieval & table-preserving section extractor (AI2).
 *
 * - Validates all URLs against SEC allowlist (assertSafeSourceUrl).
 * - Strips hidden/non-visible HTML (<script>, <style>, <ix:hidden>, display:none).
 * - Preserves financial tables as compact pipe-delimited rows rather than destroying columns.
 * - Extracts logical sections (8-K Items; 10-Q/10-K MD&A & Risk Factors) without blind mid-table truncation.
 * - Records parserVersion, extractionCompleteness ('complete' | 'partial' | 'truncated'), and byte counts.
 */
import { assertSafeSourceUrl, safeFetchExternal, sanitizeUntrustedText, sha256Hex } from './sourceSecurity.js'

export const SEC_PARSER_VERSION = 'sec-html-v1.2.0'

const ENTITY_MAP = Object.freeze({
  '&nbsp;': ' ',
  '&#160;': ' ',
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&rsquo;': "'",
  '&lsquo;': "'",
  '&#8217;': "'",
  '&#8216;': "'",
  '&ldquo;': '"',
  '&rdquo;': '"',
  '&#8220;': '"',
  '&#8221;': '"',
  '&mdash;': '—',
  '&#8212;': '—',
  '&ndash;': '–',
  '&#8211;': '–'
})

function decodeEntities(text) {
  return String(text ?? '')
    .replace(/&(nbsp|#160|amp|lt|gt|quot|#39|apos|rsquo|lsquo|#8217|#8216|ldquo|rdquo|#8220|#8221|mdash|#8212|ndash|#8211);/gi, m => ENTITY_MAP[m.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n)
      return Number.isFinite(code) && code >= 32 && code <= 126 ? String.fromCharCode(code) : ' '
    })
}

function stripTags(html) {
  return decodeEntities(String(html ?? '').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/**
 * Converts an HTML <table> into compact pipe-delimited lines, skipping empty/decorative tables.
 */
function formatHtmlTable(tableHtml) {
  const rows = []
  const rowMatches = tableHtml.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || []
  for (const rowHtml of rowMatches) {
    const cells = []
    const cellMatches = rowHtml.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi) || []
    for (const cellHtml of cellMatches) {
      const cellText = stripTags(cellHtml).replace(/\|/g, '/')
      if (cellText) cells.push(cellText)
    }
    if (cells.length > 0) {
      rows.push(`| ${cells.join(' | ')} |`)
    }
  }
  return rows.length >= 2 ? `\n${rows.join('\n')}\n` : `\n${rows.join(' ')}\n`
}

/**
 * Normalizes SEC filing HTML/iXBRL into clean readable text while preserving financial tables.
 */
export function extractReadableFilingText(rawHtml) {
  const raw = String(rawHtml ?? '')
  const totalBytes = Buffer.byteLength(raw, 'utf8')
  let tablesPreservedCount = 0

  let cleaned = raw
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<ix:hidden\b[^>]*>[\s\S]*?<\/ix:hidden>/gi, ' ')
    .replace(/<ix:header\b[^>]*>[\s\S]*?<\/ix:header>/gi, ' ')
    .replace(/<[^>]+style\s*=\s*["'][^"']*display\s*:\s*none[^"']*["'][^>]*>[\s\S]*?<\/[a-z0-9:]+>/gi, ' ')

  cleaned = cleaned.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (match) => {
    const formatted = formatHtmlTable(match)
    if (formatted.includes(' | ')) tablesPreservedCount += 1
    return formatted
  })

  cleaned = cleaned
    .replace(/<\/(p|div|h[1-6]|li|section|article|blockquote|br)\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')

  const decoded = decodeEntities(cleaned)
    .split('\n')
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')

  const { text, injectionSignalsDetected } = sanitizeUntrustedText(decoded)
  return {
    text,
    totalBytes,
    extractedBytes: Buffer.byteLength(text, 'utf8'),
    tablesPreservedCount,
    injectionSignalsDetected
  }
}

/**
 * Strips leading Safe Harbor / Forward-Looking Statements boilerplate inside MD&A
 * while preserving units headers (e.g., "(amounts in millions...)") and jumping to
 * substantive Overview / Results of Operations / financial tables.
 */
function trimLeadingMdaBoilerplate(body) {
  const lines = String(body ?? '').split('\n')
  if (lines.length < 6) return body
  const flsIdx = lines.findIndex((l, i) => i > 0 && i < 12 && /^FORWARD-LOOKING\s+STATEMENTS?\b/i.test(l.trim()))
  if (flsIdx < 0) return body

  // Keep heading + any units/rounding line before FORWARD-LOOKING STATEMENTS
  const headerLines = lines.slice(0, flsIdx).filter(l => !/^Due to rounding/i.test(l.trim()))
  // Find where substantive commentary or tables resume after boilerplate
  const resumeRe = /^(OVERVIEW|RESULTS\s+OF\s+OPERATIONS|HIGHLIGHTS|EXECUTIVE\s+SUMMARY|FINANCIAL\s+CONDITION|LIQUIDITY|SEGMENT|NET\s+SALES|REVENUES?|CONSOLIDATED\s+RESULTS)\b|\|/i
  let resumeIdx = -1
  for (let i = flsIdx + 1; i < lines.length && i < flsIdx + 80; i++) {
    if (resumeRe.test(lines[i].trim())) {
      resumeIdx = i
      break
    }
  }
  if (resumeIdx > flsIdx) {
    return [...headerLines, '[Forward-looking statements boilerplate omitted]', ...lines.slice(resumeIdx)].join('\n')
  }
  return body
}
/**
 * Slices text at a clean boundary (table end or paragraph/sentence end) so financial tables
 * are never split mid-row.
 */
function cleanBoundarySlice(text, maxChars) {
  if (text.length <= maxChars) return { text, truncated: false }
  const slice = text.slice(0, maxChars)
  const lastDoubleNewline = slice.lastIndexOf('\n\n')
  const lastNewline = slice.lastIndexOf('\n')
  const cut = lastDoubleNewline > maxChars * 0.5
    ? lastDoubleNewline
    : lastNewline > maxChars * 0.5
      ? lastNewline
      : maxChars
  return { text: slice.slice(0, cut).trim(), truncated: true }
}

/**
 * Extracts key logical sections for 8-K (Items) or 10-Q/10-K (MD&A, Risk Factors).
 */
export function extractFilingSections(normalizedText, formType, { maxSectionChars = 8000 } = {}) {
  const form = String(formType ?? '').toUpperCase()
  const text = String(normalizedText ?? '')
  const sections = []

  if (form.startsWith('8-K')) {
    const itemRegex = /(?:^|\n)(Item\s+\d+\.\d{2}[^\n]*)/gi
    const matches = [...text.matchAll(itemRegex)]
    if (matches.length > 0) {
      for (let i = 0; i < matches.length; i++) {
        const heading = matches[i][1].trim()
        if (/^Item\s+9\.01\b/i.test(heading) && matches.length > 1) continue
        const start = matches[i].index
        const end = i + 1 < matches.length ? matches[i + 1].index : text.length
        const body = text.slice(start, end).trim()
        const { text: bounded, truncated } = cleanBoundarySlice(body, maxSectionChars)
        sections.push({
          sectionKey: heading.slice(0, 80),
          text: bounded,
          completeness: truncated ? 'truncated' : 'complete'
        })
      }
    }
  } else if (form.startsWith('10-Q') || form.startsWith('10-K')) {
    const sep = "[\\s.\\-—–:|]+"
    const mdaPattern = form.startsWith('10-K')
      ? new RegExp(`(?:^|\\n)\\|?\\s*(Item\\s+7${sep}Management['’]?s\\s+Discussion[^\\n]*)`, 'gi')
      : new RegExp(`(?:^|\\n)\\|?\\s*(Item\\s+2${sep}Management['’]?s\\s+Discussion[^\\n]*)`, 'gi')
    const riskPattern = new RegExp(`(?:^|\\n)\\|?\\s*(Item\\s+1A${sep}Risk\\s+Factors[^\\n]*)`, 'gi')
    const marketRiskPattern = form.startsWith('10-K')
      ? new RegExp(`(?:^|\\n)\\|?\\s*(Item\\s+7A${sep}Quantitative\\s+and\\s+Qualitative[^\\n]*)`, 'gi')
      : new RegExp(`(?:^|\\n)\\|?\\s*(Item\\s+3${sep}Quantitative\\s+and\\s+Qualitative[^\\n]*)`, 'gi')

    const isTocRow = (line) => /\|\s*\d+\s*\|?\s*$/.test(line) || /\.{2,}\s*\d+\s*$/.test(line) || /\s{2,}\d+\s*$/.test(line)

    const candidates = [
      { key: 'MD&A', re: mdaPattern },
      { key: 'Risk Factors', re: riskPattern },
      { key: 'Market Risk', re: marketRiskPattern }
    ]
    for (const { key, re } of candidates) {
      const matches = [...text.matchAll(re)].filter(m => !isTocRow(m[1]))
      // Prefer the last non-TOC heading occurrence (TOC entries appear near the top; body section appears later)
      const chosen = matches.at(-1)
      if (!chosen || chosen.index == null) continue
      const rest = text.slice(chosen.index)
      const nextItem = rest.slice(chosen[0].length).search(/(?:^|\n)\|?\s*Item\s+\d+[A-Z]?(?:\s*[.\-—–:|]|\s)/i)
      let body = nextItem > 0 ? rest.slice(0, chosen[0].length + nextItem).trim() : rest.trim()
      if (key === 'MD&A') body = trimLeadingMdaBoilerplate(body)
      const { text: bounded, truncated } = cleanBoundarySlice(body, maxSectionChars)
      sections.push({
        sectionKey: key,
        text: bounded,
        completeness: truncated ? 'truncated' : 'complete'
      })
    }
  }

  if (sections.length === 0) {
    const { text: bounded, truncated } = cleanBoundarySlice(text, maxSectionChars)
    sections.push({
      sectionKey: 'Document Body',
      text: bounded,
      completeness: truncated ? 'partial' : 'complete'
    })
  }

  const overallCompleteness = sections.some(s => s.completeness === 'truncated')
    ? 'truncated'
    : sections.some(s => s.completeness === 'partial')
      ? 'partial'
      : 'complete'

  return { sections, extractionCompleteness: overallCompleteness }
}

/**
 * Fetches and parses an SEC filing document with strict URL validation and completeness metadata.
 */
export async function fetchAndExtractSecFiling({
  url,
  formType,
  accession,
  fetchImpl = globalThis.fetch,
  env = process.env,
  maxSectionChars = 8000
}) {
  const safeUrl = assertSafeSourceUrl(url, ['www.sec.gov', 'data.sec.gov'])
  const userAgent = env.SEC_EDGAR_USER_AGENT || 'TradeLoom-Research/2.0 (research@tradeloom.com)'
  const retrievedAt = new Date().toISOString()

  const response = await safeFetchExternal(safeUrl, {
    allowedHosts: ['www.sec.gov', 'data.sec.gov'],
    headers: { 'User-Agent': userAgent, Accept: 'text/html,application/xhtml+xml,text/plain' },
    timeoutMs: 12000,
    fetchImpl,
    env
  })
  if (!response.ok) {
    throw new Error(`SEC filing fetch failed (${response.status}) for ${accession}`)
  }

  const rawBody = await response.text()
  const readable = extractReadableFilingText(rawBody)
  const { sections, extractionCompleteness } = extractFilingSections(readable.text, formType, { maxSectionChars })
  const combinedText = sections.map(s => s.text).join('\n\n')

  return {
    accession,
    formType,
    url: safeUrl,
    retrievedAt,
    parserVersion: SEC_PARSER_VERSION,
    extractionCompleteness,
    totalBytes: readable.totalBytes,
    extractedBytes: readable.extractedBytes,
    tablesPreservedCount: readable.tablesPreservedCount,
    injectionSignalsDetected: readable.injectionSignalsDetected,
    contentSha256: sha256Hex(combinedText),
    sections
  }
}

/**
 * RQ2: Fetches bounded 8-K earnings/press-release exhibits (e.g., Exhibit 99.1) from www.sec.gov/index.json
 * with independent SHA-256 hashes, URLs, and completeness metadata.
 */
export async function fetchSec8KExhibits({
  filingUrl,
  primaryDocName = '',
  accession,
  fetchImpl = globalThis.fetch,
  env = process.env,
  maxExhibitChars = 6000,
  maxExhibits = 2
}) {
  const safeFilingUrl = assertSafeSourceUrl(filingUrl, ['www.sec.gov'])
  const indexUrl = assertSafeSourceUrl(safeFilingUrl.replace(/\/[^/]+$/, '/index.json'), ['www.sec.gov'])
  const userAgent = env.SEC_EDGAR_USER_AGENT || 'TradeLoom-Research/2.0 (research@tradeloom.com)'

  const idxRes = await safeFetchExternal(indexUrl, {
    allowedHosts: ['www.sec.gov'],
    headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    timeoutMs: 8000,
    fetchImpl,
    env
  }).catch(() => null)
  if (!idxRes?.ok) return []

  const idxJson = await idxRes.json().catch(() => null)
  const items = Array.isArray(idxJson?.directory?.item) ? idxJson.directory.item : []
  const primaryLower = String(primaryDocName || '').toLowerCase()
  const exhibitRe = /(?:ex[-_.]?99|99[-_.]?1|pressrelease|q\d.*pr|cfocommentary|earnings|supplemental)/i
  const candidates = items
    .map(i => String(i?.name || ''))
    .filter(name => /\.htm[l]?$/i.test(name) && name.toLowerCase() !== primaryLower && !/index|^r\d+\.htm/i.test(name) && exhibitRe.test(name))
    .slice(0, maxExhibits)

  const exhibits = []
  for (const name of candidates) {
    const exhibitUrl = assertSafeSourceUrl(safeFilingUrl.replace(/\/[^/]+$/, `/${name}`), ['www.sec.gov'])
    const retrievedAt = new Date().toISOString()
    const res = await safeFetchExternal(exhibitUrl, {
      allowedHosts: ['www.sec.gov'],
      headers: { 'User-Agent': userAgent, Accept: 'text/html,application/xhtml+xml,text/plain' },
      timeoutMs: 10000,
      fetchImpl,
      env
    }).catch(() => null)
    if (!res?.ok) continue
    const rawHtml = await res.text()
    const readable = extractReadableFilingText(rawHtml)
    const { text: bounded, truncated } = cleanBoundarySlice(readable.text, maxExhibitChars)
    if (!bounded) continue
    exhibits.push({
      accession,
      exhibitName: name,
      url: exhibitUrl,
      retrievedAt,
      parserVersion: SEC_PARSER_VERSION,
      extractionCompleteness: truncated ? 'truncated' : 'complete',
      tablesPreservedCount: readable.tablesPreservedCount,
      injectionSignalsDetected: readable.injectionSignalsDetected,
      contentSha256: sha256Hex(bounded),
      text: bounded
    })
  }
  return exhibits
}
