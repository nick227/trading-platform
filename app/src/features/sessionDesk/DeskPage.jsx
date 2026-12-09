import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { get } from '../../api/client'
import DeskChart from './DeskChart'
import DeskDigest from './DeskDigest'
import PlaybookSwitcher, { VISIBLE_SETUP_LIMIT } from './PlaybookSwitcher'
import SetupCatalogSheet from './SetupCatalogSheet'
import { exchangeSessionDate, formatLocalSessionDate, formatLocalTime, marketPeriod } from './marketDay.js'
import { DEFAULT_PLAYBOOK, PLAYBOOKS, playbookOf } from './playbooks.js'
import './sessionDesk.css'

const ASSESSMENT_LABEL = {
  supported: 'Supported',
  not_supported: 'Not supported',
  inconclusive: 'Inconclusive',
  pending: 'Pending evaluation'
}

const SETUP_MESSAGE_RELEVANCE = {
  value_reclaim_mean_reversion: new Set(['msg-market-posture']),
  range_breakout_squeeze: new Set(['msg-historical-volatility']),
  volatility_compression_coil: new Set(['msg-historical-volatility'])
}

function formatClosingDateLabel(iso) {
  if (!iso) return 'Latest closing price'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Latest closing price'
  const label = d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' })
  return `${label} closing price`
}

function asOfDateLabel(iso) {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' })
}

function formatStatPct(frac, signed = true) {
  if (frac == null || !Number.isFinite(Number(frac))) return '—'
  const val = Number(frac) * 100
  if (!signed) return `${Math.abs(val).toFixed(2)}%`
  return `${val >= 0 ? '+' : '−'}${Math.abs(val).toFixed(2)}%`
}

function buildFeedItems(morning, dateQuery, setupResearch = null, asOfLabel = null) {
  if (!morning) return []
  const items = []
  const sessionStamp = morning.activeOutlook?.publishedAt ?? `${dateQuery}T12:00:00.000Z`
  const basis = asOfLabel ? `Based on ${asOfLabel} close` : 'Based on latest close'

  // Generic posture/direction lines are intentionally not published as updates.
  for (const msg of morning.messages ?? []) {
    if (msg.id === 'market-posture' || msg.id === 'direction-evidence') continue
    items.push({
      id: `msg-${msg.id}`,
      author: msg.id === 'active-outlook' && morning.activeOutlook?.ownerId
        ? morning.activeOutlook.ownerId
        : 'Alpha Engine',
      when: msg.id === 'active-outlook' && morning.activeOutlook?.publishedAt
        ? formatLocalTime(morning.activeOutlook.publishedAt)
        : basis,
      sortAt: sessionStamp,
      headline: msg.headline,
      body: msg.body,
      href: null
    })
  }

  // Setup-specific findings computed from stored daily closes.
  for (const [id, label] of [
    ['value_reclaim_mean_reversion', 'Reclaim'],
    ['range_breakout_squeeze', 'Breakout'],
    ['volatility_compression_coil', 'Volatility Compression']
  ]) {
    const r = setupResearch?.[id]
    if (!r || r.evidenceClass !== 'historical_observation' || !r.statusHeadline) continue
    // One plain observation per setup. Historical statistics live in the setup study, not here.
    if (!r.dailyNote) continue
    items.push({
      id: `setup-${id}`,
      author: 'Alpha Engine',
      when: basis,
      sortAt: `${dateQuery}T13:00:00.000Z`,
      headline: label,
      observed: Boolean(r.triggeredToday),
      body: r.dailyNote,
      href: null
    })
  }

  for (const w of morning.upcomingWatches ?? []) {
    items.push({
      id: `watch-${w.id}`,
      author: w.ownerId || 'Research desk',
      when: w.dueSession ? `Expected by ${formatLocalSessionDate(w.dueSession)}` : 'Scheduled',
      sortAt: w.publishedAt ?? sessionStamp,
      headline: w.title,
      body: w.original?.expectation ?? '',
      href: null
    })
  }

  for (const f of morning.findings ?? []) {
    items.push({
      id: `finding-${f.id}`,
      author: f.author || 'Research desk',
      when: f.publishedAt ? formatLocalTime(f.publishedAt) : formatLocalSessionDate(f.openedSession),
      sortAt: f.publishedAt ?? sessionStamp,
      headline: f.title,
      body: f.summary,
      href: f.href
    })
  }

  return items
    .filter(item => item.body)
    .sort((a, b) => new Date(b.sortAt) - new Date(a.sortAt))
}

