import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { get } from '../../api/client'
import Disclosure from '../../ui/Disclosure'
import ValueChart from '../../ui/ValueChart'
import { money, moneyWhole, plural, ratioPct, sessionDate, signedMoney, tone } from '../../ui/format'
import pageTitleService from '../../services/pageTitleService'
import { WINDOW_LABELS, loadPublicStrategy, pctText } from './strategiesApi'
import { STRATEGY_COPY, decisionCounts, decisionLabel, strategyDisplayName, strategyWindowOptions } from '../../ui/strategyPresentation'
import { ContentState } from '../../components/content/ContentBlocks'
import { evidenceState, uniqueStatements } from '../../ui/contentPresentation'
import { evidenceLines } from '../../ui/evidenceText'
import { loadPlatformBot } from '../platformBots/platformBotsApi'
import {
  ActivityList,
  HoldingsTable,
  PerformanceChart,
  TransactionsTable,
} from '../platformBots/RecordedPerformance'
import { loadPlatformResults } from '../bots/botsApi'
import { MIN_CLOSED_TRADES, MIN_SESSIONS, resultsMaturity } from './PlatformResults'
import {
  buildCompactSetup,
  buildHowItWorks,
  hasRecordedPaperTrades,
  isAiProgram,
  isResearchProgram,
  linkedPersonalityPath,
  liveStatusLine,
  programMeta,
} from './programPresentation'
import './strategy-detail.css'

/** Window labels that say what each result is: a backtest, a post-publication replay, or recorded trading. */
function windowLabel(w, resultTypes) {
  if (w === 'forward' && resultTypes?.forward === 'forward_replay') return 'Since published (replay)'
  return WINDOW_LABELS[w] ?? w
}

const SKIP_TEXT = {
  no_position: 'the strategy had no shares to sell',
  cooldown_active: 'the strategy was waiting between trades',
  price_above_threshold_not_met: 'the stock price did not reach the purchase threshold',
  price_below_threshold_not_met: 'the stock price did not reach the sale threshold',
  time_window_outside: 'the evaluation fell outside the configured trading window',
  position_limit_reached: 'the configured position limit was reached',
  relative_volume_below: 'trading volume was below the required level',
  invalid_quantity: 'the proposed order did not meet the minimum size',
}

function vsHold(r) {
  const a = r.results?.metrics?.returnPct
  const b = r.results?.buyAndHold?.returnPct
  if (a == null || b == null) return '—'
  const d = a - b
  return <span className={`tl-vs-hold ${d >= 0 ? 'is-ahead' : 'is-behind'}`}>{d >= 0 ? 'Ahead' : 'Behind'} {Math.abs(d).toFixed(1)} pts</span>
}

function whyNot(r) {
  const top = Object.entries(r.results?.skips ?? {}).sort((a, b) => b[1] - a[1])[0]
  return top ? (SKIP_TEXT[top[0]] ?? top[0].replace(/_/g, ' ')) : null
}

const VERDICT_PERIOD = {
  '5Y': 'Over 5 years',
  '1Y': 'Over the last year',
  forward: 'Since publication',
  development: 'In the initial historical test',
  holdout: 'In the later historical test',
}

/** One sentence restating the figures below. A description of the record, never advice. */
export function bottomLine(s, win) {
  if (s?.status !== 'ok' || s.medianReturnPct == null || s.medianBuyAndHoldPct == null) return null
  const gap = s.medianReturnPct - s.medianBuyAndHoldPct
  const returns = Math.abs(gap) < 0.005
    ? 'level with buy and hold on returns'
    : gap > 0
      ? 'ahead of buy and hold on returns'
      : 'behind buy and hold on returns'
  let declines = ''
  if (s.medianDrawdownPct != null && s.symbolsTested > 0) {
    const smaller = s.lowerDrawdownThanBuyAndHold ?? 0
    declines = smaller * 2 >= s.symbolsTested
      ? `, with smaller declines on ${smaller} of ${s.symbolsTested} stocks`
      : `, with larger declines on ${s.symbolsTested - smaller} of ${s.symbolsTested} stocks`
  }
  return `${VERDICT_PERIOD[win] ?? 'In this test'}: a typical ${pctText(s.medianReturnPct)} vs ${pctText(s.medianBuyAndHoldPct)} buying and holding — ${returns}${declines}.`
}

