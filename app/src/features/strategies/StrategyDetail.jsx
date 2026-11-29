import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { get } from '../../api/client'
import Disclosure from '../../ui/Disclosure'
import ValueChart from '../../ui/ValueChart'
import { describeGuards } from '../../ui/describeBot'
import { money, moneyWhole, plural, sessionDate, tone } from '../../ui/format'
import pageTitleService from '../../services/pageTitleService'
import { WINDOW_LABELS, loadPublicStrategy, pctText } from './strategiesApi'
import PlatformResults from './PlatformResults'
import './strategy-detail.css'
import { STRATEGY_COPY, decisionCounts, decisionLabel, strategyDisplayName, strategyWindowOptions } from '../../ui/strategyPresentation'
import { PageIdentity, ContentSection, ContentState, FactGrid } from '../../components/content/ContentBlocks'
import { strategyOverview, evidenceState, decisionState, uniqueStatements, describeEvaluationTiming } from '../../ui/contentPresentation'
import { evidenceLines } from '../../ui/evidenceText'
import { loadPlatformBot, RECORDED_LABEL } from '../platformBots/platformBotsApi'
import RecordedPerformance from '../platformBots/RecordedPerformance'

/** Window labels that say what each result is: a backtest, a post-publication replay, or recorded trading. */
function windowLabel(w, resultTypes) {
  if (w === 'forward' && resultTypes?.forward === 'forward_replay') return 'Since published (replay)'
  return WINDOW_LABELS[w] ?? w
}

/** TradeLoom's own paper bot for this strategy: recorded trades, not a backtest. */
function RecordedSection({ templateId }) {
  const [state, setState] = useState({ status: 'loading', bot: null })
  useEffect(() => {
    let active = true
    setState({ status: 'loading', bot: null })
    loadPlatformBot(templateId)
      .then((bot) => { if (active) setState({ status: 'done', bot }) })
      .catch((e) => { if (active) setState({ status: e?.status === 404 ? 'none' : 'error', bot: null }) })
    return () => { active = false }
  }, [templateId])
  if (state.status === 'none') return null
  return (
    <section className="tl-section" id="recorded" aria-labelledby="recorded-title" data-testid="recorded-section">
      <div className="tl-section-head">
        <h2 className="tl-section-title" id="recorded-title">TradeLoom paper bot</h2>
        <span className="tl-tag tl-tag--sim">{RECORDED_LABEL}</span>
      </div>
      <p className="tl-content-help">TradeLoom runs this strategy in its own simulated portfolio, with the published settings below. These are the trades it has actually recorded — separate from the historical backtest further down.</p>
      {state.status === 'loading' && <span className="tl-skel" style={{ height: 160 }} aria-label="Loading recorded results" />}
      {state.status === 'error' && <ContentState tone="error" title="Recorded results are unavailable." description="They couldn’t be loaded right now. The backtest below is unaffected." />}
      {state.status === 'done' && state.bot && <RecordedPerformance bot={state.bot} />}
    </section>
  )
}

