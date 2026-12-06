import { PageIdentity } from '../../../components/content/ContentBlocks'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { get, post } from '../../../api/client'
import Sheet from '../../../components/Sheet'
import {
  controlErrorMessage,
  deriveStatus,
  loadBot,
  loadBotActivity,
  loadBotPerformanceHistory,
  pauseBot,
  resumeBot,
  STATUS_LABELS,
  stopBot,
  summarizeFills,
} from '../../../api/services/botDashboardService'
import ActivityFeed from '../../../ui/ActivityFeed'
import { PositionThesisNotes } from '../../ai/PositionThesisNotes'
import ValueChart from '../../../ui/ValueChart'
import ResearchCard from '../../../ui/ResearchCard'
import { EmergencyBanner, useEmergencyStop } from '../../../ui/Safety'
import { describeAction, describeGuards, isResearchBot } from '../../../ui/describeBot'
import { strategyDisplayName } from '../../../ui/strategyPresentation'
import { ago, dateTime, money, plural, sessionDate, shares, signedMoney, tone } from '../../../ui/format'
import { useResource } from '../../../data/useResource'

export const REFRESH_MS = 30_000
export const fmtMoney = money
const fmtWhen = dateTime
const PENDING = new Set(['queued', 'processing', 'submitted', 'partially_filled', 'needs_reconciliation'])
const MAX_WATCHED = 6

// ── 1. What does this bot do? ───────────────────────────────────────────────

function Settings({ bot }) {
  const facts = [
    ['Symbols', bot.tickers.length ? bot.tickers.join(', ') : '—'],
    ['Capital limit', bot.allocation !== null && bot.allocation !== undefined ? money(bot.allocation) : 'Not set'],
    ['Per order', bot.maxPerOrder !== null && bot.maxPerOrder !== undefined ? `Up to ${money(bot.maxPerOrder)}` : 'Not set'],
    ['Starting point', bot.strategyName ?? bot.templateName ?? (bot.templateId ? bot.templateId.replace(/^tmpl_/, '').replace(/_/g, ' ') : 'Custom')],
    ['Created', fmtWhen(bot.createdAt) || '—'],
  ]
  return (
    <section className="tl-section" id="behavior" aria-labelledby="behavior-title">
      <div className="tl-section-head">
        <h2 className="tl-section-title" id="behavior-title">Settings</h2>
      </div>
      <p className="tl-lead-sentence">{describeAction(bot)}</p>
      <dl className="tl-stats tl-stats--5 tl-stat-grid--flush" data-testid="bot-settings">
        {facts.map(([k, v]) => <div className="tl-stat" key={k}><dt>{k}</dt><dd className="tl-bot-setting">{v}</dd></div>)}
      </dl>
      <h3 className="tl-content-subheading" style={{ marginTop: 16 }}>When it trades</h3>
      <ul className="tl-rule-list" data-testid="rule-summary">{describeGuards({ ...bot, config: { ...bot.config, allocatedAmount: null, maxOrderNotional: null }, allocation: null, maxPerOrder: null }).map((g) => <li key={g}>{g}</li>)}</ul>
    </section>
  )
}

// ── 2. What is it seeing? ───────────────────────────────────────────────────

function trendText(r) {
  if (!r) return null
  if (r.regime === 'risk_on') return 'Uptrend (above its 200-day average)'
  if (r.regime === 'risk_off') return 'Downtrend (below its 200-day average)'
  return r.regime ? String(r.regime).replace(/_/g, ' ') : null
}

const WATCHED_CATEGORIES = new Set(['evaluation', 'skip', 'risk', 'signal', 'order', 'fill'])