function AiEvaluationsBlock({ aiState }) {
  return (
    <div className="tl-program-subsection" data-testid="ai-decision-feed">
      <h3 className="tl-content-subheading">{STRATEGY_COPY.decisions}</h3>
      {aiState.status === 'error' ? (
        <p className="tl-section-note" role="alert">{STRATEGY_COPY.decisionsUnavailable}</p>
      ) : (
        <div className="tl-ai-feed">
          {aiState.decisions.map((d) => {
            const stored = d.metadata?.researchBundle?.decision
            const evaluations = Array.isArray(d.metadata?.symbolEvaluations) ? d.metadata.symbolEvaluations
              : Array.isArray(stored?.symbolEvaluations) ? stored.symbolEvaluations
                : Array.isArray(stored?.decisions) ? stored.decisions
                  : Array.isArray(d.metadata?.decision?.decisions) ? d.metadata.decision.decisions
                    : []
            const references = evidenceLines(d.metadata?.researchBundle?.evidenceReferences)
            const counts = decisionCounts(evaluations)
            const proposedOrders = Array.isArray(d.metadata?.selectedDecisions) ? d.metadata.selectedDecisions.length : 0
            return (
              <div key={d.id} className="tl-card tl-card-shell tl-card-shell--compact">
                <div className="tl-small tl-muted tl-evidence-meta">
                  <span>{d.metadata?.asOfSession ? sessionDate(d.metadata.asOfSession, { year: true }) : 'Session unavailable'}</span>
                  <span>{counts.evaluated} {counts.evaluated === 1 ? 'stock was' : 'stocks were'} evaluated. {proposedOrders ? `${proposedOrders} ${proposedOrders === 1 ? 'order was' : 'orders were'} proposed.` : 'No orders proposed.'}</span>
                  {d.metadata?.isReplay && <span>Replay</span>}
                </div>
                <div className="tl-ai-decisions" role="list" aria-label="Symbol decisions">
                  {evaluations.map((ev) => (
                    <div role="listitem" key={ev.symbol}>
                      <Disclosure label={ev.symbol} meta={<span className={ev.action === 'BUY' ? 'tl-pos' : ev.action === 'SELL' ? 'tl-neg' : 'tl-muted'}>{decisionLabel(ev.action)}</span>}>
                        {ev.thesis && <p className="tl-small">{ev.thesis}</p>}
                        {Array.isArray(ev.evidence) && ev.evidence.length > 0 && (
                          <ul className="tl-backtest-notes">
                            {ev.evidence.map((item, idx) => <li key={idx}>{item}</li>)}
                          </ul>
                        )}
                      </Disclosure>
                    </div>
                  ))}
                </div>
                <Disclosure label="Research">
                  <dl className="tl-facts">
                    <dt>Model</dt><dd>{d.metadata?.model || 'OpenAI'}</dd>
                    <dt>Market data as of</dt><dd>{d.metadata?.asOfSession ? sessionDate(d.metadata.asOfSession, { year: true }) : '—'}</dd>
                    <dt>Generated</dt><dd>{d.metadata?.decisionTimestamp ? new Date(d.metadata.decisionTimestamp).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }) : '—'}</dd>
                    {proposedOrders > 0 && d.metadata?.intendedExecutionSession && <><dt>Proposed for</dt><dd>{sessionDate(d.metadata.intendedExecutionSession, { year: true })}</dd></>}
                  </dl>
                  {d.metadata?.marketSummary && <p className="tl-small">{d.metadata.marketSummary}</p>}
                  {references.length > 0 && (
                    <ul className="tl-backtest-notes">{references.map((line) => <li key={line}>{line}</li>)}</ul>
                  )}
                </Disclosure>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Lazy community aggregate & research evidence shown inside Details disclosure when expanded. */
function CommunityEvidence({ templateId }) {
  const [state, setState] = useState({ status: 'loading', row: null })
  useEffect(() => {
    let active = true
    setState({ status: 'loading', row: null })
    loadPlatformResults(templateId)
      .then((row) => { if (active) setState({ status: 'done', row }) })
      .catch(() => { if (active) setState({ status: 'error', row: null }) })
    return () => { active = false }
  }, [templateId])

  if (state.status !== 'done' || !state.row) return null
  const r = state.row.results
  const maturity = resultsMaturity(r)
  const research = state.row.research
  if (!r && !research) return null

  const gap = research?.holdout?.hitRate != null && research?.holdout?.baselineRate != null
    ? (research.holdout.hitRate - research.holdout.baselineRate) * 100
    : null

  return (
    <div className="tl-strategy-method__block" data-testid="platform-results-section">
      <h3 className="tl-content-subheading">Community bots &amp; research evidence</h3>
      {r && maturity === 'none' && (
        <p className="tl-small tl-muted m0">No simulated trades from user bots yet{r.runningBots ? ` — ${plural(r.runningBots, 'bot')} running` : ''}.</p>
      )}
      {r && maturity === 'early' && (
        <p className="tl-small m0" data-testid="platform-results">
          <strong>Early user-bot sample.</strong> {plural(r.fills, 'simulated fill')} from {plural(r.bots, 'bot')}, {plural(r.closedTrades, 'closed trade')}
          {r.totalPnl !== null ? ` (${signedMoney(r.totalPnl)} at the ${sessionDate(r.pricesAsOf)} close)` : ''}. At least {MIN_CLOSED_TRADES} closed trades across {MIN_SESSIONS} sessions required.
        </p>
      )}
      {r && maturity === 'judgeable' && (
        <dl className="tl-facts" data-testid="platform-results">
          <dt>User-bot P&amp;L</dt><dd>{signedMoney(r.totalPnl)}</dd>
          <dt>Closed trades · win rate</dt><dd>{r.closedTrades} · {r.winRate !== null ? `${r.winRate.toFixed(0)}%` : '—'}</dd>
          <dt>Active bots</dt><dd>{r.bots}</dd>
        </dl>
      )}
      {research && (
        <p className="tl-small tl-muted" data-testid="platform-research" style={{ marginTop: 8 }}>
          <strong>{research.model ?? 'Alpha Engine'}</strong>
          {research.horizon ? `, ${research.horizon} horizon` : ''}
          {gap !== null ? ` · later-test hit rate ${ratioPct(research.holdout.hitRate)} vs ${ratioPct(research.holdout.baselineRate)} baseline (${gap >= 0 ? '+' : '−'}${Math.abs(gap).toFixed(1)} pts)` : ''}.
          {' '}Research is an input you can test, not a recommendation.
        </p>
      )}
    </div>
  )
}

/** Simplified Program Detail Page shared by AI Agents and deterministic Rules. */
export default function StrategyDetail() {
  const { templateId } = useParams()
  const [params] = useSearchParams()
  const versionParam = params.get('version')
  const symbolParam = (params.get('symbol') || params.get('ticker') || '').trim().toUpperCase() || null

  const [state, setState] = useState({ status: 'loading', s: null })
  const [botState, setBotState] = useState({ status: 'loading', bot: null })
  const [aiState, setAiState] = useState({ status: 'idle', decisions: [] })
  const [win, setWin] = useState('5Y')
  const [sym, setSym] = useState(symbolParam)
  const [methodOpen, setMethodOpen] = useState(false)

  useEffect(() => {
    if (symbolParam) setSym(symbolParam)
  }, [symbolParam])

  useEffect(() => {
    let active = true
    setState({ status: 'loading', s: null })
    setBotState({ status: 'loading', bot: null })
    setAiState({ status: 'idle', decisions: [] })
    setMethodOpen(false)

    loadPublicStrategy(templateId, versionParam)
      .then((loaded) => {
        if (!active) return
        setState({ status: 'done', s: loaded })
        if (loaded?.name) pageTitleService.setTitle(strategyDisplayName(loaded))
        if (isAiProgram(loaded)) {
          setWin('forward')
          setAiState({ status: 'loading', decisions: [] })
          get(`/ai/strategies/${encodeURIComponent(templateId)}/decisions`)
            .then((res) => {
              if (!active) return
              const data = res?.decisions ? res : res?.data
              setAiState(Array.isArray(data?.decisions)
                ? { status: 'done', decisions: data.decisions }
                : { status: 'error', decisions: [] })
            })
            .catch(() => { if (active) setAiState({ status: 'error', decisions: [] }) })
        } else {
          setWin('5Y')
        }
      })
      .catch((e) => {
        if (active) setState({ status: e?.status === 404 ? 'missing' : 'error', s: null })
      })

    loadPlatformBot(templateId)
      .then((bot) => { if (active) setBotState({ status: 'done', bot }) })
      .catch((e) => { if (active) setBotState({ status: e?.status === 404 ? 'none' : 'error', bot: null }) })

    return () => { active = false }
  }, [templateId, versionParam])

  const s = state.s
  const rows = useMemo(() => (s?.results ?? []).filter((r) => r.window === win), [s, win])
  const okRows = useMemo(() => rows.filter((r) => r.status === 'ok' && r.results?.metrics), [rows])
  const chosen = okRows.find((r) => r.symbol === sym) ?? okRows.find((r) => r.results?.metrics?.trades > 0) ?? okRows[0] ?? null

  if (state.status === 'loading') return <main className="tl-page"><span className="tl-skel" style={{ height: 320 }} aria-label="Loading strategy" /></main>
  if (state.status === 'missing') return <main className="tl-page"><p>Not found. <Link to="/profiles">Community</Link></p></main>
  if (state.status === 'error') return <main className="tl-page"><div className="tl-notice tl-notice--error" role="alert">These results couldn’t be loaded.</div></main>

  const def = s.definition ?? { config: {}, rules: [] }
  const bot = botState.status === 'done' ? botState.bot : null
  const meta = programMeta(s)
  const isAi = meta.isAi
  const isResearch = isResearchProgram(s)
  const setupItems = buildCompactSetup(s, bot)
  const { conditions } = buildHowItWorks(s, bot)

  const windows = strategyWindowOptions(s.standard?.windows ?? ['5Y', '1Y', 'forward'], s.design, { forwardOnly: isAi })
  const hasAnyHistoricalOk = windows.some((w) => s.summary?.[w]?.status === 'ok')
  const showWindowSwitcher = windows.length > 1 && (s.version?.backtestable || hasAnyHistoricalOk)

  const activeSummary = s.summary?.[win]
    ? { ...s.summary[win], window: win }
    : { window: win, status: win === 'forward' ? 'awaiting_sessions' : 'unavailable' }
  const historicalOk = activeSummary.status === 'ok'
  const historicalVerdict = historicalOk ? bottomLine(activeSummary, win) : null
  const emptyHistorical = !historicalOk ? evidenceState(activeSummary, win) : null

  const hasRecordedTrades = hasRecordedPaperTrades(bot)
  const activeTickerForCustomize = symbolParam || null
  const customizeHref = `/bots/new?template=${encodeURIComponent(s.templateId)}${activeTickerForCustomize ? `&ticker=${encodeURIComponent(activeTickerForCustomize)}` : ''}${win !== '5Y' ? `&window=${encodeURIComponent(win)}` : ''}`
  const backHref = symbolParam ? `/profiles?symbol=${encodeURIComponent(symbolParam)}` : '/profiles'
  const personalityHref = linkedPersonalityPath(s.templateId)

  const versions = Array.isArray(s.versions) ? s.versions : []
  const metaParts = []
  if (s.version?.firstSession) metaParts.push(`Published ${sessionDate(s.version.firstSession, { year: true })}`)
  if (versions.length > 0) metaParts.push(plural(versions.length, 'version'))
  const methodologyMeta = metaParts.join(' · ') || null

  const historicalContent = (
    <>
      {!historicalOk ? (
        <ContentState title={emptyHistorical.title} description={emptyHistorical.description} testId="window-status" />
      ) : (
        <>
          <div className="tl-perf-hero">
            <div className={`tl-perf-hero__value ${tone(activeSummary.medianReturnPct)}`} data-testid="window-summary">
              {pctText(activeSummary.medianReturnPct)}
            </div>
            <div className="tl-perf-hero__copy">
              {historicalVerdict && (
                <p className="tl-strategy-detail__verdict" data-testid="strategy-bottom-line">{historicalVerdict}</p>
              )}
              <p className="tl-small tl-muted m0" data-testid="backtest-label">
                Historical backtest · {moneyWhole(s.standard?.capital ?? 10000)} per stock · {plural(activeSummary.trades, 'trade')} across {plural(activeSummary.symbolsTested, 'stock')}
              </p>
            </div>
          </div>

          {chosen && (chosen.results?.curve?.length ?? 0) >= 2 && (
            <div className="tl-strategy-detail__chart">
              <p className="tl-strategy-detail__chart-label" data-testid="chart-symbol">
                Showing <strong>{chosen.symbol}</strong>
                {okRows.length > 1 ? ' · pick a stock below to compare' : ''}
              </p>
              <ValueChart
                points={chosen.results.curve.map((p) => ({ t: p.date, v: p.equity }))}
                secondaryPoints={chosen.results.buyAndHold?.curve?.map((p) => ({ t: p.date, v: p.equity }))}
                secondaryLabel="Buy and hold"
                baseline={chosen.results.capital}
                baselineLabel={`Start ${moneyWhole(chosen.results.capital)}`}
                height={200}
                label={`${strategyDisplayName(s)} on ${chosen.symbol}`}
                minSpan={chosen.results.capital * 0.01}
              />
              <p className="tl-chart-caption">
                For {chosen.symbol}, the strategy returned {pctText(chosen.results.metrics?.returnPct)} compared with {pctText(chosen.results.buyAndHold?.returnPct)} from buying and holding.
              </p>
            </div>
          )}

          {okRows.length > 1 && (
            <div className="tl-symbol-pills" role="group" aria-label="Choose a stock to chart">
              {okRows.map((r) => (
                <button
                  key={r.symbol}
                  type="button"
                  aria-pressed={chosen?.symbol === r.symbol}
                  onClick={() => setSym(r.symbol)}
                >
                  {r.symbol}
                </button>
              ))}
            </div>
          )}

          {okRows.length > 0 && (
            <Disclosure
              label={`Compare all ${okRows.length} stocks`}
              testId="compare-stocks-disclosure"
              className="tl-program-conditions"
            >
              <div className="tl-internal-scroll tl-strategy-detail__table">
                <table className="tl-table" data-testid="symbol-results">
                  <thead>
                    <tr>
                      <th>Stock</th>
                      <th className="r">Return</th>
                      <th className="r">Buy &amp; hold</th>
                      <th className="r">vs buy &amp; hold</th>
                      <th className="r tl-hide-sm">Largest drop</th>
                      <th className="r">Trades</th>
                      <th className="r tl-hide-sm">Win rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {okRows.map((r) => (
                      <tr
                        key={r.symbol}
                        data-testid="symbol-row"
                        onClick={() => setSym(r.symbol)}
                        style={{ cursor: 'pointer' }}
                        aria-selected={chosen?.symbol === r.symbol}
                      >
                        <td><strong>{r.symbol}</strong></td>
                        <td className={`r ${tone(r.results.metrics.returnPct)}`}>{pctText(r.results.metrics.returnPct)}</td>
                        <td className={`r ${tone(r.results.buyAndHold?.returnPct)}`}>{pctText(r.results.buyAndHold?.returnPct)}</td>
                        <td className="r" data-testid="symbol-vs-hold">{vsHold(r)}</td>
                        <td className="r tl-hide-sm">{r.results.metrics.maxDrawdown ? `${r.results.metrics.maxDrawdown.pct.toFixed(2)}%` : '—'}</td>
                        <td className="r">
                          {r.results.metrics.trades === 0
                            ? <span className="tl-muted" title={whyNot(r) ?? ''}>0{whyNot(r) ? ` · ${whyNot(r)}` : ''}</span>
                            : r.results.metrics.trades}
                        </td>
                        <td className="r tl-hide-sm">{r.results.metrics.winRate !== null ? `${Math.round(r.results.metrics.winRate * 100)}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Disclosure>
          )}
        </>
      )}
    </>
  )

  return (
    <main className="tl-page tl-strategy-detail" data-testid="strategy-detail">
      <Link to={backHref} className="tl-back">← Community</Link>

      {/* 1. Hero */}
      <header className="tl-program-header" data-testid="program-identity">
        <div className="tl-program-header__main">
          <h1 className="tl-title">{strategyDisplayName(s)}</h1>
          <div className="tl-program-meta">
            <span className="tl-tag" data-testid="program-type">{meta.typeLabel}</span>
          </div>
          <p className="tl-content-intro">{meta.purpose}</p>
        </div>

        {!isAi && s.workshopAvailable === true && (
          <div className="tl-program-header__action">
            <Link to={customizeHref} className="tl-btn tl-btn--primary" data-testid="open-in-workshop">Add rule</Link>
            <span className="tl-program-cta-note">Paper money</span>
          </div>
        )}
      </header>

      {s.version && !s.version.current && (
        <div className="tl-notice" data-testid="earlier-version">
          An earlier version of this program, kept with its results for the record.{' '}
          <Link to={`/strategies/${encodeURIComponent(s.templateId)}`}>See the current version</Link>
        </div>
      )}

      {/* 2. Single 4-item Setup Bar */}
      <dl className="tl-setup-bar" data-testid="program-settings" aria-label="Program setup">
        {setupItems.map((item) => (
          <div className="tl-setup-bar__item" key={item.key}>
            <dt>{item.label}</dt>
            <dd>
              {item.value}
              {item.detail && <small>{item.detail}</small>}
            </dd>
          </div>
        ))}
      </dl>

      {/* 3. One Unified Performance Section */}
      {hasRecordedTrades ? (
        <>
          <section className="tl-section" id="recorded" aria-labelledby="recorded-title" data-testid="recorded-section">
            <div className="tl-section-head">
              <h2 className="tl-section-title" id="recorded-title">Performance</h2>
              <span className="tl-tag tl-tag--sim">Recorded paper trading</span>
            </div>
            <div className="tl-recorded" data-testid="recorded-performance" data-history={bot.historyState}>
              <div className="tl-perf-hero">
                <div className={`tl-perf-hero__value ${tone(bot.returnPct)}`} data-testid="recorded-return">
                  {pctText(bot.returnPct)}
                </div>
                <div className="tl-perf-hero__copy">
                  <p className="tl-strategy-detail__verdict">
                    {money(bot.equity)} from {moneyWhole(bot.startingCapital)} starting paper capital · {plural(bot.transactionCount ?? 0, 'trade')}
                  </p>
                  <p className="tl-small tl-muted m0">
                    {bot.benchmark?.symbol ?? 'SPY'} {pctText(bot.benchmark?.returnPct)} over the same sessions · Not real money
                  </p>
                </div>
              </div>
              <PerformanceChart bot={bot} hideEmpty />
              {bot.positions?.length > 0 && <HoldingsTable positions={bot.positions} compactEmpty />}
              {bot.transactions?.length > 0 && <TransactionsTable transactions={bot.transactions} compactEmpty />}
              {isAi && (aiState.status === 'error' || aiState.decisions.length > 0) && <AiEvaluationsBlock aiState={aiState} />}
            </div>
          </section>

          {hasAnyHistoricalOk && (
            <section className="tl-section" id="historical" aria-labelledby="results-title" data-testid="historical-section">
              <div className="tl-section-head">
                <h2 className="tl-section-title" id="results-title">Historical performance</h2>
                {showWindowSwitcher && (
                  <div className="tl-seg" role="group" aria-label="Window">
                    {windows.map((w) => (
                      <button key={w} type="button" aria-pressed={win === w} onClick={() => setWin(w)}>
                        {windowLabel(w, s.resultTypes)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {historicalContent}
            </section>
          )}
        </>
      ) : hasAnyHistoricalOk ? (
        <>
          <section className="tl-section" id="historical" aria-labelledby="results-title" data-testid="historical-section">
            <div className="tl-section-head">
              <h2 className="tl-section-title" id="results-title">Performance</h2>
              {showWindowSwitcher && (
                <div className="tl-seg" role="group" aria-label="Window">
                  {windows.map((w) => (
                    <button key={w} type="button" aria-pressed={win === w} onClick={() => setWin(w)}>
                      {windowLabel(w, s.resultTypes)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {historicalContent}
          </section>

          {botState.status !== 'none' && (
            <section className="tl-section tl-section--compact" id="recorded" aria-label="Live paper bot status" data-testid="recorded-section">
              {bot && (
                <p className="tl-live-pill" data-testid="recorded-performance" data-history={bot.historyState}>
                  <span className={bot.status === 'running' ? 'tl-live-pill__dot' : 'tl-live-pill__dot is-paused'} aria-hidden="true" />
                  <span>{liveStatusLine(bot)}</span>
                </p>
              )}
              {botState.status === 'loading' && (
                <span className="tl-skel" style={{ height: 42 }} aria-label="Loading paper bot status" />
              )}
            </section>
          )}
        </>
      ) : (
        <section
          className="tl-section"
          id="recorded"
          aria-labelledby="results-title"
          data-testid={botState.status !== 'none' ? 'recorded-section' : 'historical-section'}
        >
          <div className="tl-section-head">
            <h2 className="tl-section-title" id="results-title">Performance</h2>
          </div>
          <div className="tl-content-state tl-content-state--neutral" role="status" data-testid="window-status">
            <strong>{isAi && activeSummary.status === 'awaiting_sessions' ? 'Results pending' : 'No trades recorded yet'}</strong>
            {bot && <p data-testid="recorded-performance">{liveStatusLine(bot)}</p>}
            <p>
              {isAi
                ? 'AI agents are tracked forward on live paper trading instead of historical backtests.'
                : isResearch
                  ? 'Alpha Engine research rules can’t be backtested historically.'
                  : emptyHistorical.description}
            </p>
          </div>
          {isAi && (aiState.status === 'error' || aiState.decisions.length > 0) && <AiEvaluationsBlock aiState={aiState} />}
        </section>
      )}

      {/* 4. Single Collapsed Disclosure: Details, rules & methodology */}
      <section className="tl-section tl-strategy-method" id="methodology" aria-label="Details, rules and methodology" data-testid="program-methodology">
        <Disclosure
          className="tl-disc--card"
          label="Details, rules & methodology"
          meta={methodologyMeta}
          open={methodOpen}
          onToggle={setMethodOpen}
          testId="methodology-disclosure"
        >
          <div className="tl-strategy-method__grid">
            {conditions.length > 0 && (
              <div className="tl-strategy-method__block" data-testid="tested-definition">
                <h3 className="tl-content-subheading">Rules &amp; guardrails</h3>
                <ul className="tl-backtest-notes">
                  {conditions.map((c) => <li key={c}>{c}</li>)}
                </ul>
              </div>
            )}

            {s.design && (
              <div className="tl-strategy-method__block" data-testid="strategy-design">
                <h3 className="tl-content-subheading">Design</h3>
                <dl className="tl-facts tl-facts--left">
                  <dt>Goal</dt><dd>{s.design.objective}</dd>
                  <dt>Compared against</dt><dd>{s.design.benchmark}</dd>
                  <dt>Decision method</dt><dd>{s.design.parameterBasis}</dd>
                  {s.design.developmentEnd && (
                    <>
                      <dt>Later historical test begins</dt>
                      <dd>After {sessionDate(s.design.developmentEnd, { year: true })}</dd>
                    </>
                  )}
                </dl>
              </div>
            )}

            <div className="tl-strategy-method__block" data-testid="evidence-method">
              <h3 className="tl-content-subheading">How results were tested</h3>
              <ul className="tl-backtest-notes">
                {uniqueStatements(s.assumptions).map((a) => <li key={a}>{a}</li>)}
                {rows[0]?.riskPolicyVersion && <li>Risk policy: {rows[0].riskPolicyVersion}.</li>}
                {isAi && def.config?.model && (
                  <li>Model: {def.config.provider ? `${def.config.provider} / ` : ''}{def.config.model}.</li>
                )}
                <li>Real orders may fill at different prices or times.</li>
              </ul>
              {rows.some((r) => r.parameters?.triggerPrice) && (
                <p className="tl-small tl-muted">
                  Test-specific trigger prices: {rows.filter((r) => r.parameters?.triggerPrice).map((r) => `${r.symbol} ${money(r.parameters.triggerPrice)} (${sessionDate(r.parameters.triggerFrom, { year: true })})`).join(' · ')}
                </p>
              )}
            </div>

            {Array.isArray(bot?.activity) && bot.activity.length > 0 && (
              <div className="tl-strategy-method__block">
                <h3 className="tl-content-subheading">Recent checks</h3>
                <ActivityList activity={bot.activity} compactEmpty />
              </div>
            )}

            <div className="tl-strategy-method__block" data-testid="version-history">
              <h3 className="tl-content-subheading">Published versions &amp; identifiers</h3>
              <dl className="tl-facts tl-facts--left">
                <dt>Template ID</dt><dd><code>{s.templateId}</code></dd>
                {s.version?.id && <><dt>Active version</dt><dd><code>{s.version.id}</code></dd></>}
                {bot?.botId && <><dt>Paper bot ID</dt><dd><code>{bot.botId}</code></dd></>}
              </dl>
              {versions.length > 0 && (
                <ul className="tl-backtest-notes" data-testid="version-list">
                  {versions.map((v) => (
                    <li key={v.id}>
                      {v.selected
                        ? <strong>{v.id.slice(3, 11)}</strong>
                        : <Link to={v.current ? `/strategies/${encodeURIComponent(s.templateId)}` : `/strategies/${encodeURIComponent(s.templateId)}?version=${v.id}`}>{v.id.slice(3, 11)}</Link>}
                      {' '}· published {sessionDate(v.firstSession, { year: true })}{v.current ? ' · current' : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {methodOpen && s.version?.current && <CommunityEvidence templateId={s.templateId} />}
          </div>
        </Disclosure>
      </section>
    </main>
  )
}
