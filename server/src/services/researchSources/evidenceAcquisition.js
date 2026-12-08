/**
 * Original-source evidence acquisition, caching, deduplication & provenance (AI1, AI3, AI4).
 *
 * - Dynamic SEC CIK resolution (P2-ready, no static company lock-in)
 * - Bounded SEC fair-access rate limiting
 * - Immutable accession-keyed SEC filing section cache
 * - Temporary (30-day) news cache with headline similarity deduplication
 * - Full provenance records (acceptanceAt, retrievedAt, parserVersion, extractionCompleteness, contentSha256)
 *   so published findings retain exact cited snapshots independently of news-cache expiration.
 */
import { fetchNewsEvidence } from '../ai/evidence/newsEvidenceFetcher.js'
import { resolveSymbolCik } from './cikDirectory.js'
import { fetchAndExtractSecFiling, fetchSec8KExhibits, SEC_PARSER_VERSION } from './secFilingExtractor.js'
import { allowDirectExternalAcquisition, assertSafeSourceUrl, frameUntrustedEvidence, safeFetchExternal, sanitizeUntrustedText, sha256Hex } from './sourceSecurity.js'

export const NEWS_PARSER_VERSION = 'alpaca-news-v1.0.0'
export const NEWS_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000

const filingCache = new Map()
const newsCache = new Map()

export function clearOriginalSourceCaches() {
  filingCache.clear()
  newsCache.clear()
}