function historyFacts(item) {
  const checks = item.setupChecks
  const parts = []
  if (checks && !checks.insufficientHistory) {
    parts.push(checks.observed.length > 0
      ? `${checks.observed.join(' and ')} observed`
      : 'No setups observed')
  }
  const exp = item.expectations?.[0]
  if (exp) parts.push(`Expectation: ${ASSESSMENT_LABEL[exp.assessment?.status] ?? 'Pending evaluation'}`)
  return parts.join(' · ')
}

export default function DeskPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const todayDate = useMemo(() => exchangeSessionDate(), [])
  const period = useMemo(() => marketPeriod(), [])
  const dateQuery = searchParams.get('date') || todayDate
  const isToday = dateQuery === todayDate

  const [desk, setDesk] = useState(null)
  const [error, setError] = useState('')
  const [playbookId, setPlaybookId] = useState(DEFAULT_PLAYBOOK)
  const [catalogOpen, setCatalogOpen] = useState(false)

  useEffect(() => {
    let cancel = false
    setError('')
    const path = isToday ? '/dashboard/daily-desk' : `/dashboard/daily-desk?date=${encodeURIComponent(dateQuery)}`
    get(path)
      .then(data => { if (!cancel) setDesk(data) })
      .catch(err => { if (!cancel) setError(err.serverMessage || err.message || 'Unable to load daily research.') })
    return () => { cancel = true }
  }, [dateQuery, isToday])

  const spyQuote = (desk?.market?.quotes ?? []).find(q => q?.symbol === 'SPY' && q?.price != null) ?? null
  const asOfSession = desk?.market?.asOf ? String(desk.market.asOf).slice(0, 10) : null
  const latestHistory = (desk?.history ?? []).find(h => !asOfSession || h.session === asOfSession) ?? desk?.history?.[0] ?? null
  const latestChangePct = latestHistory?.changePct ?? null
  const morning = desk?.morning ?? null
  const feedItems = useMemo(
    () => buildFeedItems(morning, dateQuery, desk?.setupResearch ?? null, asOfDateLabel(desk?.market?.asOf)),
    [morning, dateQuery, desk?.setupResearch, desk?.market?.asOf]
  )
  const relevantIds = useMemo(
    () => new Set([...(SETUP_MESSAGE_RELEVANCE[playbookId] ?? []), `setup-${playbookId}`]),
    [playbookId]
  )
  const relevantFeedItems = useMemo(
    () => (relevantIds ? feedItems.filter(item => relevantIds.has(item.id)) : []),
    [feedItems, relevantIds]
  )
  const broaderFeedItems = useMemo(
    () => (relevantIds ? feedItems.filter(item => !relevantIds.has(item.id)) : feedItems),
    [feedItems, relevantIds]
  )
  const orderedFeedItems = useMemo(
    () => [...relevantFeedItems, ...broaderFeedItems],
    [relevantFeedItems, broaderFeedItems]
  )
  const history = (desk?.history ?? []).filter(h => h.session !== dateQuery)
  const activeSetup = useMemo(() => playbookOf(playbookId), [playbookId])
  const setupResearch = desk?.setupResearch?.[playbookId] ?? {
    evidenceClass: 'educational_only',
    evidenceLabel: 'Educational reference · Intraday data unavailable',
    ruleSummary: activeSetup.summary,
    todaySummary: 'Not evaluated. Intraday price history is required to identify this pattern reliably.',
    historicalSummary: activeSetup.evidence,
    caveat: activeSetup.limitation
  }
  const stats = setupResearch.stats?.sampleSize > 0 ? setupResearch.stats : null

  return (
    <main className="tl-page desk-page">
      {error && <p role="alert">{error}</p>}

      <header className="desk-masthead">
        <div className="desk-masthead-intro">
          <h1 className="desk-page-title">Daily Setups</h1>
          <p className="desk-page-lead">
            Apply common trading setups to current market conditions. Explore six technical patterns commonly used by traders.
          </p>
        </div>

        <div className="desk-asset-hero" aria-label="Analyzed market benchmark">
          <div className="desk-asset-top">
            <h2 className="desk-asset-title">S&amp;P 500 ETF (SPY)</h2>
            <span className={`desk-session-pill${isToday ? '' : ' is-record'}`}>
              {isToday ? period.label : 'Historical record'}
            </span>
          </div>
          {spyQuote && (
            <div className="desk-asset-metrics">
              <span className="desk-asset-price tl-num">${Number(spyQuote.price).toFixed(2)}</span>
              {latestChangePct && (
                <span className={`desk-asset-change tl-num ${latestChangePct.startsWith('+') ? 'is-up' : 'is-down'}`}>
                  {latestChangePct}
                </span>
              )}
            </div>
          )}
          {spyQuote && (
            <p className="desk-asset-asof">{formatClosingDateLabel(desk?.market?.asOf)}</p>
          )}
        </div>

        <div className="desk-session-bar" aria-label="Session date and status">
          <div className="desk-session-status">
            <span className="desk-session-label">Viewing session</span>
            <span className="desk-session-date">{formatLocalSessionDate(dateQuery)}</span>
          </div>
          <div className="desk-date-bar">
            <input
              type="date"
              aria-label="Session date"
              className="tl-input desk-date-input"
              value={dateQuery}
              max={todayDate}
              onChange={(e) => {
                const nextDate = e.target.value
                if (!nextDate) return
                setSearchParams(nextDate === todayDate ? {} : { date: nextDate })
              }}
            />
            {!isToday && (
              <button
                type="button"
                className="tl-btn tl-btn--quiet tl-btn--sm"
                onClick={() => setSearchParams({})}
              >
                Today
              </button>
            )}
          </div>
        </div>
      </header>

      <section className="desk-river-section" aria-labelledby="desk-chart-heading">
        <div className="desk-section-head-row">
          <h2 id="desk-chart-heading" className="desk-river-heading">Select a Setup</h2>
          {PLAYBOOKS.length > VISIBLE_SETUP_LIMIT && (
            <button
              type="button"
              className="desk-browse-all-btn"
              onClick={() => setCatalogOpen(true)}
            >
              Browse all ({PLAYBOOKS.length}) →
            </button>
          )}
        </div>

        <PlaybookSwitcher
          value={playbookId}
          onChange={setPlaybookId}
        />

        <div className="desk-setup-header">
          <h3 className="desk-setup-research-title">{activeSetup.title}</h3>
          <p className="desk-setup-research-summary">{activeSetup.summary}</p>
        </div>

        <div className="desk-chart-section">
          <DeskChart
            symbol="SPY"
            selectedDate={dateQuery}
            isToday={isToday}
            playbookId={playbookId}
          />
        </div>

        <div className="desk-setup-research" aria-live="polite">
          {(setupResearch.statusHeadline || setupResearch.todaySummary) && (
            <div className="desk-setup-latest">
              {setupResearch.statusHeadline && (
                <p className={`desk-setup-status-line${setupResearch.triggeredToday ? ' is-observed' : ''}`}>
                  {setupResearch.statusHeadline}
                </p>
              )}
              {setupResearch.todaySummary && (
                <p className="desk-setup-research-today">{setupResearch.todaySummary}</p>
              )}
            </div>
          )}
          {stats ? (
            <div className="desk-setup-comparison">
              <h4 className="desk-setup-section-label">Historical Results</h4>
              {setupResearch.historicalSummary && (
                <p className="desk-setup-verdict">{setupResearch.historicalSummary}</p>
              )}
              <table className="desk-compare-table">
                <caption className="desk-compare-caption">
                  {stats.sampleSize} examples{setupResearch.studyPeriod ? ` · ${setupResearch.studyPeriod}` : ''} · measured after five trading days
                </caption>
                <thead>
                  <tr>
                    <th scope="col"><span className="tl-visually-hidden">Measure</span></th>
                    <th scope="col" className="is-setup">{activeSetup.title}</th>
                    <th scope="col">All SPY sessions</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.positive5dRate != null && (
                    <tr>
                      <th scope="row">Price increased</th>
                      <td className="tl-num is-setup">{Math.round(stats.positive5dRate * 100)}%</td>
                      <td className="tl-num">
                        {stats.baselinePositive5dRate != null ? `${Math.round(stats.baselinePositive5dRate * 100)}%` : '—'}
                      </td>
                    </tr>
                  )}
                  {stats.avg5dReturn != null ? (
                    <tr>
                      <th scope="row">Average price change</th>
                      <td className="tl-num is-setup">{formatStatPct(stats.avg5dReturn)}</td>
                      <td className="tl-num">
                        {stats.baselineAvg5dReturn != null ? formatStatPct(stats.baselineAvg5dReturn) : '—'}
                      </td>
                    </tr>
                  ) : stats.avgAbs5dMove != null ? (
                    <tr>
                      <th scope="row">Average size of move</th>
                      <td className="tl-num is-setup">{formatStatPct(stats.avgAbs5dMove, false)}</td>
                      <td className="tl-num">
                        {stats.baselineAvgAbs5dMove != null ? formatStatPct(stats.baselineAvgAbs5dMove, false) : '—'}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
              <p className="desk-setup-research-caveat">
                {[setupResearch.sampleNote, 'Past results do not predict future ones.'].filter(Boolean).join(' ')}
              </p>
            </div>
          ) : (
            setupResearch.historicalSummary && (
              <p className="desk-setup-research-caveat">{setupResearch.historicalSummary}</p>
            )
          )}
        </div>
      </section>

      {orderedFeedItems.length > 0 && (
        <section className="desk-river-section" aria-labelledby="desk-updates-heading">
          <h2 id="desk-updates-heading" className="desk-river-heading">Daily Updates</h2>
          <div className="desk-messages-list">
            {orderedFeedItems.map(item => (
              <article key={item.id} className={`desk-message-card${item.observed ? ' is-observed' : ''}`}>
                <div className="desk-feed-meta">
                  <span className="desk-feed-author">{item.author}</span>
                  <span className="desk-feed-sep" aria-hidden="true">·</span>
                  <span className="desk-feed-date">{item.when}</span>
                </div>
                <h3 className="desk-message-headline">
                  {item.href ? (
                    <Link to={item.href} className="desk-publication-link">{item.headline}</Link>
                  ) : item.headline}
                </h3>
                <p className="desk-message-copy">{item.body}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      <DeskDigest selectedDate={dateQuery} isToday={isToday} />

      {history.length > 0 && (
        <section className="desk-river-section" aria-labelledby="desk-history-heading">
          <h2 id="desk-history-heading" className="desk-river-heading">Previous Results</h2>
          <div className="desk-history-river">
            {history.map(item => (
              <details key={item.session} className="desk-history-day">
                <summary className="desk-history-summary">
                  <span className="desk-history-chevron" aria-hidden="true">▸</span>
                  <span className="desk-history-main">
                    <span className="desk-history-day-title">{formatLocalSessionDate(item.session)}</span>
                    {item.editorialHeadline && (
                      <span className="desk-history-headline">{item.editorialHeadline}</span>
                    )}
                    <span className="desk-history-day-meta">{historyFacts(item)}</span>
                  </span>
                  {item.changePct && (
                    <span className={`desk-history-change tl-num ${item.changePct.startsWith('+') ? 'is-up' : 'is-down'}`}>
                      {item.changePct}
                    </span>
                  )}
                </summary>
                <div className="desk-history-body">
                  {item.summary && <p className="desk-article-body">{item.summary}</p>}
                  {item.setupChecks && (
                    <dl className="desk-setup-checks">
                      <div>
                        <dt>Observed</dt>
                        <dd>{item.setupChecks.observed.length > 0 ? item.setupChecks.observed.join(', ') : 'None'}</dd>
                      </div>
                      <div>
                        <dt>Checked, not observed</dt>
                        <dd>{item.setupChecks.notObserved.length > 0 ? item.setupChecks.notObserved.join(', ') : 'None'}</dd>
                      </div>
                      <div>
                        <dt>Could not be evaluated</dt>
                        <dd>
                          {item.setupChecks.notEvaluated.join(', ')}
                          {item.setupChecks.insufficientHistory ? ' (not enough stored price history)' : ' (needs intraday or longer price history)'}
                        </dd>
                      </div>
                    </dl>
                  )}
                  {item.expectations?.length > 0 ? (
                    <div className="desk-expectations-list">
                      {item.expectations.map(exp => (
                        <div key={exp.id} className="desk-expectation-card">
                          <div className="desk-publication-head">
                            <strong>{exp.title}</strong>
                            <span className="desk-publication-meta">
                              {ASSESSMENT_LABEL[exp.assessment?.status] ?? 'Pending evaluation'}
                            </span>
                          </div>
                          {exp.original?.expectation && (
                            <p className="desk-publication-copy">
                              <strong>Original expectation:</strong> {exp.original.expectation}
                            </p>
                          )}
                          {exp.assessment?.outcome && (
                            <p className="desk-publication-copy">
                              <strong>Observed outcome:</strong> {exp.assessment.outcome}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="desk-publication-copy">
                      No standalone research expectations were scheduled for evaluation on this date.
                    </p>
                  )}
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      <SetupCatalogSheet
        open={catalogOpen}
        onClose={() => setCatalogOpen(false)}
        selectedId={playbookId}
        onSelect={setPlaybookId}
      />
    </main>
  )
}
