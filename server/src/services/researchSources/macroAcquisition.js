/**
 * AD3: Release-driven Macroeconomic Evidence Acquisition (Victor).
 *
 * Strategy:
 * 1. Reuse Alpha Engine's existing FRED/ALFRED contracts first (`getResearchMacro`,
 *    `getResearchDataTable('macro_series', ...)`).
 * 2. Explicitly identify coverage gaps (e.g., missing ALFRED realtime_start/realtime_end
 *    vintages, missing release dates/units, missing CPI/Payrolls/Treasury/FOMC releases,
 *    or pre-holdout-only macro_intelligence snapshots).
 * 3. Acquire bounded official releases via allowlisted HTTPS endpoints (FRED/ALFRED,
 *    BLS Public API v2, US Treasury Fiscal Data, Federal Reserve FOMC RSS) with
 *    deterministic period-over-period and revision calculations.
 */
import { allowDirectExternalAcquisition, safeFetchExternal, sanitizeUntrustedText, sha256Hex } from './sourceSecurity.js'

const FRED_SERIES_META = Object.freeze({
  FEDFUNDS: { title: 'Effective Federal Funds Rate', unit: 'PCT', frequency: 'monthly' },
  DGS10: { title: '10-Year Treasury Constant Maturity Rate', unit: 'PCT', frequency: 'daily' },
  DGS2: { title: '2-Year Treasury Constant Maturity Rate', unit: 'PCT', frequency: 'daily' },
  T10Y2Y: { title: '10-Year Minus 2-Year Treasury Spread', unit: 'PCT', frequency: 'daily' },
  UNRATE: { title: 'Unemployment Rate (FRED)', unit: 'PCT', frequency: 'monthly' },
  CPIAUCSL: { title: 'Consumer Price Index for All Urban Consumers', unit: 'Index 1982-84=100', frequency: 'monthly' }
})

const BLS_SERIES_META = Object.freeze({
  CUSR0000SA0: { title: 'CPI-U All Items (Seasonally Adjusted)', unit: 'Index 1982-84=100', frequency: 'monthly' },
  CES0000000001: { title: 'Total Nonfarm Payroll Employment', unit: 'Thousands of Persons', frequency: 'monthly' },
  LNS14000000: { title: 'Civilian Unemployment Rate (BLS)', unit: 'PCT', frequency: 'monthly' }
})

function roundNum(val, decimals = 4) {
  if (!Number.isFinite(val)) return null
  const factor = 10 ** decimals
  return Math.round(val * factor) / factor
}

