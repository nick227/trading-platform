// Live (L1): the active ticker's full-width chart with the plan lines of the block Live follows, and a quiet
// Context strip of the facts affecting this trade right now. The trade itself is managed in the right rail (the
// same morphing Details card as Schedule). Spread stays hidden until full-market (SIP) quotes are wired.
import { useEffect, useRef, useState } from 'react'
import { BrokerBanner } from './BrokerBanner.jsx'
import { SHORT_CAVEAT } from './brokerSync.js'
import { usePolling } from './api.js'
import { LiveChart } from './LiveChart.jsx'
import { ctTime, dollars, price } from './format.js'
import { activeTradeSymbols, planFor, sortLiveTickers } from './live.js'
import { nextEarnings, openHeat } from './phase.js'
import { Gloss } from './Gloss.jsx'
import { Review } from './Review.jsx'
import { RegimeBackdropTag } from './components/RegimeBackdropTag.jsx'
import { stepBackText } from './TopBar.jsx'
import { useAction } from './actionsUi.jsx'
import { buildSampleChart } from './sampleDay.js'
import { money, positionOf, MOVING_LEVEL } from '../../../server/src/v2/explain.js'

const dayName = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })

function feedStatusBadge(feed, live) {
  if (!live) return null
  const st = feed?.state ?? 'NO_FEED'
  const ageSec = feed?.ageMs != null ? Math.round(feed.ageMs / 1000) : null
  if (st === 'LIVE') return { cls: 'feed-LIVE', text: 'LIVE · IEX' }
  if (st === 'DELAYED') return { cls: 'feed-DELAYED', text: 'DELAYED · 15s' }
  if (st === 'STALE') return { cls: 'feed-STALE', text: `STALE${ageSec != null ? ` · ${ageSec}s ago` : ''} · not watching` }
  return { cls: 'feed-NO_FEED', text: 'NO FEED · not watching' }
}

function sessionNote(day, live) {
  const s = day?.session
  if (!s) return ''
  if (live) return ''
  if (s === day.today) return 'Market closed'
  return s > day.today ? `Upcoming · ${dayName(s)} — no prices yet` : `Replay · ${dayName(s)}`
}

const STATE_LABEL = { in_trade: 'In trade', watching: 'Watching', planned: 'Scheduled' }

