import { Link } from 'react-router-dom'
import { sessionDate } from '../../ui/format'
import { publicationPath } from '../../ui/research/kit'

export function formatMetricValue(value, unit) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '—'
  if (unit === 'USD_B') return `$${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}B`
  if (unit === 'USD_M') return `$${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}M`
  if (unit === 'USD_K') return `$${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}K`
  if (unit === 'USD') return `$${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  if (unit === 'PCT') return `${num.toLocaleString('en-US', { maximumFractionDigits: 2 })}%`
  if (unit === 'PER_SHARE') return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}/sh`
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

/**
 * Reusable company-specific reported financial metrics list.
 * Renders null when empty; avoids duplicating Alpha Engine's standard margin/YoY cards.
 */
export function ReportedMetricsList({ metrics = [], maxItems = 8 }) {
  if (!Array.isArray(metrics) || metrics.length === 0) return null
  const items = metrics.slice(-maxItems).reverse()
  return (
    <div className="rk-metrics" data-testid="reported-metrics-list">
      <p className="rk-label">Reported company metrics</p>
      <dl className="rk-metrics__list">
        {items.map((m, i) => (
          <div key={`${m.metricKey}-${m.fiscalPeriod}-${i}`} className="rk-metrics__row">
            <dt>
              <span>{m.label || m.metricKey}</span>
              <span className="rk-meta">
                {[m.fiscalPeriod, m.accountingBasis ? String(m.accountingBasis).toUpperCase() : null, m.isRestated ? 'Restated' : null].filter(Boolean).join(' · ')}
              </span>
            </dt>
            <dd className="rk-num">{formatMetricValue(m.value, m.unit)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/**
 * Reusable management statements & guidance tracker.
 * Renders null when empty.
 */
export function ManagementStatementsList({ statements = [], maxItems = 6 }) {
  if (!Array.isArray(statements) || statements.length === 0) return null
  const items = statements.slice(0, maxItems)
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
export function CorporateDevelopmentsList({ publications = [], maxItems = 5 }) {
  if (!Array.isArray(publications) || publications.length === 0) return null
  return (
    <div className="rk-corps" data-testid="corporate-developments-list">
      <p className="rk-label">Published developments</p>
      <ul className="rk-list">
        {publications.slice(0, maxItems).map(pub => (
          <li key={pub.id}>
            <Link to={publicationPath(pub)} className="rk-link">{pub.title}</Link>
            <p className="rk-meta">{[pub.author?.name, pub.session ? sessionDate(pub.session) : null].filter(Boolean).join(' · ')}</p>
            {pub.claim ? <p>{pub.claim}</p> : null}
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
  const secCitations = (Array.isArray(citations) ? citations : []).filter(c => c.accession || c.extractionCompleteness || c.parserVersion)
  if (!verification?.marcusReviewed && secCitations.length === 0) return null
  return (
    <div className="rk-source-meta" data-testid="source-provenance-details">
      {verification?.marcusReviewed ? (
        <p className="rk-meta">
          <strong>Reviewed by Marcus</strong>
          {verification.claimChecksCount > 0 ? ` · ${verification.claimChecksCount} claims checked against cited filings` : ''}
        </p>
      ) : null}
      <details className="rk-source-details">
        <summary className="rk-meta">Source &amp; model details</summary>
        <ul className="rk-meta">
          {verification?.analystModel ? <li>Analyst model: {verification.analystModel}</li> : null}
          {verification?.marcusModel ? <li>Reviewer model: {verification.marcusModel}</li> : null}
          {secCitations.map((c, i) => (
            <li key={i}>
              {[c.title, c.accession ? `Accession ${c.accession}` : null, c.extractionCompleteness ? `Extract: ${c.extractionCompleteness}` : null, c.parserVersion ? `Parser: ${c.parserVersion}` : null].filter(Boolean).join(' · ')}
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
