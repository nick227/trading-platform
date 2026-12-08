import { Link } from 'react-router-dom'
import { sessionDate } from '../../ui/format'
import { publicationPath } from '../../ui/research/kit'

export function formatMetricValue(value, unit) {
  if (value === null || value === undefined || value === '') return 'Not disclosed'
  const num = Number(value)
  if (!Number.isFinite(num)) return 'Not disclosed'
  if (unit === 'USD_B') return `$${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}B`
  if (unit === 'USD_M') return `$${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}M`
  if (unit === 'USD_K') return `$${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}K`
  if (unit === 'USD') return `$${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  if (unit === 'PCT') return `${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}%`
  if (unit === 'PER_SHARE') return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/sh`
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

export function dedupeReportedMetrics(metrics = []) {
  const seen = new Map()
  for (const m of Array.isArray(metrics) ? metrics : []) {
    if (!m || typeof m !== 'object') continue
    const key = `${String(m.metricKey ?? m.label ?? '').toLowerCase()}|${String(m.fiscalPeriod ?? '')}`
    const prev = seen.get(key)
    const isDisclosed = m.value !== null && m.value !== undefined && m.value !== '' && m.valueStatus !== 'not_disclosed'
    const prevDisclosed = prev && prev.value !== null && prev.value !== undefined && prev.value !== '' && prev.valueStatus !== 'not_disclosed'
    if (!prev || (isDisclosed && !prevDisclosed)) seen.set(key, m)
  }
  return [...seen.values()]
}

export function dedupeVerifiedFacts(facts = []) {
  const seen = new Map()
  for (const f of Array.isArray(facts) ? facts : []) {
    const raw = String(f?.text ?? '').trim()
    if (!raw) continue
    const norm = raw.replace(/\s*\([A-Z]\d+(?:,\s*[A-Z]\d+)*\)\.?$/i, '').replace(/\.$/, '').toLowerCase()
    const prev = seen.get(norm)
    if (!prev || (!/\([A-Z]\d+\)/.test(raw) && /\([A-Z]\d+\)/.test(prev.text))) {
      seen.set(norm, { ...f, text: raw.replace(/\s*\([A-Z]\d+(?:,\s*[A-Z]\d+)*\)(\.?)$/, '$1') })
    }
  }
  return [...seen.values()]
}

export function dedupeManagementStatements(statements = []) {
  const seen = new Set()
  const out = []
  for (const s of Array.isArray(statements) ? statements : []) {
    const key = String(s?.text ?? '').trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out
}

export function dedupeDisclosedRisks(risks = []) {
  const seen = new Set()
  const out = []
  for (const r of Array.isArray(risks) ? risks : []) {
    const key = `${String(r?.riskId ?? '').toLowerCase()}|${String(r?.title ?? '').trim().toLowerCase()}|${String(r?.period ?? '')}`
    if (!r?.title || seen.has(key)) continue
    seen.add(key)
    out.push(r)
  }
  return out
}

/**
 * Reusable company-specific reported financial metrics list.
 * Renders null when empty; avoids duplicating Alpha Engine's standard margin/YoY cards.
 */
export function ReportedMetricsList({ metrics = [], maxItems = 10 }) {
  const deduped = dedupeReportedMetrics(metrics)
  if (deduped.length === 0) return null
  const reversed = [...deduped].reverse()
  const disclosed = reversed.filter(m => m?.value !== null && m?.value !== undefined && m?.value !== '' && m?.valueStatus !== 'not_disclosed')
  const undisclosed = reversed.filter(m => m?.value === null || m?.value === undefined || m?.value === '' || m?.valueStatus === 'not_disclosed')
  const items = [...disclosed, ...undisclosed].slice(0, maxItems)
  return (
    <div className="rk-metrics" data-testid="reported-metrics-list">
      <p className="rk-label">Reported company metrics</p>
      <dl className="rk-metrics__list">
        {items.map((m, i) => {
          const isUndisclosed = m?.value === null || m?.value === undefined || m?.value === '' || m?.valueStatus === 'not_disclosed'
          return (
            <div key={`${m.metricKey}-${m.fiscalPeriod}-${i}`} className="rk-metrics__row">
              <dt>
                <span>{m.label || m.metricKey}</span>
                <span className="rk-meta">
                  {[m.fiscalPeriod, m.accountingBasis ? String(m.accountingBasis).toUpperCase() : null, m.isRestated ? 'Restated' : null].filter(Boolean).join(' · ')}
                </span>
              </dt>
              <dd className={isUndisclosed ? 'rk-meta' : 'rk-num'}>{formatMetricValue(m.value, m.unit)}</dd>
            </div>
          )
        })}
      </dl>
    </div>
  )
}

/**
 * Deduplicated filing-backed facts for a company.
 */
export function VerifiedFactsList({ facts = [], maxItems = 10 }) {
  const items = dedupeVerifiedFacts(facts).slice(0, maxItems)
  if (items.length === 0) return null
  return (
    <div className="rk-facts" data-testid="verified-facts-list">
      <p className="rk-label">Verified filing facts</p>
      <ul className="rk-facts__list">
        {items.map((f, i) => (
          <li key={i} className="rk-facts__item">
            <p>{f.text}</p>
            {(f.period || f.accession) ? (
              <p className="rk-meta">{[f.period, f.accession].filter(Boolean).join(' · ')}</p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Deduplicated risk disclosures from SEC filings.
 */
export function DisclosedRisksList({ risks = [], maxItems = 6 }) {
  const items = dedupeDisclosedRisks(risks).slice(0, maxItems)
  if (items.length === 0) return null
  return (
    <div className="rk-risks" data-testid="disclosed-risks-list">
      <p className="rk-label">Disclosed risks</p>
      <ul className="rk-stmts__list">
        {items.map((r, i) => (
          <li key={r.riskId || i} className="rk-stmts__item">
            {r.status ? <span className={`rk-stmt-status rk-stmt-status--${r.status}`}>{r.status}</span> : null}
            <div>
              <p><strong>{r.title}</strong></p>
              <p className="rk-meta">
                {[r.category, r.quantifiedExposure ? `Exposure: ${r.quantifiedExposure}` : null, r.period, r.accession].filter(Boolean).join(' · ')}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Reusable management statements & guidance tracker.
 * Renders null when empty.
 */
export function ManagementStatementsList({ statements = [], maxItems = 6 }) {
  const items = dedupeManagementStatements(statements).slice(0, maxItems)
  if (items.length === 0) return null
  return (
    <div className="rk-stmts" data-testid="management-statements-list">
      <p className="rk-label">Management statements</p>
      <ul className="rk-stmts__list">
        {items.map((s, i) => {
          const status = s.status || 'open'
          return (
            <li key={s.statementId || i} className="rk-stmts__item">
              <span className={`rk-stmt-status rk-stmt-status--${status}`}>{status}</span>
              <div>
                <p>{s.text}</p>
                {(s.targetPeriod || s.resolutionNote) ? (
                  <p className="rk-meta">{[s.targetPeriod ? `Target: ${s.targetPeriod}` : null, s.resolutionNote].filter(Boolean).join(' · ')}</p>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * Reusable feed of published corporate research developments for a symbol or analyst.
 * Renders null when empty.
 */
export function CorporateDevelopmentsList({ publications = [], maxItems = 20 }) {
  if (!Array.isArray(publications) || publications.length === 0) return null
  return (
    <div className="rk-corps" data-testid="corporate-developments-list">
      <p className="rk-label">Published research</p>
      <ul className="rk-list">
        {publications.slice(0, maxItems).map(pub => (
          <li key={pub.id}>
            <Link to={publicationPath(pub)} className="rk-link">{pub.title}</Link>
            <p className="rk-meta">{[pub.author?.name, pub.session ? sessionDate(pub.session, { year: true }) : null].filter(Boolean).join(' · ')}</p>
            {pub.claim ? <p className="rk-corps__claim">{pub.claim}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Compact review badge ("Reviewed by Marcus") and expandable technical source/model details.
 */
export function SourceProvenanceDetails({ verification = null, citations = [] }) {
  const list = Array.isArray(citations) ? citations : []
  const isSecRef = ref => Boolean(ref) && !/^(fred|bls|treasury|fomc|ae_contra|ae_disc|ae_):/i.test(String(ref))
  const sourceCitations = list.filter(c => c.accession || c.sourceRef || c.extractionCompleteness || c.parserVersion)
  const hasSecFiling = list.some(c => c.sourceKind === 'filing' || isSecRef(c.accession))
  if (!verification?.marcusReviewed && sourceCitations.length === 0) return null
  return (
    <div className="rk-source-meta" data-testid="source-provenance-details">
      {verification?.marcusReviewed ? (
        <p className="rk-meta">
          <strong>Reviewed by Marcus</strong>
          {verification.claimChecksCount > 0 ? ` · ${verification.claimChecksCount} claims checked against ${hasSecFiling ? 'cited filings' : 'cited sources'}` : ''}
        </p>
      ) : null}
      <details className="rk-source-details">
        <summary className="rk-meta">Source &amp; model details</summary>
        <ul className="rk-meta">
          {verification?.analystModel ? <li>Analyst model: {verification.analystModel}</li> : null}
          {verification?.marcusModel ? <li>Reviewer model: {verification.marcusModel}</li> : null}
          {sourceCitations.map((c, i) => {
            const secAcc = c.sourceKind === 'filing' || isSecRef(c.accession) ? c.accession : null
            const ref = c.sourceRef || c.accession
            return (
              <li key={i}>
                {[c.title, secAcc ? `Accession ${secAcc}` : (ref ? `Source ref ${ref}` : null), c.extractionCompleteness ? `Extract: ${c.extractionCompleteness}` : null, c.parserVersion ? `Parser: ${c.parserVersion}` : null].filter(Boolean).join(' · ')}
              </li>
            )
          })}
        </ul>
      </details>
    </div>
  )
}