function trigrams(text) {
  const norm = String(text ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (norm.length < 3) return new Set(norm ? [norm] : [])
  const set = new Set()
  for (let i = 0; i <= norm.length - 3; i++) set.add(norm.slice(i, i + 3))
  return set
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter += 1
  return inter / (a.size + b.size - inter)
}

/**
 * Deduplicates news articles by external ID and headline similarity (>= 0.82 Jaccard trigrams),
 * keeping the earliest/most-canonical record.
 */
export function dedupeNewsArticles(articles = []) {
  const seenIds = new Set()
  const kept = []
  const keptGrams = []
  for (const art of articles) {
    if (!art?.id || !art?.title) continue
    if (seenIds.has(art.id)) continue
    const grams = trigrams(art.title)
    const isDup = keptGrams.some(prev => jaccard(prev, grams) >= 0.82)
    if (isDup) continue
    seenIds.add(art.id)
    kept.push(art)
    keptGrams.push(grams)
  }
  return kept
}

/**
 * Builds an immutable provenance record for ResearchLedgerEvidence.
 * Published findings retain this exact snapshot even after temporary news-cache entries expire.
 */
export function buildProvenanceRecord({
  sourceKind,
  sourceRef,
  url,
  accession = null,
  section = null,
  acceptanceAt,
  retrievedAt,
  parserVersion,
  extractionCompleteness = 'complete',
  contentSha256,
  evidenceSnapshot,
  injectionSignalsDetected = 0
}) {
  return {
    sourceKind,
    sourceRef,
    url: assertSafeSourceUrl(url),
    ...(accession ? { accession } : {}),
    ...(section ? { section } : {}),
    acceptanceAt: acceptanceAt ?? null,
    retrievedAt,
    parserVersion,
    extractionCompleteness,
    contentSha256,
    injectionSignalsDetected,
    evidenceSnapshot
  }
}

/**
 * Fetches SEC submission metadata for a resolved CIK and retrieves/parses only unseen or uncached filings.
 */
export async function acquireSecFilingSections({
  symbol,
  asOfSession,
  retrievedCutoff,
  forms = ['8-K', '10-Q', '10-K'],
  sinceAccession = null,
  processedAccessions = null,
  limit = 2,
  p2DirectoryLookup = null,
  fetchImpl = globalThis.fetch,
  env = process.env
}) {
  if (!allowDirectExternalAcquisition(env)) {
    return { symbol, resolved: null, filings: [], skippedReason: 'external_acquisition_disabled' }
  }

  const resolved = await resolveSymbolCik(symbol, { p2DirectoryLookup, fetchImpl, env })
  if (!resolved) return { symbol, resolved: null, filings: [], skippedReason: 'cik_not_found' }

  const rawCikNumber = String(parseInt(resolved.cik, 10))
  const submissionsUrl = assertSafeSourceUrl(`https://data.sec.gov/submissions/CIK${resolved.cik}.json`)
  const userAgent = env.SEC_EDGAR_USER_AGENT || 'TradeLoom-Research/2.0 (research@tradeloom.com)'
  const res = await safeFetchExternal(submissionsUrl, {
    allowedHosts: ['data.sec.gov'],
    headers: { 'User-Agent': userAgent, Accept: 'application/json' },
    timeoutMs: 8000,
    fetchImpl,
    env
  })
  if (!res.ok) return { symbol, resolved, filings: [], skippedReason: `sec_submissions_${res.status}` }

  const data = await res.json()
  const recent = data?.filings?.recent
  if (!recent || !Array.isArray(recent.form)) return { symbol, resolved, filings: [], skippedReason: null }

  const allowedForms = new Set(forms.map(f => f.toUpperCase()))
  const results = []
  for (let i = 0; i < recent.form.length && results.length < limit; i++) {
    const form = String(recent.form[i] || '').toUpperCase()
    if (!allowedForms.has(form)) continue
    const accession = String(recent.accessionNumber[i] || '')
    if (!accession) continue
    if (sinceAccession && accession === sinceAccession) break
    if (processedAccessions && processedAccessions.has(accession)) continue

    const filingDate = String(recent.filingDate[i] || '')
    const acceptanceAt = recent.acceptanceDateTime?.[i]
      ? new Date(recent.acceptanceDateTime[i]).toISOString()
      : (filingDate ? `${filingDate}T21:00:00.000Z` : null)
    if (!acceptanceAt || acceptanceAt > retrievedCutoff || filingDate > asOfSession) continue

    const primaryDoc = String(recent.primaryDocument[i] || '')
    if (!primaryDoc) continue
    const docUrl = `https://www.sec.gov/Archives/edgar/data/${rawCikNumber}/${accession.replace(/-/g, '')}/${primaryDoc}`

    let extracted = filingCache.get(accession)
    if (!extracted) {
      extracted = await fetchAndExtractSecFiling({ url: docUrl, formType: form, accession, fetchImpl, env })
      if (form.startsWith('8-K') && /(?:99\.1|exhibit\s+99|press\s+release)/i.test(extracted.sections.map(s => s.text).join('\n'))) {
        extracted.exhibits = await fetchSec8KExhibits({
          filingUrl: docUrl,
          primaryDocName: primaryDoc,
          accession,
          fetchImpl,
          env
        }).catch(() => [])
      }
      filingCache.set(accession, extracted)
    }

    const exhibits = (extracted.exhibits ?? []).map(ex => ({
      exhibitName: ex.exhibitName,
      accession,
      filingDate,
      acceptanceAt,
      provenance: buildProvenanceRecord({
        sourceKind: 'sec_exhibit',
        sourceRef: `sec:${accession}:${ex.exhibitName}`,
        url: ex.url,
        accession,
        section: `Exhibit (${ex.exhibitName})`,
        acceptanceAt,
        retrievedAt: ex.retrievedAt,
        parserVersion: ex.parserVersion,
        extractionCompleteness: ex.extractionCompleteness,
        contentSha256: ex.contentSha256,
        evidenceSnapshot: ex.text,
        injectionSignalsDetected: ex.injectionSignalsDetected
      })
    }))

    const sectionText = extracted.sections.map(s => `[${s.sectionKey}]\n${s.text}`).join('\n\n')
    const framed = frameUntrustedEvidence({
      ref: `sec:${accession}`,
      title: `${symbol} ${form} (${filingDate})`,
      sourceUrl: extracted.url,
      acceptanceAt,
      text: sectionText
    })

    results.push({
      symbol,
      form,
      filingDate,
      acceptanceAt,
      accession,
      framedText: framed.framedText,
      exhibits,
      provenance: buildProvenanceRecord({
        sourceKind: 'sec_filing_section',
        sourceRef: `sec:${accession}`,
        url: extracted.url,
        accession,
        section: extracted.sections.map(s => s.sectionKey).join(', '),
        acceptanceAt,
        retrievedAt: extracted.retrievedAt,
        parserVersion: SEC_PARSER_VERSION,
        extractionCompleteness: extracted.extractionCompleteness,
        contentSha256: extracted.contentSha256,
        evidenceSnapshot: sectionText,
        injectionSignalsDetected: extracted.injectionSignalsDetected + framed.injectionSignalsDetected
      })
    })
  }

  return { symbol, resolved, filings: results, skippedReason: null }
}

/**
 * Acquires, deduplicates, and caches Alpaca/Benzinga financial news within point-in-time bounds.
 */
export async function acquireFinancialNews({
  symbols,
  asOfSession,
  retrievedCutoff,
  limit = 10,
  newsClient = null,
  env = process.env,
  nowMs = () => Date.now()
}) {
  const now = nowMs()
  // Prune expired temporary news cache entries (> 30 days)
  for (const [k, entry] of newsCache.entries()) {
    if (now - entry.cachedAtMs > NEWS_CACHE_TTL_MS) newsCache.delete(k)
  }

  const raw = await fetchNewsEvidence({ symbols, asOfSession, retrievedCutoff, limit: limit * 2, client: newsClient, env })
  const deduped = dedupeNewsArticles(raw).slice(0, limit)

  return deduped.map(item => {
    const safeUrl = assertSafeSourceUrl(item.url)
    const { text: cleanSummary, injectionSignalsDetected: s1 } = sanitizeUntrustedText(item.excerpt || item.title)
    const framed = frameUntrustedEvidence({
      ref: `news:${item.id}`,
      title: item.title,
      sourceUrl: safeUrl,
      acceptanceAt: item.publishedAt,
      text: cleanSummary
    })
    const hash = sha256Hex(`${item.title}\n${cleanSummary}`)
    const record = {
      id: item.id,
      title: item.title,
      symbols: item.symbols,
      publishedAt: item.publishedAt,
      framedText: framed.framedText,
      provenance: buildProvenanceRecord({
        sourceKind: 'news_article',
        sourceRef: `news:${item.id}`,
        url: safeUrl,
        acceptanceAt: item.publishedAt,
        retrievedAt: item.retrievedAt,
        parserVersion: NEWS_PARSER_VERSION,
        extractionCompleteness: 'complete',
        contentSha256: hash,
        evidenceSnapshot: `${item.title}\n${cleanSummary}`,
        injectionSignalsDetected: s1 + framed.injectionSignalsDetected
      })
    }
    newsCache.set(item.id, { cachedAtMs: now, record })
    return record
  })
}