const SKIP_TEXT = {
  no_position: 'the strategy had no shares to sell', cooldown_active: 'the strategy was waiting between trades', price_above_threshold_not_met: 'the stock price did not reach the purchase threshold',
  price_below_threshold_not_met: 'the stock price did not reach the sale threshold', time_window_outside: 'the evaluation fell outside the configured trading window',
  position_limit_reached: 'the configured position limit was reached', relative_volume_below: 'trading volume was below the required level', invalid_quantity: 'the proposed order did not meet the minimum size',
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

const VERDICT_PERIOD = { '5Y': 'Over 5 years', '1Y': 'Over the last year', forward: 'Since publication', development: 'In the initial historical test', holdout: 'In the later historical test' }

/** One sentence restating the figures below. A description of the record, never advice. */
export function bottomLine(s, win) {
  if (s?.status !== 'ok' || s.medianReturnPct == null || s.medianBuyAndHoldPct == null) return null
  const gap = s.medianReturnPct - s.medianBuyAndHoldPct
  const returns = Math.abs(gap) < 0.005 ? 'level with buy and hold on returns' : gap > 0 ? 'ahead of buy and hold on returns' : 'behind buy and hold on returns'
  let declines = ''
  if (s.medianDrawdownPct != null && s.symbolsTested > 0) {
    const smaller = s.lowerDrawdownThanBuyAndHold ?? 0
    declines = smaller * 2 >= s.symbolsTested
      ? `, with smaller declines on ${smaller} of ${s.symbolsTested} stocks`
      : `, with larger declines on ${s.symbolsTested - smaller} of ${s.symbolsTested} stocks`
  }
  return `${VERDICT_PERIOD[win] ?? 'In this test'}: a typical ${pctText(s.medianReturnPct)} vs ${pctText(s.medianBuyAndHoldPct)} buying and holding — ${returns}${declines}.`
}

function Summary({ s }) {
  if (!s || s.status !== 'ok') {
    const state = evidenceState(s, s?.window ?? 'forward')
    return <ContentState title={state.title} description={state.description} testId="window-status" />
  }
  return (
    <dl className="tl-stats tl-stats--4 tl-stat-grid--flush" data-testid="window-summary">
      <div className="tl-stat"><dt>Typical strategy return</dt><dd className={tone(s.medianReturnPct)}>{pctText(s.medianReturnPct)}<small>across {plural(s.symbolsTested, 'stock')} tested</small></dd></div>
      <div className="tl-stat"><dt>Typical buy-and-hold return</dt><dd className={tone(s.medianBuyAndHoldPct)}>{pctText(s.medianBuyAndHoldPct)}<small>Strategy did better on {s.beatBuyAndHold} of {s.symbolsTested}</small></dd></div>
      <div className="tl-stat"><dt>Largest recorded decline</dt><dd>{s.worstDrawdownPct ? `${s.worstDrawdownPct.toFixed(2)}%` : '—'}<small>Worst single-stock decline</small></dd></div>
      <div className="tl-stat"><dt>Recorded trades</dt><dd>{s.trades}<small>{s.symbolsTraded} of {s.symbolsTested} stocks traded{s.exits ? ` · ${s.exits} positions closed` : ''}</small></dd></div>
      {s.medianDrawdownPct !== undefined && s.medianDrawdownPct !== null && (
        <div className="tl-stat" data-testid="drawdown-benchmark"><dt>Typical decline during the test</dt><dd>{s.medianDrawdownPct.toFixed(2)}%<small>Buy and hold {s.medianBuyAndHoldDrawdownPct?.toFixed(2)}% · smaller on {s.lowerDrawdownThanBuyAndHold} of {s.symbolsTested}</small></dd></div>
      )}
      {s.medianTimeInMarketPct !== undefined && s.medianTimeInMarketPct !== null && (
        <div className="tl-stat"><dt>Time invested</dt><dd>{s.medianTimeInMarketPct.toFixed(0)}%<small>Share of sessions holding a position</small></dd></div>
      )}
    </dl>
  )
}

/** Public: one strategy version's standardized results, configuration and assumptions. */
export default function StrategyDetail() {
  const { templateId } = useParams()
  const [params] = useSearchParams()
  const versionParam = params.get('version')
  const symbolParam = (params.get('symbol') || params.get('ticker') || '').trim().toUpperCase() || null
  const [state, setState] = useState({ status: 'loading', s: null })
  const [win, setWin] = useState('5Y')
  const [sym, setSym] = useState(symbolParam)
  const [aiState, setAiState] = useState({ status: 'idle', decisions: [] })

  useEffect(() => {
    if (symbolParam) setSym(symbolParam)
  }, [symbolParam])

  useEffect(() => {
    let active = true
    setState({ status: 'loading', s: null })
    setAiState({ status: 'idle', decisions: [] })
    loadPublicStrategy(templateId, versionParam).then((loaded) => {
      if (!active) return
      setState({ status: 'done', s: loaded })
      if (loaded?.name) pageTitleService.setTitle(strategyDisplayName(loaded))
      const isAi = loaded?.tags?.includes('ai') || loaded?.templateId === 'tmpl_ai_catalyst_momentum'
      if (isAi) {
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
    }).catch((e) => {
      if (active) setState({ status: e?.status === 404 ? 'missing' : 'error', s: null })
    })
    return () => { active = false }
  }, [templateId, versionParam])
  const s = state.s
  const rows = useMemo(() => (s?.results ?? []).filter((r) => r.window === win), [s, win])
  const chosen = rows.find((r) => r.symbol === sym && r.status === 'ok') ?? rows.find((r) => r.status === 'ok' && r.results?.metrics?.trades > 0) ?? rows.find((r) => r.status === 'ok') ?? null

  if (state.status === 'loading') return <main className="tl-page"><span className="tl-skel" style={{ height: 320 }} aria-label="Loading strategy" /></main>
  if (state.status === 'missing') return <main className="tl-page"><p>Strategy not found. <Link to="/strategies">All strategies</Link></p></main>
  if (state.status === 'error') return <main className="tl-page"><div className="tl-notice tl-notice--error" role="alert">This strategy’s results couldn’t be loaded.</div></main>

  const def = s.definition

  const isAi = s.tags?.includes('ai') || s.templateId === 'tmpl_ai_catalyst_momentum'
  const windows = strategyWindowOptions(s.standard?.windows ?? ['5Y', '1Y', 'forward'], s.design, { forwardOnly: isAi })
  const activeTickerForCustomize = symbolParam || null
  const customizeHref = `/bots/new?template=${encodeURIComponent(s.templateId)}${activeTickerForCustomize ? `&ticker=${encodeURIComponent(activeTickerForCustomize)}` : ''}${win !== '5Y' ? `&window=${encodeURIComponent(win)}` : ''}`
  const backToStrategiesHref = symbolParam ? `/strategies?symbol=${encodeURIComponent(symbolParam)}` : '/strategies'
  return (
    <main className="tl-page tl-strategy-detail" data-testid="strategy-detail">
      <p className="tl-small" style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
        <Link to={backToStrategiesHref}>← Strategies</Link>
      </p>
      <PageIdentity
        title={strategyDisplayName(s)}
        description={strategyOverview(s)}
        tags={isAi ? <span className="tl-tag tl-tag--sim">AI-assisted strategy</span> : null}
        action={s.workshopAvailable === true ? <Link to={customizeHref} className="tl-btn tl-btn--primary" data-testid="open-in-workshop">Add this bot</Link> : null}
      />
      {!s.version.current && (
        <div className="tl-notice" data-testid="earlier-version">An earlier version of this strategy, kept with its results for the record. <Link to={`/strategies/${encodeURIComponent(s.templateId)}`}>See the current version</Link></div>
      )}
      {!s.version.backtestable && !isAi && <div className="tl-notice" data-testid="not-backtestable">{s.version.reason || 'Not backtestable'}</div>}

      <ContentSection title="How it trades" testId="tested-definition" className="tl-strategy-detail__first">
        {isAi && <FactGrid label="AI trading limits" items={[
          { key: 'capital', label: 'Starting simulated capital', value: moneyWhole(def.config.allocatedAmount ?? 10000) },
          { key: 'order', label: 'Maximum per order', value: moneyWhole(def.config.maxOrderNotional ?? 2000) },
          { key: 'frequency', label: 'Evaluation timing', value: describeEvaluationTiming(def.config, { isAi: true }) },
        ]} />}
        {uniqueStatements(describeGuards({
          config: isAi ? { ...def.config, allocatedAmount: null, maxOrderNotional: null } : def.config,
          rules: def.rules,
        })).length > 0 && (
          <div className="tl-content-rule-group">
            {isAi && <h3 className="tl-content-subheading">Rules and limits</h3>}
            <ul className="tl-rule-list">
              {!isAi && <li>{def.config.direction === 'sell' ? 'Sells shares it already holds of' : 'Buys'} each symbol it’s tested on</li>}
              {uniqueStatements(describeGuards({
                config: isAi ? { ...def.config, allocatedAmount: null, maxOrderNotional: null } : def.config,
                rules: def.rules,
              })).map((g) => <li key={g}>{g}</li>)}
              {def.parameters?.triggerPrice === 'close_before_window' && <li>Historical trigger: the last closing price before the selected test period</li>}
            </ul>
          </div>
        )}
      </ContentSection>

      <RecordedSection templateId={s.templateId} />

      <section className="tl-section" aria-labelledby="results-title">
        <div className="tl-section-head">
          <h2 className="tl-section-title" id="results-title">{STRATEGY_COPY.results}</h2>
          {!isAi && <span className="tl-tag" data-testid="backtest-label">Historical backtest</span>}
          {windows.length > 1 ? (
            <div className="tl-seg" role="group" aria-label="Window">
              {windows.map((w) => <button key={w} type="button" aria-pressed={win === w} onClick={() => setWin(w)}>{windowLabel(w, s.resultTypes)}</button>)}
            </div>
          ) : null}
        </div>
        <p className="tl-content-help">{isAi
          ? 'Published strategy returns are compared with the result of buying and holding the same investments during the selected period. These figures are simulated, not returns earned by investors.'
          : 'A standardized historical test: the published rules replayed over past prices on each stock, compared with buying and holding it. It is not the trading record of the paper bot above, and not returns earned by investors.'}</p>
        {bottomLine(s.summary?.[win], win) && <p className="tl-strategy-detail__verdict" data-testid="strategy-bottom-line">{bottomLine(s.summary[win], win)}</p>}
        <Summary s={s.summary?.[win] ? { ...s.summary[win], window: win } : { window: win, status: win === 'forward' ? 'awaiting_sessions' : 'unavailable' }} />
        {chosen && chosen.results?.curve && (
          <div className="tl-strategy-detail__chart">
            <p className="tl-strategy-detail__chart-label" data-testid="chart-symbol">Showing <strong>{chosen.symbol}</strong>{rows.filter((r) => r.status === 'ok').length > 1 ? ' · choose a stock in the table to compare' : ''}</p>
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
            <p className="tl-chart-caption">For {chosen.symbol}, the strategy returned {pctText(chosen.results.metrics?.returnPct)} compared with {pctText(chosen.results.buyAndHold?.returnPct)} from buying and holding.</p>
          </div>
        )}
        {rows.length > 0 && (
          <div className="tl-internal-scroll tl-strategy-detail__table">
            <table className="tl-table" data-testid="symbol-results">
              <thead><tr><th>Stock</th><th className="r">Strategy return</th><th className="r">Buy-and-hold return</th><th className="r">vs buy and hold</th><th className="r tl-hide-sm">Largest decline</th><th className="r">Trades</th><th className="r tl-hide-sm">Winning trades</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.symbol} data-testid="symbol-row" onClick={() => r.status === 'ok' && setSym(r.symbol)} style={{ cursor: r.status === 'ok' ? 'pointer' : 'default' }} aria-selected={chosen?.symbol === r.symbol}>
                    <td><strong>{r.symbol}</strong></td>
                    {r.status === 'ok' && r.results?.metrics ? (
                      <>
                        <td className={`r ${tone(r.results.metrics.returnPct)}`}>{pctText(r.results.metrics.returnPct)}</td>
                        <td className={`r ${tone(r.results.buyAndHold?.returnPct)}`}>{pctText(r.results.buyAndHold?.returnPct)}</td>
                        <td className="r" data-testid="symbol-vs-hold">{vsHold(r)}</td>
                        <td className="r tl-hide-sm">{r.results.metrics.maxDrawdown ? `${r.results.metrics.maxDrawdown.pct.toFixed(2)}%` : '—'}</td>
                        <td className="r">{r.results.metrics.trades === 0 ? <span className="tl-muted" title={whyNot(r) ?? ''}>0{whyNot(r) ? ` · ${whyNot(r)}` : ''}</span> : r.results.metrics.trades}</td>
                        <td className="r tl-hide-sm">{r.results.metrics.winRate !== null ? `${Math.round(r.results.metrics.winRate * 100)}%` : '—'}</td>
                      </>
                    ) : <td colSpan={6} className="tl-muted">{r.status === 'awaiting_sessions' ? 'The strategy has not completed enough trading sessions yet.' : r.status === 'not_backtestable' ? 'This strategy cannot be evaluated with the available historical test.' : r.reason ?? 'No completed result has been published.'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {(s.tags?.includes('ai') || s.templateId === 'tmpl_ai_catalyst_momentum') && (
        <section className="tl-section" aria-labelledby="ai-feed-title" data-testid="ai-decision-feed">
          <div className="tl-section-head">
            <h2 className="tl-section-title" id="ai-feed-title">{STRATEGY_COPY.decisions}</h2>
          </div>
          <p className="tl-content-help">Recorded evaluations and any proposed orders. Not the AI's full reasoning, and not proof a trade executed.</p>
          {aiState.status === 'loading' ? (
            <span className="tl-skel" style={{ height: 48 }} aria-label={STRATEGY_COPY.loadingDecisions} />
          ) : aiState.status === 'error' ? (
            <p className="tl-section-note" role="alert">{STRATEGY_COPY.decisionsUnavailable}</p>
          ) : aiState.decisions.length > 0 ? (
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
                        <ul className="tl-backtest-notes">{references.map(line => <li key={line}>{line}</li>)}</ul>
                      )}
                    </Disclosure>
                  </div>
                )
              })}
            </div>
          ) : <ContentState {...decisionState(aiState.status, 0)} />}
        </section>
      )}

      {s.version.current && <PlatformResults templateId={s.templateId} />}


      <ContentSection title="Methodology" className="tl-strategy-method">
        {s.design && (
          <div data-testid="strategy-design">
            <h3 className="tl-content-subheading">Design</h3>
            <dl className="tl-facts">
              <dt>Goal</dt><dd>{s.design.objective}</dd>
              <dt>Compared against</dt><dd>{s.design.benchmark}</dd>
              <dt>Decision method</dt><dd>{s.design.parameterBasis}</dd>
              {s.design.developmentEnd && <><dt>Later historical test begins</dt><dd>After {sessionDate(s.design.developmentEnd, { year: true })}</dd></>}
            </dl>
          </div>
        )}
        <div data-testid="evidence-method">
          <h3 className="tl-content-subheading">How results were tested</h3>
          <ul className="tl-backtest-notes">
            {uniqueStatements(s.assumptions).map((a) => <li key={a}>{a}</li>)}
            {rows[0]?.riskPolicyVersion && <li>Risk policy: {rows[0].riskPolicyVersion}.</li>}
            <li>Real orders may fill at different prices or times.</li>
          </ul>
          {rows.some((r) => r.parameters?.triggerPrice) && (
            <p className="tl-small tl-muted">Test-specific trigger prices: {rows.filter((r) => r.parameters?.triggerPrice).map((r) => `${r.symbol} ${money(r.parameters.triggerPrice)} (${sessionDate(r.parameters.triggerFrom, { year: true })})`).join(' · ')}</p>
          )}
        </div>
        <div data-testid="version-history">
          <h3 className="tl-content-subheading">Published versions</h3>
          <ul className="tl-backtest-notes" data-testid="version-list">
            {s.versions.map((v) => (
              <li key={v.id}>
                {v.selected ? <strong>{v.id.slice(3, 11)}</strong> : <Link to={v.current ? `/strategies/${encodeURIComponent(s.templateId)}` : `/strategies/${encodeURIComponent(s.templateId)}?version=${v.id}`}>{v.id.slice(3, 11)}</Link>}
                {' '}· published {sessionDate(v.firstSession, { year: true })}{v.current ? ' · current' : ''}
              </li>
            ))}
          </ul>
        </div>
      </ContentSection>
    </main>
  )
}