function WhatItSees({ bot, timeline }) {
  const symbols = bot.tickers.slice(0, MAX_WATCHED)
  const [regimes, setRegimes] = useState({})
  useEffect(() => {
    let live = true
    Promise.all(symbols.map((s) => get(`/engine/regime/${encodeURIComponent(s)}`).then((d) => [s, d]).catch(() => [s, null])))
      .then((pairs) => live && setRegimes(Object.fromEntries(pairs)))
    return () => { live = false }
  }, [bot.id, symbols.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  const latestBySymbol = useMemo(() => {
    const map = new Map()
    for (const item of timeline) {
      if (item.symbol && !map.has(item.symbol) && WATCHED_CATEGORIES.has(item.category)) {
        map.set(item.symbol, item)
      }
    }
    return map
  }, [timeline])
  if (symbols.length === 0) return null
  const research = isResearchBot(bot.config)
  return (
    <section className="tl-section" aria-labelledby="seeing-title">
      <div className="tl-section-head">
        <h2 className="tl-section-title" id="seeing-title">Market data</h2>
        
      </div>
      <table className="tl-table" data-testid="watching">
        <thead><tr><th>Symbol</th><th className="r">Last close</th><th className="tl-hide-sm">Trend</th>{research && <th>Research</th>}<th>Latest check</th></tr></thead>
        <tbody>
          {symbols.map((s) => {
            const r = regimes[s]
            const last = latestBySymbol.get(s)
            return (
              <tr key={s}>
                <td className="tl-sym">{s}</td>
                <td className="r">{r?.close ? money(r.close) : '—'}<span className="tl-sub">{r?.asOf ? sessionDate(r.asOf) : ''}</span></td>
                <td className="tl-hide-sm tl-small">{trendText(r) ?? <span className="tl-muted">—</span>}</td>
                {research && <td><ResearchCard symbol={s} compact /></td>}
                <td className="tl-small">{last ? <>{last.title}<span className="tl-sub">{ago(last.at)}</span></> : <span className="tl-muted">Not checked yet</span>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {bot.tickers.length > MAX_WATCHED && <p className="tl-section-note">Showing {MAX_WATCHED} of {bot.tickers.length} symbols.</p>}
    </section>
  )
}

// ── 3. Why did it act or wait? ──────────────────────────────────────────────

function WhyItActed({ activity, status, onRetry }) {
  const { timeline, eventsAvailable, executionsAvailable } = activity
  const feedItems = useMemo(
    () => timeline.map((i) => ({ ...i, researchBot: activity.researchBot })),
    [timeline, activity.researchBot]
  )
  return (
    <section className="tl-section" aria-labelledby="activity-title">
      <div className="tl-section-head">
        <h2 className="tl-section-title" id="activity-title">Latest activity</h2>
        <button type="button" className="tl-link-btn" onClick={onRetry}>Refresh</button>
      </div>
      {!eventsAvailable && !executionsAvailable ? (
        <div className="tl-notice tl-notice--warn tl-flow-notice" role="status" data-testid="activity-unavailable">
          Activity is unavailable right now. <button type="button" className="tl-link-btn" onClick={onRetry}>Retry</button>
        </div>
      ) : (
        <>
          {!eventsAvailable && <p className="tl-section-note" data-testid="events-unavailable">Decision history unavailable.</p>}
          {!executionsAvailable && <p className="tl-section-note" data-testid="orders-unavailable">Order history unavailable.</p>}
          {timeline.length === 0 ? (
            <p className="tl-feed-empty" data-testid="activity-empty">
              No activity yet. {status === 'paused' ? 'Resume the bot to start it.' : status === 'stopped' ? '' : 'Its checks, decisions and trades appear here as it runs.'}
            </p>
          ) : (
            <ActivityFeed items={feedItems} limit={15} routine="summary" showBot={false} details={false} testId="timeline" />
          )}
        </>
      )}
    </section>
  )
}

// ── 4. What has happened? ───────────────────────────────────────────────────

function PendingOrders({ executions, onCancelled }) {
  const pending = (executions ?? []).filter((x) => PENDING.has(x.status))
  const [busy, setBusy] = useState({})
  const [errors, setErrors] = useState({})
  if (pending.length === 0) return null
  const cancel = async (x) => {
    setBusy((b) => ({ ...b, [x.id]: true }))
    setErrors((e) => ({ ...e, [x.id]: null }))
    try {
      const r = await post(`/executions/${encodeURIComponent(x.id)}/cancel`, {})
      onCancelled(r?.cancelOutcome === 'requested' ? 'Cancellation requested — the order won’t be sent, or will be cancelled at the broker.' : 'Order cancelled.')
    } catch (err) {
      setErrors((e) => ({ ...e, [x.id]: err?.code === 'NOT_CANCELLABLE' ? 'Too late to cancel — it’s already being filled.' : 'Couldn’t cancel. Try again.' }))
    } finally {
      setBusy((b) => ({ ...b, [x.id]: false }))
    }
  }
  return (
    <div data-testid="pending-orders" className="tl-flow-card">
      <h4 className="tl-rules-head">Open orders</h4>
      <ul className="tl-list">
        {pending.map((x) => (
          <li key={x.id} className="tl-mini-row">
            <span>
              <strong>{x.side === 'sell' ? 'Sell' : 'Buy'} {shares(x.quantity)} {x.symbol}</strong>
              <span className="tl-sub">{x.status === 'needs_reconciliation' ? 'Being checked' : x.status === 'queued' ? 'Waiting to be sent' : 'Sent, waiting for a fill'} · {ago(x.createdAt)}</span>
              {errors[x.id] && <span className="tl-sub tl-neg" role="alert">{errors[x.id]}</span>}
            </span>
            {x.status !== 'needs_reconciliation' && (
              <button type="button" className="tl-btn tl-btn--sm" onClick={() => cancel(x)} disabled={busy[x.id]}>{busy[x.id] ? 'Cancelling…' : 'Cancel order'}</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

const MIN_HISTORY_POINTS = 5

/** A paused copy to experiment with; opens it in the Workshop. */
export function DuplicateButton({ botId }) {
  const navigate = useNavigate()
  const [state, setState] = useState({ busy: false, error: null })
  async function duplicate() {
    setState({ busy: true, error: null })
    try {
      const copy = await post(`/bots/${encodeURIComponent(botId)}/clone`, {})
      navigate(`/bots/${copy.id}/edit`)
    } catch (err) {
      setState({ busy: false, error: err?.serverMessage || 'Couldn’t duplicate this bot.' })
    }
  }
  return (
    <>
      <button type="button" className="tl-btn tl-btn--secondary tl-bot-action" onClick={duplicate} disabled={state.busy} data-testid="duplicate-bot-btn" title="A paused copy to experiment with">
        {state.busy ? 'Duplicating…' : 'Duplicate'}
      </button>
      {state.error && <span className="tl-small tl-neg" role="alert">{state.error}</span>}
    </>
  )
}

/** The bot's latest backtest (hypothetical) beside its paper results. */
export function LatestBacktest({ botId }) {
  const [run, setRun] = useState(undefined)
  useEffect(() => {
    let live = true
    get('/backtests', { botId, limit: 1 }).then((rows) => live && setRun((Array.isArray(rows) ? rows : []).find((r) => r.status === 'succeeded') ?? null)).catch(() => live && setRun(null))
    return () => { live = false }
  }, [botId])
  if (!run) {
    return run === null ? (
      <p className="tl-section-note" data-testid="latest-backtest-none">No backtest yet. <Link to={`/bots/${botId}/edit`}>Run backtest</Link>.</p>
    ) : null
  }
  const m = run.results?.metrics ?? {}
  const pct = (n) => (n === null || n === undefined ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}%`)
  return (
    <div className="tl-section-note tl-bot-summary" data-testid="latest-backtest">
      <div className="tl-bot-summary__head">
        <span>
          <span className="tl-tag">Historical backtest</span>{' '}
          {sessionDate(run.startDate, { year: true })} – {sessionDate(run.endDate, { year: true })}{run.executionModel === 'same_close' ? ' (same-close fills)' : ''}:{' '}
          <strong className={tone(m.returnPct)}>{pct(m.returnPct)}</strong> vs buy &amp; hold {pct(run.results?.buyAndHold?.returnPct)}
          {m.maxDrawdown ? ` · max drawdown ${m.maxDrawdown.pct?.toFixed(2)}%` : ''}
          {m.winRate !== null && m.winRate !== undefined ? ` · ${Math.round(m.winRate * 100)}% of closed trades won` : ''}.
        </span>
        <Link to={`/bots/${botId}/edit`} className="tl-small" style={{ fontWeight: 550 }}>Run backtest →</Link>
      </div>
      <p className="tl-small tl-muted" style={{ margin: '6px 0 0' }}>
        These historical results are simulated. They do not predict future performance.
      </p>
    </div>
  )
}

/** P&L at each daily close, from the bot's own FIFO fills (same model as the portfolio). */
export function PerformanceHistory({ botId, winRate, closedTrades }) {
  const [h, setH] = useState(undefined) // undefined loading · null unavailable
  useEffect(() => {
    let live = true
    loadBotPerformanceHistory(botId).then((d) => live && setH(d ?? null)).catch(() => live && setH(null))
    return () => { live = false }
  }, [botId])
  if (h === undefined) return <span className="tl-skel" style={{ height: 120, marginTop: 18 }} aria-label="Loading performance history" />
  if (!h || !h.points?.length) return null
  const pts = h.points.filter((p) => p.pnl !== null)
  const dd = h.maxDrawdown
  return (
    <div className="tl-bot-history" data-testid="performance-history">
      <dl className="tl-stats tl-stats--3 tl-stat-grid--flush">
        <div className="tl-stat"><dt>Return</dt><dd className={tone(h.returnPct)} data-testid="bot-return">{h.returnPct !== null && h.returnPct !== undefined ? `${h.returnPct > 0 ? '+' : h.returnPct < 0 ? '−' : ''}${Math.abs(h.returnPct).toFixed(2)}%` : '—'}<small>{h.allocation ? `on ${money(h.allocation)} capital` : 'no set capital'}</small></dd></div>
        <div className="tl-stat"><dt>Max drawdown</dt><dd data-testid="bot-drawdown">{dd ? `−${money(dd.amount)}` : '—'}<small>{dd ? `${dd.pct !== null ? `${dd.pct.toFixed(2)}% · ` : ''}${sessionDate(dd.peakDate)} → ${sessionDate(dd.troughDate)}` : 'Insufficient history'}</small></dd></div>
        <div className="tl-stat"><dt>Win rate</dt><dd data-testid="bot-win-rate">{winRate !== null && winRate !== undefined ? `${Math.round(winRate * 100)}%` : '—'}<small>{closedTrades ? `of ${plural(closedTrades, 'closed trade')}` : 'no closed trades yet'}</small></dd></div>
      </dl>
      {pts.length >= MIN_HISTORY_POINTS ? (
        <>
          <ValueChart points={pts.map((p) => ({ t: p.date, v: p.pnl }))} markers={h.points.filter((p) => p.fills > 0).map((p) => ({ t: p.date, kind: 'buy', label: plural(p.fills, 'fill') }))}
            baseline={0} baselineLabel="Break-even" height={180} label="Bot P&L at each daily close" />
          <p className="tl-chart-caption">P&amp;L at each daily close since its first fill (net of fees). Dots mark days with fills.</p>
        </>
      ) : (
        <p className="tl-chart-caption">A P&amp;L chart appears after {MIN_HISTORY_POINTS} sessions ({pts.length} so far).</p>
      )}
    </div>
  )
}

function holdingsValue(positions) {
  const priced = positions.filter((x) => x.currentPrice !== null && x.currentPrice !== undefined)
  return priced.length === positions.length ? priced.reduce((n, x) => n + x.quantity * x.currentPrice, 0) : null
}

function Performance({ bot, fills }) {
  const p = bot.performance
  const positions = Object.values(bot.openPositions ?? {})
  const value = holdingsValue(positions)
  return (
    <section className="tl-section" id="impact" aria-labelledby="perf-title">
      <div className="tl-section-head"><h2 className="tl-section-title" id="perf-title">Performance</h2></div>
      <dl className="tl-stats tl-stats--4 tl-stat-grid--flush" data-testid="performance">
        <div className="tl-stat">
          <dt>Holdings value</dt>
          <dd data-testid="holdings-value">{positions.length === 0 ? money(0) : value !== null ? money(value) : '—'}<small>{positions.length ? plural(positions.length, 'holding') : 'All cash'}</small></dd>
        </div>
        <div className="tl-stat">
          <dt>P&amp;L</dt>
          <dd className={tone(p?.total)}>{p && p.total !== null ? signedMoney(p.total) : '—'}<small>{!p ? 'No trades yet' : p.total === null ? 'Waiting for a price' : `${signedMoney(p.realized)} realized`}</small></dd>
        </div>
        <div className="tl-stat">
          <dt>Capital in use</dt>
          <dd data-testid="capital-in-use">{bot.capitalInUse !== null ? money(bot.capitalInUse) : '—'}<small>of <span data-testid="capital-allocation">{bot.allocation !== null && bot.allocation !== undefined ? money(bot.allocation) : 'no set capital'}</span></small></dd>
        </div>
        <div className="tl-stat">
          <dt>Filled orders</dt>
          <dd data-testid="fill-summary">{fills ? plural(fills.filledOrders, 'fill') : '—'}<small>{fills?.costs > 0 ? `${money(fills.costs)} in fees` : 'no fees'}</small></dd>
        </div>
      </dl>
      {p && <PerformanceHistory botId={bot.id} winRate={p.winRate} closedTrades={p.closedTrades} />}
      {!isResearchBot(bot.config) && <LatestBacktest botId={bot.id} />}
      {p?.valuation?.simulated && (
        <p className="tl-section-note" data-testid="performance-valuation">
          Valued at the {[...new Set(Object.values(p.valuation.sessions ?? {}))].map((s) => sessionDate(s)).join(', ')} close · simulated fills.
        </p>
      )}
    </section>
  )
}

function Holdings({ bot }) {
  const positions = Object.values(bot.openPositions ?? {})
  return (
    <section className="tl-section" id="holdings" aria-labelledby="holdings-title">
      <div className="tl-section-head"><h2 className="tl-section-title" id="holdings-title">Holdings{positions.length > 0 && <span className="tl-count">{positions.length}</span>}</h2></div>
      {positions.length === 0 ? <p className="tl-feed-empty" data-testid="bot-holdings-empty">No holdings. This bot’s capital is unused.</p> : (
        <table className="tl-table tl-flow-metrics" data-testid="bot-holdings-table">
          <thead><tr><th>Holding</th><th className="r">Shares</th><th className="r tl-hide-sm">Avg cost</th><th className="r tl-hide-sm">Last close</th><th className="r">Value</th><th className="r">Return</th></tr></thead>
          <tbody>
            {positions.map((x) => (
              <tr key={x.ticker}>
                <td><Link className="tl-sym" to={`/portfolio?holding=${encodeURIComponent(x.ticker)}`}>{x.ticker}</Link></td>
                <td className="r">{shares(x.quantity)}</td>
                <td className="r tl-hide-sm">{money(x.avgPrice)}</td>
                <td className="r tl-hide-sm">{money(x.currentPrice)}</td>
                <td className="r">{x.currentPrice !== null && x.currentPrice !== undefined ? money(x.quantity * x.currentPrice) : '—'}</td>
                <td className={`r ${tone(x.unrealizedPnl)}`}>{signedMoney(x.unrealizedPnl)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {Array.isArray(bot.positionTheses) && bot.positionTheses.length > 0 && (
        <PositionThesisNotes
          positions={positions.map(position => ({
            symbol: position.ticker,
            whyOpen: bot.positionTheses.find(row => row.status === 'open' && row.symbol === position.ticker)?.whyOpen
          }))}
          theses={bot.positionTheses}
        />
      )}
    </section>
  )
}

function Transactions({ activity, onCancelled }) {
  const filled = (activity.executions ?? []).filter((x) => x.filledQuantity > 0)
    .sort((a, b) => new Date(b.filledAt ?? b.createdAt ?? 0) - new Date(a.filledAt ?? a.createdAt ?? 0))
  return (
    <section className="tl-section" id="transactions" aria-labelledby="transactions-title">
      <div className="tl-section-head"><h2 className="tl-section-title" id="transactions-title">Transactions{filled.length > 0 && <span className="tl-count">{filled.length}</span>}</h2></div>
      <PendingOrders executions={activity.executions} onCancelled={onCancelled} />
      {!activity.executionsAvailable ? <p className="tl-section-note" data-testid="transactions-unavailable">Transaction history is unavailable right now.</p>
        : filled.length === 0 ? <p className="tl-feed-empty" data-testid="bot-transactions-empty">No trades yet.</p> : (
          <table className="tl-table" data-testid="bot-transactions-table">
            <thead><tr><th>Date</th><th>Trade</th><th className="r">Shares</th><th className="r">Price</th><th className="r">Value</th></tr></thead>
            <tbody>
              {filled.map((x) => (
                <tr key={x.id}>
                  <td>{x.replaySession ? sessionDate(x.replaySession, { year: true }) : fmtWhen(x.filledAt ?? x.createdAt)}</td>
                  <td><span className={x.side === 'sell' ? 'tl-neg' : 'tl-pos'}>{x.side === 'sell' ? 'Sell' : 'Buy'}</span> {x.symbol}</td>
                  <td className="r">{shares(x.filledQuantity)}</td>
                  <td className="r">{money(x.filledPrice)}</td>
                  <td className="r">{money(x.filledQuantity * x.filledPrice)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </section>
  )
}

function StopSheet({ bot, onClose, onStopped }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await stopBot(bot.id)
      onStopped()
    } catch (e) {
      setError(controlErrorMessage(e, 'stop'))
      setBusy(false)
    }
  }
  return (
    <Sheet
      title={`Stop ${strategyDisplayName({ templateId: bot.templateId, name: bot.name })}?`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="tl-btn" onClick={onClose} disabled={busy}>Keep bot</button>
          <button type="button" className="tl-btn tl-btn--danger-solid" onClick={confirm} disabled={busy}>{busy ? 'Stopping…' : 'Stop bot'}</button>
        </>
      }
    >
      <p style={{ margin: 0 }}>The bot will stop placing new orders. Its history remains.</p>
      <p className="tl-help" style={{ marginTop: 8 }}>Stopping doesn’t cancel orders already sent. Existing orders and holdings remain unchanged.</p>
      {error && <div className="tl-notice tl-notice--error" role="alert" style={{ marginTop: 12 }}>{error}</div>}
    </Sheet>
  )
}

// ── Page ────────────────────────────────────────────────────────────────────

const ACTIVITY_UNAVAILABLE = Object.freeze({ timeline: [], eventsAvailable: false, executionsAvailable: false, executions: null })

export default function BotDashboard() {
  const { botId } = useParams()
  const location = useLocation()
  const [busy, setBusy] = useState(false)
  const [controlError, setControlError] = useState(null)
  const [sheet, setSheet] = useState(null) // 'stop' | null
  const [notice, setNotice] = useState(location.state?.created ? 'Your bot was created and is running on simulated money. You can pause it anytime.' : null)
  const { stop, clear } = useEmergencyStop()

  // The "created" confirmation is one-time: drop it from history so a reload doesn't repeat it.
  useEffect(() => {
    if (location.state?.created) window.history.replaceState({ ...window.history.state, usr: { ...location.state, created: false } }, '')
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // The bot is read once; its activity is polled while it runs. Both are shared, account-scoped
  // reads, so a late answer for another bot (or another account) never lands on this page.
  const botRes = useResource(`bots/${botId}`, ({ signal }) => loadBot(botId, { signal }), { scope: 'account' })
  const bot = botRes.data?.bot ?? null
  const running = Boolean(bot && !bot.stopped && bot.enabled)
  const activityRes = useResource(`bots/${botId}/activity`, ({ signal }) => loadBotActivity(botId, { signal }), {
    scope: 'account',
    enabled: Boolean(bot),
    refreshMs: running ? REFRESH_MS : 0,
  })
  // loadBotActivity reports missing parts itself; a thrown error still leaves a readable page.
  const activity = activityRes.data ?? (activityRes.error ? ACTIVITY_UNAVAILABLE : undefined)
  const { refresh: refreshBot, mutate: mutateBot } = botRes
  const { refresh: refreshActivity } = activityRes
  const reload = useCallback(() => Promise.all([refreshBot(), refreshActivity()]), [refreshBot, refreshActivity])
  const loading = botRes.loading || (!bot && botRes.refreshing) || Boolean(bot && activity === undefined)

  useEffect(() => {
    if (!loading && location.state?.focus === 'behavior') document.getElementById('behavior')?.scrollIntoView?.({ block: 'start' })
  }, [loading]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (location.state?.updated) {
      setNotice('Changes saved. They apply from the bot’s next check.')
      reload()
    }
  }, [location.state?.updated]) // eslint-disable-line react-hooks/exhaustive-deps

  const status = useMemo(() => (bot && activity ? deriveStatus(bot, activity.timeline) : null), [bot, activity])
  const fills = useMemo(() => (activity ? summarizeFills(activity.executions) : null), [activity])

  const patchBot = (patch) => mutateBot((current) => (current?.bot ? { ...current, bot: { ...current.bot, ...patch } } : current))

  const toggle = async () => {
    const action = bot.enabled ? 'pause' : 'resume'
    setBusy(true)
    setControlError(null)
    setNotice(null)
    try {
      await (action === 'pause' ? pauseBot(botId) : resumeBot(botId))
      patchBot({ enabled: action === 'resume' })
      setNotice(action === 'pause' ? 'Paused. The bot won’t place new orders until you resume it.' : 'Resumed. The bot is running again.')
    } catch (e) {
      setControlError(controlErrorMessage(e, action))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <main className="tl-page" aria-busy="true">
        <div data-testid="bot-loading" aria-hidden="true">
          <span className="tl-skel" style={{ width: 90, height: 14 }} />
          <span className="tl-skel" style={{ width: 300, height: 34, marginTop: 18 }} />
          <span className="tl-skel" style={{ height: 76, marginTop: 28 }} />
          <span className="tl-skel" style={{ height: 220, marginTop: 40 }} />
        </div>
      </main>
    )
  }

  const back = { to: '/profile/bots', label: 'Bots' }

  if (!bot) {
    return (
      <main className="tl-page">
        <Link to={back.to} className="tl-back">← {back.label}</Link>
        <h1 className="tl-title">{botRes.data?.notFound ? 'Bot not found' : 'Bot unavailable'}</h1>
        <p className="tl-lede">{botRes.data?.notFound ? 'This bot doesn’t exist or isn’t yours.' : (botRes.data?.error ?? 'We couldn’t load this bot.')}</p>
        <div className="tl-detail-actions">
          {!botRes.data?.notFound && <button type="button" className="tl-btn tl-btn--primary" onClick={reload}>Retry</button>}
          <Link to="/profile/bots" className="tl-btn">Go to Bots</Link>
        </div>
      </main>
    )
  }

  const name = strategyDisplayName({ templateId: bot.templateId, name: bot.name })
  const latestError = status === 'error' ? activity.timeline[0] : null
  const research = isResearchBot(bot.config)

  return (
    <main className="tl-page">
      <EmergencyBanner stop={stop} onClear={clear} />
      <Link to={back.to} className="tl-back">← {back.label}</Link>

      <PageIdentity
        title={name}
        description={`${research ? 'Follows research signals' : 'Rule-based'} · ${bot.tickers.length ? bot.tickers.join(', ') : 'no symbols set'}`}
        tags={<span className={`tl-status tl-status--${status}`} data-testid="bot-status">{STATUS_LABELS[status] ?? status}</span>}
        action={!bot.stopped ? (
          <div className="tl-action-row tl-bot-actions">
            <Link to={`/bots/${bot.id}/edit`} className="tl-btn tl-btn--secondary tl-bot-action" data-testid="edit-bot-btn">Edit</Link>
            <button type="button" className="tl-btn tl-btn--secondary tl-bot-action" onClick={toggle} disabled={busy}>
              {busy ? 'Saving…' : bot.enabled ? 'Pause' : 'Resume'}
            </button>
            <DuplicateButton botId={bot.id} />
            <button type="button" className="tl-btn tl-btn--danger tl-bot-action" onClick={() => setSheet('stop')} disabled={busy}>Stop</button>
          </div>
        ) : null}
      />

      {bot.stopped && <div className="tl-notice">This bot is stopped and won’t place new orders. Its history stays here. <Link to="/bots/new">Create a new bot</Link></div>}
      {controlError && <div className="tl-notice tl-notice--error" role="alert">{controlError}</div>}
      {notice && !controlError && <div className="tl-notice tl-notice--success" role="status">{notice}</div>}
      {latestError && (
        <div className="tl-notice tl-notice--warn" role="status" data-testid="error-banner">
          <span><strong>{latestError.title}.</strong> {latestError.explanation} {bot.enabled && 'The bot is still on; you can pause it while this is investigated.'}</span>
        </div>
      )}

      <Performance bot={bot} fills={fills} />
      <Holdings bot={bot} />
      <Transactions activity={activity} onCancelled={(msg) => { setNotice(msg); refreshActivity() }} />
      <Settings bot={bot} />
      <WhyItActed activity={{ ...activity, researchBot: research }} status={status} onRetry={refreshActivity} />
      <WhatItSees bot={bot} timeline={activity.timeline} />

      {sheet === 'stop' && (
        <StopSheet
          bot={bot}
          onClose={() => setSheet(null)}
          onStopped={() => {
            patchBot({ stopped: true, enabled: false })
            setSheet(null)
            setNotice('Stopped. The bot won’t place new orders.')
          }}
        />
      )}
    </main>
  )
}