export function redactApiKey(text) {
  return String(text ?? '').replace(/(api_key=)[^&\s'"]+/gi, '$1<redacted>')
}

export function parseFredCsvText(text, seriesId) {
  const lines = String(text ?? '').trim().split(/\r?\n/)
  if (lines.length < 2) return []
  const out = []
  for (let i = 1; i < lines.length; i += 1) {
    const [rawDate, rawVal] = lines[i].split(',')
    const d = String(rawDate ?? '').trim()
    const vStr = String(rawVal ?? '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !vStr || vStr === '.') continue
    const val = Number(vStr)
    if (!Number.isFinite(val)) continue
    out.push({ seriesId, observationDate: d, value: val, realtimeStart: null, realtimeEnd: null })
  }
  return out.sort((a, b) => a.observationDate.localeCompare(b.observationDate))
}

export function parseFredApiPayload(payload, seriesId) {
  const obs = Array.isArray(payload?.observations) ? payload.observations : []
  const out = []
  for (const o of obs) {
    const d = String(o?.date ?? '').trim()
    const vStr = String(o?.value ?? '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !vStr || vStr === '.') continue
    const val = Number(vStr)
    if (!Number.isFinite(val)) continue
    out.push({
      seriesId,
      observationDate: d,
      value: val,
      realtimeStart: o.realtime_start || null,
      realtimeEnd: o.realtime_end || null
    })
  }
  return out.sort((a, b) => a.observationDate.localeCompare(b.observationDate))
}

export function parseBlsApiPayload(payload, seriesId) {
  const series = payload?.Results?.series?.[0]
  const rows = Array.isArray(series?.data) ? series.data : []
  const out = []
  for (const row of rows) {
    const year = String(row?.year ?? '').trim()
    const period = String(row?.period ?? '').trim()
    const val = Number(row?.value)
    if (!/^\d{4}$/.test(year) || !/^M(0[1-9]|1[0-2])$/.test(period) || !Number.isFinite(val)) continue
    const month = period.slice(1)
    const observationDate = `${year}-${month}-01`
    const footnotes = (Array.isArray(row?.footnotes) ? row.footnotes : [])
      .map(f => String(f?.text ?? '').trim())
      .filter(Boolean)
    out.push({
      seriesId,
      observationDate,
      periodLabel: `${year}-${period}`,
      value: val,
      footnotes
    })
  }
  return out.sort((a, b) => a.observationDate.localeCompare(b.observationDate))
}

export function parseFomcRssXml(xmlText) {
  const items = []
  const itemMatches = String(xmlText ?? '').matchAll(/<item>([\s\S]*?)<\/item>/gi)
  const tag = (block, name) => {
    const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i'))
    if (!m) return ''
    return m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim()
  }
  for (const m of itemMatches) {
    const block = m[1]
    const title = sanitizeUntrustedText(tag(block, 'title'), 240).text
    const link = tag(block, 'link')
    const pubDateRaw = tag(block, 'pubDate')
    const description = sanitizeUntrustedText(tag(block, 'description').replace(/<[^>]+>/g, ' '), 500).text
    const parsedDate = pubDateRaw ? new Date(pubDateRaw) : null
    const releaseDate = parsedDate && !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toISOString().slice(0, 10)
      : null
    if (!title || !releaseDate) continue
    items.push({ title, link, releaseDate, description })
  }
  return items.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate))
}

export function computeDeterministicDelta({ currentValue, priorValue, unit }) {
  if (!Number.isFinite(currentValue) || !Number.isFinite(priorValue)) {
    return { deltaAbs: null, deltaPct: null, bpsChange: null }
  }
  const deltaAbs = roundNum(currentValue - priorValue, 4)
  const deltaPct = priorValue !== 0 ? roundNum(((currentValue - priorValue) / Math.abs(priorValue)) * 100, 3) : null
  const bpsChange = unit === 'PCT' ? roundNum((currentValue - priorValue) * 100, 1) : null
  return { deltaAbs, deltaPct, bpsChange }
}

/**
 * Inspects Alpha Engine's existing FRED/ALFRED endpoints first and explicitly logs coverage gaps.
 */
export async function acquireAlphaEngineMacroContext({ engine, asOfSession }) {
  const gaps = []
  let regimeSummary = null
  const engineSeries = {}

  if (!engine) {
    gaps.push('Alpha Engine client not configured; falling back to official primary macro endpoints.')
    return { regimeSummary, engineSeries, gaps }
  }

  if (typeof engine.getResearchMacro === 'function') {
    const macro = await engine.getResearchMacro().catch(() => null)
    if (macro && typeof macro === 'object') {
      regimeSummary = {
        contract: macro.contract || 'alpha-engine-macro-intelligence/v1',
        latestRegime: macro.current_regimes ?? macro.regimes ?? null,
        summary: macro.summary ?? null
      }
      gaps.push('AE /api/research/macro provides pre-holdout ALFRED regime buckets without live release dates, revisions, or units.')
    } else {
      gaps.push('AE /api/research/macro unavailable or empty.')
    }
  }

  if (typeof engine.getResearchDataTable === 'function') {
    for (const seriesId of ['FEDFUNDS', 'DGS10', 'DGS2', 'T10Y2Y', 'UNRATE']) {
      const resp = await engine.getResearchDataTable('macro_series', { series_id: seriesId, limit: 24 }).catch(() => null)
      const rows = Array.isArray(resp?.rows) ? resp.rows : (Array.isArray(resp?.data) ? resp.data : [])
      const filtered = rows
        .map(r => ({
          seriesId,
          observationDate: String(r.date ?? '').slice(0, 10),
          value: Number(r.value),
          fetchedAt: r.fetched_at || null,
          source: r.source || 'alpha_engine_macro_series'
        }))
        .filter(r =>
          /^\d{4}-\d{2}-\d{2}$/.test(r.observationDate) &&
          Number.isFinite(r.value) &&
          (!asOfSession || (r.observationDate <= asOfSession && (!r.fetchedAt || String(r.fetchedAt).slice(0, 10) <= asOfSession)))
        )
        .sort((a, b) => a.observationDate.localeCompare(b.observationDate))
      if (filtered.length > 0) engineSeries[seriesId] = filtered
    }
    if (Object.keys(engineSeries).length === 0) {
      gaps.push('AE macro_series table returned no observations.')
    } else {
      gaps.push('AE macro_series omits ALFRED realtime_start/realtime_end vintages, release dates, units, and CPI/Payrolls/FOMC/Treasury releases.')
    }
  }

  return { regimeSummary, engineSeries, gaps }
}

/**
 * Acquires release-driven official macro releases (Alpha Engine FRED + FRED/ALFRED + BLS + Treasury + FOMC),
 * preserving observation dates, release dates, vintages, revisions, units, and deterministic deltas.
 */
export async function acquireMacroReleases({
  asOfSession,
  retrievedCutoff = null,
  processedAccessions = new Set(),
  priorObservations = [],
  engine = null,
  env = process.env,
  executionMode = 'contemporaneous',
  fetchImpl = globalThis.fetch
} = {}) {
  const retrievedAt = retrievedCutoff || new Date().toISOString()
  const todayIso = new Date().toISOString().slice(0, 10)
  const isHistorical = executionMode === 'historical_backfill' || (Boolean(asOfSession) && asOfSession < todayIso)
  const ae = await acquireAlphaEngineMacroContext({ engine, asOfSession })
  const candidates = []
  const errors = []
  const allowOfficial = allowDirectExternalAcquisition(env)
  if (!allowOfficial) {
    errors.push('Official macro fallbacks disabled outside Railway; using Alpha Engine only.')
  }

  if (ae.regimeSummary) {
    const regDate = asOfSession || retrievedAt.slice(0, 10)
    const regSnap = `Alpha Engine Macroeconomic Regime Intelligence (${ae.regimeSummary.contract}): ${JSON.stringify(ae.regimeSummary.latestRegime ?? ae.regimeSummary.summary ?? {})}`.slice(0, 1200)
    candidates.push({
      releaseKey: `ae:macro:${regDate}:${sha256Hex(regSnap).slice(0, 8)}`,
      seriesId: 'AE_MACRO_REGIME',
      title: `Alpha Engine Macro Regime (${regDate})`,
      sourceKind: 'alpha_engine_macro',
      url: 'alpha-engine://api/research/macro',
      observationDate: regDate,
      releaseDate: regDate,
      vintageDate: regDate,
      revisionStatus: 'initial',
      priorVintageValue: null,
      value: null,
      priorValue: null,
      deltaAbs: null,
      deltaPct: null,
      bpsChange: null,
      unit: 'REGIME',
      evidenceSnapshot: regSnap,
      contentSha256: sha256Hex(regSnap),
      retrievedAt
    })
  }

  const priorByObsKey = new Map()
  for (const obs of priorObservations) {
    if (obs?.seriesId && obs?.observationDate && Number.isFinite(Number(obs.value))) {
      priorByObsKey.set(`${obs.seriesId}:${obs.observationDate}`, Number(obs.value))
    }
  }

  // 1. Prefer AE macro_series; official FRED/ALFRED only when direct acquisition is allowed.
  const fredKey = String(env?.FRED_API_KEY || '').trim()
  const fredTargets = ['UNRATE', 'FEDFUNDS', 'DGS10', 'T10Y2Y']
  for (const seriesId of fredTargets) {
    const meta = FRED_SERIES_META[seriesId]
    let rows = []
    let url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}&cosd=2024-01-01`
    let sourceKind = 'fred_alfred'

    if (Array.isArray(ae.engineSeries[seriesId]) && ae.engineSeries[seriesId].length > 0) {
      rows = ae.engineSeries[seriesId].map(r => ({
        ...r,
        realtimeStart: r.fetchedAt ? String(r.fetchedAt).slice(0, 10) : null,
        realtimeEnd: null
      }))
      sourceKind = 'alpha_engine_macro'
      url = 'alpha-engine://api/research/data/macro_series'
    }

    if (rows.length === 0 && allowOfficial && fredKey) {
      const apiUrl = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=${encodeURIComponent(fredKey)}&file_type=json&sort_order=desc&limit=15`
      try {
        const res = await safeFetchExternal(apiUrl, { fetchImpl, headers: { 'User-Agent': 'TradeLoomResearch/1.0' }, env })
        if (res.ok) {
          rows = parseFredApiPayload(await res.json(), seriesId)
          url = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}`
          sourceKind = 'fred_alfred'
        }
      } catch (err) {
        errors.push(`FRED API ${seriesId}: ${redactApiKey(err?.message ?? err)}`)
      }
    }

    if (rows.length === 0 && allowOfficial) {
      if (isHistorical) {
        ae.gaps.push(`Excluded keyless FRED CSV for ${seriesId} (${asOfSession}): lacks verifiable historical ALFRED realtime_start/realtime_end vintages.`)
      } else {
        try {
          const res = await safeFetchExternal(url, { fetchImpl, headers: { 'User-Agent': 'TradeLoomResearch/1.0' }, env })
          if (res.ok) rows = parseFredCsvText(await res.text(), seriesId)
        } catch (err) {
          errors.push(`FRED CSV ${seriesId}: ${redactApiKey(err?.message ?? err)}`)
        }
      }
    }

    const bounded = rows.filter(r => !asOfSession || (r.observationDate <= asOfSession && (!r.realtimeStart || r.realtimeStart <= asOfSession)))
    if (bounded.length > 0) {
      const latest = bounded[bounded.length - 1]
      const prev = bounded.length >= 2 ? bounded[bounded.length - 2] : null
      const releaseDate = latest.realtimeStart || latest.observationDate
      const vintageDate = latest.realtimeStart || retrievedAt.slice(0, 10)
      const prevKnown = priorByObsKey.get(`${seriesId}:${latest.observationDate}`)
      const revisionStatus = prevKnown == null
        ? 'initial'
        : (Math.abs(prevKnown - latest.value) > 1e-6 ? 'revised' : 'unchanged')
      const releaseKey = `fred:${seriesId}:${latest.observationDate}:${latest.value}`
      const deltas = computeDeterministicDelta({ currentValue: latest.value, priorValue: prev?.value ?? null, unit: meta.unit })
      const summary = `${meta.title} (${seriesId}): ${latest.value} ${meta.unit} for observation ${latest.observationDate} (release/vintage ${vintageDate}; ${revisionStatus}${deltas.deltaAbs != null ? `; prior ${prev.value}, delta ${deltas.deltaAbs > 0 ? '+' : ''}${deltas.deltaAbs}` : ''}).`
      candidates.push({
        releaseKey,
        seriesId,
        title: `${meta.title} (${latest.observationDate})`,
        sourceKind,
        url,
        observationDate: latest.observationDate,
        releaseDate,
        vintageDate,
        revisionStatus,
        priorVintageValue: revisionStatus === 'revised' ? prevKnown : null,
        value: latest.value,
        priorValue: prev?.value ?? null,
        ...deltas,
        unit: meta.unit,
        evidenceSnapshot: summary,
        contentSha256: sha256Hex(summary),
        retrievedAt
      })
    }
  }

  // 2. BLS Public Data API v2 (CPI-U & Nonfarm Payrolls — excluded in historical mode without verifiable PIT vintage)
  if (allowOfficial && isHistorical) {
    ae.gaps.push(`Excluded keyless BLS Public API (CUSR0000SA0, CES0000000001) for ${asOfSession}: lacks historical point-in-time vintage history.`)
  }
  for (const seriesId of (allowOfficial && !isHistorical ? ['CUSR0000SA0', 'CES0000000001'] : [])) {
    const meta = BLS_SERIES_META[seriesId]
    const url = `https://api.bls.gov/publicAPI/v2/timeseries/data/${seriesId}`
    try {
      const res = await safeFetchExternal(url, { fetchImpl, headers: { 'User-Agent': 'TradeLoomResearch/1.0' }, env })
      if (res.ok) {
        const parsed = parseBlsApiPayload(await res.json(), seriesId)
          .filter(r => !asOfSession || r.observationDate <= asOfSession)
        if (parsed.length > 0) {
          const latest = parsed[parsed.length - 1]
          const prev = parsed.length >= 2 ? parsed[parsed.length - 2] : null
          const prevKnown = priorByObsKey.get(`${seriesId}:${latest.observationDate}`)
          const revisionStatus = prevKnown == null
            ? 'initial'
            : (Math.abs(prevKnown - latest.value) > 1e-6 ? 'revised' : 'unchanged')
          const releaseDate = asOfSession || retrievedAt.slice(0, 10)
          const releaseKey = `bls:${seriesId}:${latest.periodLabel}:${latest.value}`
          const deltas = computeDeterministicDelta({ currentValue: latest.value, priorValue: prev?.value ?? null, unit: meta.unit })
          const footnoteStr = latest.footnotes.length > 0 ? ` Footnotes: ${latest.footnotes.join('; ')}.` : ''
          const summary = `${meta.title} (${seriesId}): ${latest.value} ${meta.unit} for ${latest.periodLabel} (obs ${latest.observationDate}; ${revisionStatus}${deltas.deltaAbs != null ? `; prior ${prev.value}, delta ${deltas.deltaAbs > 0 ? '+' : ''}${deltas.deltaAbs}${deltas.deltaPct != null ? ` (${deltas.deltaPct > 0 ? '+' : ''}${deltas.deltaPct}%)` : ''}` : ''}).${footnoteStr}`
          candidates.push({
            releaseKey,
            seriesId,
            title: `${meta.title} (${latest.periodLabel})`,
            sourceKind: 'bls_public',
            url,
            observationDate: latest.observationDate,
            releaseDate,
            vintageDate: retrievedAt.slice(0, 10),
            revisionStatus,
            priorVintageValue: revisionStatus === 'revised' ? prevKnown : null,
            value: latest.value,
            priorValue: prev?.value ?? null,
            ...deltas,
            unit: meta.unit,
            evidenceSnapshot: summary,
            contentSha256: sha256Hex(summary),
            retrievedAt
          })
        }
      }
    } catch (err) {
      errors.push(`BLS ${seriesId}: ${err?.message ?? err}`)
    }
  }

  // 3. US Treasury Fiscal Data (Average Interest Rates on Treasury Securities)
  if (allowOfficial) {
    const treasuryUrl = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/avg_interest_rates?sort=-record_date&page[size]=25'
    try {
      const res = await safeFetchExternal(treasuryUrl, { fetchImpl, headers: { 'User-Agent': 'TradeLoomResearch/1.0' }, env })
      if (res.ok) {
        const payload = await res.json()
        const rows = (Array.isArray(payload?.data) ? payload.data : [])
          .filter(r => {
            if (r.security_desc !== 'Total Marketable') return false
            if (!asOfSession) return true
            if (!r.record_date || r.record_date > asOfSession) return false
            if (!isHistorical) return true
            const pubCutoff = new Date(`${r.record_date}T00:00:00Z`)
            pubCutoff.setUTCDate(pubCutoff.getUTCDate() + 10)
            return pubCutoff.toISOString().slice(0, 10) <= asOfSession
          })
          .sort((a, b) => String(a.record_date).localeCompare(String(b.record_date)))
        if (rows.length > 0) {
          const latest = rows[rows.length - 1]
          const prev = rows.length >= 2 ? rows[rows.length - 2] : null
          const val = Number(latest.avg_interest_rate_amt)
          const prevVal = prev ? Number(prev.avg_interest_rate_amt) : null
          if (Number.isFinite(val)) {
            const seriesId = 'TREASURY_AVG_RATE_MKT'
            const deltas = computeDeterministicDelta({ currentValue: val, priorValue: prevVal, unit: 'PCT' })
            const prevKnown = priorByObsKey.get(`${seriesId}:${latest.record_date}`)
            const revisionStatus = prevKnown == null ? 'initial' : (Math.abs(prevKnown - val) > 1e-6 ? 'revised' : 'unchanged')
            const summary = `US Treasury Average Interest Rate on Total Marketable Debt: ${val}% as of ${latest.record_date} (${revisionStatus}${deltas.deltaAbs != null ? `; prior ${prevVal}%, change ${deltas.bpsChange > 0 ? '+' : ''}${deltas.bpsChange} bps` : ''}).`
            candidates.push({
              releaseKey: `treasury:avg_interest_rates:${latest.record_date}:${val}`,
              seriesId,
              title: `US Treasury Avg Interest Rate (${latest.record_date})`,
              sourceKind: 'treasury_fiscaldata',
              url: treasuryUrl,
              observationDate: latest.record_date,
              releaseDate: latest.record_date,
              vintageDate: retrievedAt.slice(0, 10),
              revisionStatus,
              priorVintageValue: revisionStatus === 'revised' ? prevKnown : null,
              value: val,
              priorValue: prevVal,
              ...deltas,
              unit: 'PCT',
              evidenceSnapshot: summary,
              contentSha256: sha256Hex(summary),
              retrievedAt
            })
          }
        }
      }
    } catch (err) {
      errors.push(`Treasury Fiscal Data: ${err?.message ?? err}`)
    }
  }

  // 4. Federal Reserve FOMC Monetary Policy Press Releases RSS
  if (allowOfficial) {
    const fomcUrl = 'https://www.federalreserve.gov/feeds/press_monetary.xml'
    try {
      const res = await safeFetchExternal(fomcUrl, { fetchImpl, headers: { 'User-Agent': 'TradeLoomResearch/1.0' }, env })
      if (res.ok) {
        const items = parseFomcRssXml(await res.text())
          .filter(it => !asOfSession || it.releaseDate <= asOfSession)
        if (items.length > 0) {
          const latest = items[0]
          const summary = `Federal Reserve Monetary Policy Release (${latest.releaseDate}): ${latest.title}. ${latest.description}`.trim()
          candidates.push({
            releaseKey: `fomc:${latest.releaseDate}:${sha256Hex(latest.title).slice(0, 8)}`,
            seriesId: 'FED_FOMC_RELEASE',
            title: `FOMC Release (${latest.releaseDate}): ${latest.title}`.slice(0, 180),
            sourceKind: 'fed_fomc',
            url: latest.link || fomcUrl,
            observationDate: latest.releaseDate,
            releaseDate: latest.releaseDate,
            vintageDate: latest.releaseDate,
            revisionStatus: 'initial',
            priorVintageValue: null,
            value: null,
            priorValue: null,
            deltaAbs: null,
            deltaPct: null,
            bpsChange: null,
            unit: 'TEXT',
            evidenceSnapshot: summary,
            contentSha256: sha256Hex(summary),
            retrievedAt
          })
        }
      }
    } catch (err) {
      errors.push(`FOMC RSS: ${err?.message ?? err}`)
    }
  }

  const pitCandidates = candidates.filter(c => !asOfSession || (c.observationDate <= asOfSession && c.releaseDate <= asOfSession && c.vintageDate <= asOfSession))
  const unseenReleases = pitCandidates.filter(c => !processedAccessions.has(c.releaseKey))
  return {
    regimeSummary: ae.regimeSummary,
    coverageGaps: ae.gaps,
    allCandidatesCount: pitCandidates.length,
    releases: unseenReleases,
    errors
  }
}