function TickerTabs({ day, ticker, onTicker }) {
  const symbols = sortLiveTickers(day?.feed?.symbols ?? [], day)
  const stateOf = (sym) => {
    const states = (day?.events ?? []).filter((e) => e.symbol === sym).map((e) => e.state)
    return ['in_trade', 'watching', 'planned'].find((s) => states.includes(s)) ?? null
  }
  const row = useRef(null)
  const activeIdx = Math.max(0, symbols.findIndex((s) => s.symbol === ticker))
  // With 15 tickers the row scrolls: keep the active one in view.
  useEffect(() => { row.current?.querySelector?.('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }) }, [ticker, symbols.length])
  const onKeyDown = (e, idx) => {
    if (!symbols.length) return
    let next = null
    if (e.key === 'ArrowRight') next = (idx + 1) % symbols.length
    else if (e.key === 'ArrowLeft') next = (idx - 1 + symbols.length) % symbols.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = symbols.length - 1
    if (next == null) return
    e.preventDefault()
    onTicker(symbols[next].symbol)
    row.current?.querySelectorAll?.('[role="tab"]')?.[next]?.focus?.()
  }
  return (
    <div className="ticker-tabs" role="tablist" aria-label="Ticker" ref={row}>
      {symbols.map((s, idx) => {
        const st = stateOf(s.symbol)
        const selected = s.symbol === ticker
        return (
          <button key={s.symbol} type="button" role="tab" aria-selected={selected} aria-controls="live-tabpanel"
            tabIndex={idx === activeIdx ? 0 : -1}
            className={selected ? 'on' : ''} onClick={() => onTicker(s.symbol)} onKeyDown={(e) => onKeyDown(e, idx)}>
            <span className="sym">{s.symbol}</span>
            {s.lastPrice != null && <span className="muted tiny">{price(s.lastPrice)}</span>}
            {s.slot === 'polling' && <span className="muted tiny" title="Past the 30-stock live limit: checked every 15 s">delayed</span>}
            {s.radar && s.slot !== 'polling' && <span className="muted tiny" title="Radar: priced while it’s open in Live">radar</span>}
            {st && (
              <>
                <span className={`state-dot state-${st}`} title={STATE_LABEL[st]} aria-hidden="true" />
                <span className={`ticker-tab-state state-${st}`}>{STATE_LABEL[st]}</span>
              </>
            )}
          </button>
        )
      })}
    </div>
  )
}

const shortDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })

/** Plain-language summary of Alpha Engine's multi-session backdrop (range + base rate + regime). */
function aeBackdropView({ sym, aeContext, aeError, aeLoading }) {
  const covered = !(sym && (sym.tier ? sym.tier !== 'core' : sym.earningsChecked === false))
    && aeContext?.covered !== false
    && aeContext?.status !== 'not_covered'
  if (!covered) {
    return { main: 'Not checked · Core 10 only', sub: null, title: 'Alpha Engine backdrop covers the core 10 symbols only' }
  }
  if (aeLoading && !aeContext && !aeError) {
    return { main: '—', sub: null, title: 'Loading Alpha Engine multi-session backdrop' }
  }
  if (aeError || aeContext?.status === 'unavailable') {
    return {
      main: 'Couldn’t check',
      sub: aeContext?.reason === 'timeout' ? 'Timed out' : null,
      title: 'Alpha Engine multi-session backdrop couldn’t be reached right now',
    }
  }
  if (!aeContext) {
    return { main: '—', sub: null, title: 'Alpha Engine multi-session backdrop (validated range and historical base rate)' }
  }
  const pr = aeContext.priceRange
  const br = aeContext.baseRate
  const reg = aeContext.regime
  if (!pr && !br && !reg) {
    return { main: 'Couldn’t check', sub: null, title: 'Alpha Engine multi-session backdrop has no data for this session' }
  }
  let main
  let sub = null
  if (pr?.lower80 != null && pr?.upper80 != null) {
    main = `5d 80%: ${price(pr.lower80)} – ${price(pr.upper80)}`
    if (br?.pctUp != null) sub = `Base rate: ${br.pctUp}% up (5d, n=${br.episodes})`
    else if (br?.insufficient) sub = `Base rate: low sample (n=${br.episodes})`
    else if (reg?.label) sub = `Regime: ${reg.label}`
    else if (pr.width80Pct != null) sub = `±${(pr.width80Pct / 2).toFixed(1)}% width`
  } else if (br?.pctUp != null) {
    main = `Base rate: ${br.pctUp}% up (5d)`
    sub = `n=${br.episodes}${reg?.label ? ` · ${reg.label}` : ''}`
  } else if (br?.insufficient) {
    main = `Low sample (n=${br.episodes})`
    sub = reg?.label ? `Regime: ${reg.label}` : 'No 5d ETF range'
  } else {
    main = `Regime: ${reg.label}`
    sub = 'Multi-session daily bars'
  }
  const title = [
    aeContext.asOfSession ? `As of ${shortDate(aeContext.asOfSession)}` : null,
    pr?.coverage80Pct != null ? `historical 80% range held ${pr.coverage80Pct}% across stocks` : null,
    br?.summary ?? null,
    'Multi-session Alpha Engine backdrop — separate from intraday IEX levels',
  ].filter(Boolean).join('. ')
  return { main, sub, title }
}

/** Measured facts only — each stat says where it comes from in its tooltip. */
export function ContextStrip({ day, ticker, levels, aeContext = null, aeError = null, aeLoading = false }) {
  const five = levels?.fiveDay
  const earn = nextEarnings(day, ticker)
  const heat = openHeat(day)
  const sym = day?.feed?.symbols?.find((s) => s.symbol === ticker)
  const earningsCovered = !sym || sym.earningsChecked !== false
  const aeCovered = !(sym && (sym.tier ? sym.tier !== 'core' : sym.earningsChecked === false))
    && aeContext?.covered !== false
    && aeContext?.status !== 'not_covered'
  const ae = aeBackdropView({ sym, aeContext, aeError, aeLoading })
  const regimeTag = !aeCovered
    ? { status: 'not_checked', detail: 'Core 10 only · AE daily bars', tone: 'neutral' }
    : aeContext?.status === 'available'
      ? (aeContext.regimeTag ?? (aeContext.regime?.label ? {
        status: 'available',
        label: `${aeContext.regime.label.charAt(0).toUpperCase()}${aeContext.regime.label.slice(1)}`,
        detail: 'AE daily · descriptive, not a forecast',
        tone: aeContext.regime.label === 'uptrend' ? 'up' : aeContext.regime.label === 'downtrend' ? 'down' : 'warn',
        asOfSession: aeContext.asOfSession ?? null,
      } : null))
      : null
  return (
    <dl className="context-strip" aria-label="Context">
      <div title={five ? `Highest high and lowest low of the 5 sessions before this one (${shortDate(five.sessions[0].d)} – ${shortDate(five.sessions.at(-1).d)}), SIP daily bars` : 'Needs daily history'}>
        <dt>5 days <Gloss term="fiveDay" /></dt><dd>{five ? `${price(five.low)} – ${price(five.high)}` : '—'}</dd>
      </div>
      <div title={levels?.typicalSessions ? `Average high-to-low over the last ${levels.typicalSessions} sessions` : 'Needs daily history'}>
        <dt>Typical day <Gloss term="typicalDay" /></dt><dd>{levels?.typicalRange != null ? `${price(levels.typicalRange)} high-to-low` : '—'}</dd>
      </div>
      <div title={earningsCovered ? 'Earnings dates from Alpha Engine (FMP calendar); time of day isn’t given' : 'Earnings dates cover the core 10 only for now'}>
        <dt>Earnings</dt>
        <dd className={earn?.days != null && earn.days <= 3 ? 'warn' : ''}>
          {!earningsCovered ? 'Not checked' : earn == null ? 'Couldn’t check' : earn.date == null ? 'None in the next 90 days' : earn.days === 0 ? 'Today' : `${shortDate(earn.date)} · ${earn.days} day${earn.days === 1 ? '' : 's'}`}
        </dd>
      </div>
      <div title="What your open trades lose if every stop hits, against today’s loss budget left">
        <dt>Open heat <Gloss term="openHeat" /></dt>
        <dd className={heat.budgetLeftCents != null && heat.cents > heat.budgetLeftCents ? 'warn' : ''}>
          {heat.trades ? `${dollars(heat.cents)} at stake` : 'No open trades'}
          {heat.budgetLeftCents != null && <span className="sub muted">{heat.trades ? `${heat.trades} open · ` : ''}{dollars(heat.budgetLeftCents)} loss budget left</span>}
        </dd>
      </div>
      <div title={ae.title} data-testid="context-ae-backdrop">
        <dt>Backdrop (AE) <Gloss term="aeBackdrop" /></dt>
        <dd>
          {!aeCovered ? (
            <RegimeBackdropTag regimeTag={regimeTag} compact />
          ) : (
            <>
              {ae.main}
              {ae.sub && <> <span className="sub muted">{ae.sub}</span></>}
              {regimeTag && <> <RegimeBackdropTag regimeTag={regimeTag} compact /></>}
            </>
          )}
        </dd>
      </div>
    </dl>
  )
}

/** The block Live follows, as a full event (with fills), or null. */
function followedEvent(day, selected) {
  return selected?.id?.startsWith('event:') ? day?.events?.find((e) => `event:${e.id}` === selected.id) ?? null : null
}

const PLAN_PILL = {
  planned: { label: 'Scheduled', tone: 'plain' },
  watching: { label: 'Watching', tone: 'warn' },
  in_trade: { label: 'In trade', tone: 'live' },
  done: { label: 'Closed', tone: 'plain' },
}

/** Compact above-the-chart trade plan & 1-click primary action strip for LiveView. */
function LivePlanStrip({ day, event, prediction, feed, live, actions, onFocusTrade }) {
  const { busy, error, run } = useAction()
  const v = event?.current ?? null
  const isPast = Boolean(day?.session && day?.today && day.session < day.today)
  const livePrice = live && feed?.state === 'LIVE' && feed?.lastPrice != null ? Number(feed.lastPrice) : null
  const stepBack = stepBackText(day?.risk, day?.now)

  if (event && v) {
    const pill = PLAN_PILL[event.state] ?? { label: event.state, tone: 'plain' }
    const entry = v.entryPrice != null ? Number(v.entryPrice) : null
    const stop = v.stopPrice != null ? Number(v.stopPrice) : null
    const goal = v.goalPrice != null ? Number(v.goalPrice) : null
    const winLabel = v.windowStartAt ? `${ctTime(v.windowStartAt)}${v.windowEndAt ? `–${ctTime(v.windowEndAt)}` : ''}` : null
    const pos = event.state === 'in_trade' ? positionOf(event.fills ?? [], entry, stop) : null
    const p = event.predictionId ? day?.plan?.predictions?.find((x) => x.id === event.predictionId) : null
    const moving = p ? MOVING_LEVEL.has(p.setupId) : false
    const windowOpen = v.windowEndAt ? Date.parse(day?.now ?? 0) < Date.parse(v.windowEndAt) : true
    const canArm = event.state === 'planned' && !isPast && windowOpen && !moving && !stepBack && Boolean(v.sizedQty)
    const proxText = livePrice != null && entry != null && ['planned', 'watching'].includes(event.state)
      ? (livePrice >= entry ? 'At/above entry' : `${price(entry - livePrice)} away`)
      : null
    const unrealized = pos && pos.openQty > 0 && livePrice != null
      ? Math.round((livePrice - pos.buy) * pos.openQty * 100)
      : null

    return (
      <div className="live-plan-strip" role="region" aria-label="Active trade plan">
        <div className="live-plan-metrics tabular-nums">
          <span className={`badge pill-${pill.tone}`}>{pill.label}</span>
          {winLabel && <span className="muted small">{winLabel}</span>}
          {entry != null && <span>Entry <strong>{price(entry)}</strong></span>}
          {proxText && <span className={`live-plan-prox${livePrice >= entry ? ' up' : ' muted'}`}>{proxText}</span>}
          {stop != null && <span className="muted">Stop {price(stop)}</span>}
          {goal != null && <span className="muted">Target {price(goal)}</span>}
          {unrealized != null
            ? <strong className={unrealized >= 0 ? 'up' : 'down'}>{money(unrealized, { signed: true })}</strong>
            : v.sizedQty != null && <span className="muted">{v.sizedQty} sh</span>}
        </div>
        <div className="live-plan-actions">
          {canArm && actions?.setState && (
            <button type="button" className="btn go small" disabled={busy} onClick={() => run(() => actions.setState(event.id, 'watching'))}>Watch</button>
          )}
          {event.state === 'watching' && (
            <>
              <button type="button" className="btn primary small" disabled={busy} onClick={() => onFocusTrade?.(event)}>Log fill</button>
              {actions?.setState && (
                <button type="button" className="btn outline small" disabled={busy} onClick={() => run(() => actions.setState(event.id, 'planned'))}>Pause</button>
              )}
            </>
          )}
          {event.state === 'in_trade' && (
            <button type="button" className="btn primary small" disabled={busy} onClick={() => onFocusTrade?.(event)}>Log fill</button>
          )}
        </div>
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    )
  }

  if (!event && prediction) {
    const lv = prediction.resolved ?? prediction.rules ?? {}
    const entry = lv.entry != null ? Number(lv.entry) : null
    const stop = lv.stop != null ? Number(lv.stop) : null
    const goal = lv.goal != null ? Number(lv.goal) : null
    const winLabel = prediction.windowStartAt ? `${ctTime(prediction.windowStartAt)}${prediction.windowEndAt ? `–${ctTime(prediction.windowEndAt)}` : ''}` : null
    return (
      <div className="live-plan-strip" role="region" aria-label="Active trade plan">
        <div className="live-plan-metrics tabular-nums">
          <span className="badge pill-idea">Idea</span>
          {winLabel && <span className="muted small">{winLabel}</span>}
          {entry != null && <span>Entry <strong>{price(entry)}</strong></span>}
          {stop != null && <span className="muted">Stop {price(stop)}</span>}
          {goal != null && <span className="muted">Target {price(goal)}</span>}
        </div>
        {actions?.plan && (
          <div className="live-plan-actions">
            <button type="button" className="btn primary small" disabled={busy} onClick={() => run(() => actions.plan(prediction.id))}>+ Schedule</button>
          </div>
        )}
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    )
  }
  return null
}

export function LiveView({
  day,
  ticker,
  onTicker,
  selected,
  actions,
  onScheduleTicker = null,
  onGoSchedule = null,
  onFocusTrade = null,
}) {
  const session = day?.session
  const isSample = Boolean(day?.isSample)
  const live = Boolean(day?.marketOpen && session === day?.today)
  const chart = usePolling(!isSample && ticker && session ? '/v2/chart' : null, { symbol: ticker, session }, live ? 5_000 : 0)
  const chartData = isSample ? buildSampleChart(ticker, session) : chart.data
  const [minutes, setMinutes] = useState(null)
  const [showPath, setShowPath] = useState(false)
  const plan = planFor(day, selected)
  const feed = day?.feed?.symbols?.find((s) => s.symbol === ticker)
  const aeCovered = !isSample && (!feed || (feed.tier ? feed.tier === 'core' : feed.earningsChecked !== false))
  const ae = usePolling(ticker && session && aeCovered ? '/v2/market-context' : null, { symbol: ticker, session }, 0)
  const event = followedEvent(day, selected)
  const prediction = !event ? (selected?.prediction ?? null) : null
  const closed = event && event.state === 'done' && (event.fills ?? []).some((f) => f.side === 'sell')
  const [drawerOpen, setDrawerOpen] = useState(true)
  const activeSymbols = activeTradeSymbols(day)
  const canScheduleHere = Boolean(onScheduleTicker && ticker && day?.calendar && day.session >= day.today)
  const feedBadge = feedStatusBadge(feed, live)
  const priceStale = live && feed?.state !== 'LIVE'
  return (
    <section className="panel live" aria-label="Live">
      <TickerTabs day={day} ticker={ticker} onTicker={onTicker} />
      <div id="live-tabpanel" role="tabpanel" className="live-tabpanel" aria-label={ticker ? `${ticker} live chart` : 'Live chart'}>
      <div className="live-head">
        <h2>{ticker ?? '—'}</h2>
        {feed?.lastPrice != null && <strong className={`live-price${priceStale ? ' stale' : ''}`}>{price(feed.lastPrice)}</strong>}
        {feedBadge && <span className={`feed-pill feed-inline ${feedBadge.cls}`}><span className="dot" aria-hidden="true" />{feedBadge.text}</span>}
        {sessionNote(day, live) && <span className="muted small">{sessionNote(day, live)}</span>}
        <div className="spacer" />
        {plan && (
          <label className="path-toggle"><input type="checkbox" checked={showPath} onChange={(e) => setShowPath(e.target.checked)} />Show illustrative path</label>
        )}
        <div className="seg small" role="group" aria-label="Candle size">
          {[[null, 'Auto'], [1, '1m'], [5, '5m']].map(([v, label]) => (
            <button key={label} type="button" aria-pressed={minutes === v} className={minutes === v ? 'on' : ''} onClick={() => setMinutes(v)}>{label}</button>
          ))}
        </div>
      </div>
      {(day?.broker?.positions ?? []).filter((p) => p.symbol === ticker && p.banner).map((p) => (
        <BrokerBanner key={p.id} position={p} actions={actions} />
      ))}
      {event?.shortUntracked && <p className="budget-warn small live-foot" role="note">{SHORT_CAVEAT}</p>}
      <LivePlanStrip day={day} event={event} prediction={prediction} feed={feed} live={live} actions={actions} onFocusTrade={onFocusTrade} />
      {!plan && !event && (
        <div className="live-empty-bar" role="status">
          <div className="live-empty-copy">
            <strong>{activeSymbols.length > 0 ? `No trade scheduled for ${ticker || 'this stock'} yet.` : 'No trades scheduled for this session yet.'}</strong>
            {activeSymbols.length > 0 && (
              <div className="live-empty-jumps">
                <span className="muted small">Active today:</span>
                {activeSymbols.map((item) => (
                  <button key={item.symbol} type="button" className="preset-chip" onClick={() => onTicker(item.symbol)}>
                    {item.symbol} · {STATE_LABEL[item.state]}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="live-empty-actions">
            {canScheduleHere && (
              <button type="button" className="btn primary small" onClick={() => onScheduleTicker(ticker)}>+ Schedule {ticker}</button>
            )}
            {onGoSchedule && (
              <button type="button" className="btn outline small" onClick={onGoSchedule}>Open Schedule →</button>
            )}
          </div>
        </div>
      )}
      <LiveChart chart={chartData} plan={plan} showPath={Boolean(plan) && showPath} minutes={minutes}
        nowMs={live ? Date.parse(day.now) : null} lastPrice={live && feed?.state === 'LIVE' ? feed.lastPrice : null}
        fills={event?.fills ?? []} loading={!isSample && chart.loading} error={!isSample && chart.error} />
      <ContextStrip day={day} ticker={ticker} levels={chartData?.levels} aeContext={aeCovered ? ae.data : null} aeError={aeCovered ? ae.error : null} aeLoading={aeCovered ? ae.loading : false} />
      {closed && (
        <div className={`review-drawer${drawerOpen ? ' open' : ''}`}>
          <button type="button" className="drawer-handle" aria-expanded={drawerOpen} onClick={() => setDrawerOpen((x) => !x)}>
            {drawerOpen ? 'Hide review' : 'Show review'}
          </button>
          {drawerOpen && <Review event={event} day={day} bars={chartData?.bars ?? null} feed={chartData?.feed ?? null} actions={actions} />}
        </div>
      )}
      {showPath && plan && <p className="muted small live-foot">Dashed path is an illustrative shape, not a forecast.</p>}
      </div>
    </section>
  )
}
