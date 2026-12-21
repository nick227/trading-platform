import { useState } from 'react'
import { usePolling } from './api.js'
import { CandleChart, LEVEL_LINES } from './CandleChart.jsx'
import { ctMinutes, ctTime, dollars, FEED_SENTENCE, FEED_LABEL, longDate, minutesLabel, price, setupName } from './format.js'
import { budgetText } from './TopBar.jsx'
import { evidenceSentence, sizeLong } from './sizing.js'
import { gamePlanRows, STATE_LABEL } from './gamePlan.js'

const SKIP_REASONS = [['news', 'News'], ['chop', 'Choppy'], ['late', 'Too late'], ['other', 'Other']]
const AUTO_BUY_LATER = 'Auto-buy (practice fills) arrives in the next build.'

/** Shared busy/error handling for the panel's buttons. */
function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const run = async (fn) => {
    setBusy(true); setError(null)
    try { await fn() } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return { busy, error, run }
}

function SkipPicker({ busy, onSkip, onCancel }) {
  return (
    <div className="skip-picker" role="group" aria-label="Why skip?">
      <span className="muted small">Why skip?</span>
      {SKIP_REASONS.map(([k, label]) => (
        <button key={k} type="button" className="btn outline small" disabled={busy} onClick={() => onSkip(k)}>{label}</button>
      ))}
      <button type="button" className="btn ghost small" onClick={onCancel}>Cancel</button>
    </div>
  )
}

/** Chart with the "Show expected path" toggle. Polls every 5 s while today's market is open. */
function ChartSection({ symbol, day, plan, defaultShowPath }) {
  // The user's choice holds until the default changes (e.g. the block starts watching), then the default wins.
  const [override, setOverride] = useState(null)
  const showPath = override && override.forDefault === defaultShowPath ? override.value : defaultShowPath
  const setShowPath = (value) => setOverride({ forDefault: defaultShowPath, value })
  const live = day?.marketOpen && day?.session === day?.today
  const chart = usePolling(symbol && day?.session ? '/v2/chart' : null, { symbol, session: day?.session }, live ? 5_000 : 0)
  return (
    <div className="card chart-card">
      <label className="path-toggle">
        <input type="checkbox" checked={showPath} onChange={(e) => setShowPath(e.target.checked)} />
        Show expected path
      </label>
      <CandleChart chart={chart.data} plan={plan} showPath={showPath} nowMs={live ? Date.parse(day.now) : null}
        loading={chart.loading} error={chart.error} />
      <ul className="level-key">
        {LEVEL_LINES.filter(([k]) => plan?.[k] != null && plan[k] !== '').map(([k, label, color]) => (
          <li key={k}><i className="sw" style={{ borderTopColor: color }} />{label}<strong style={{ color }}>{price(plan[k])}</strong></li>
        ))}
      </ul>
      <div className="chart-legend">
        <span><i className="sw candle-sw" /> Recorded price</span>
        {showPath && <span><i className="sw path-sw" /> Expected path</span>}
        {showPath && <span><i className="sw fail-sw" /> If it fails</span>}
      </div>
      {showPath && <p className="muted small">Dashed path is an illustrative shape, not a forecast.</p>}
    </div>
  )
}

const isPastDay = (day) => day?.session && day?.today && day.session < day.today

function ageText(ms) {
  if (ms == null) return 'never'
  if (ms < 60_000) return `${Math.round(ms / 1000)}s ago`
  if (ms < 3_600_000) return `${Math.round(ms / 60_000)} min ago`
  return `${Math.round(ms / 3_600_000)} h ago`
}

function PriceList({ today }) {
  return (
    <details className="card">
      <summary>Live prices · {today.marketOpen ? FEED_LABEL[today.feed.overall] : 'Market closed'}</summary>
      <p className="muted small">{today.marketOpen ? FEED_SENTENCE[today.feed.overall] : 'Live prices stream 7 AM – 4 PM CT on trading days.'}</p>
      <ul className="feed-list">
        {today.feed.symbols.map((s) => (
          <li key={s.symbol}>
            <span className="sym">{s.symbol}</span>
            <span className="px">{price(s.lastPrice)}</span>
            <span className={`state feed-${s.state}`}>{FEED_LABEL[s.state]}</span>
            <span className="age muted small">{ageText(s.ageMs)}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

function GamePlanRow({ row, day, onSelect, actions }) {
  const [skipping, setSkipping] = useState(false)
  const { busy, error, run } = useAction()
  const open = !isPastDay(day) && Date.parse(day.now) < Date.parse(row.end)
  const review = () => onSelect(row.event
    ? { id: `event:${row.event.id}`, kind: row.event.state }
    : { id: `idea:${row.prediction.id}`, kind: 'idea', symbol: row.symbol, prediction: row.prediction })
  return (
    <li className={`plan-row status-${row.event?.state ?? 'idea'}`}>
      <div className="plan-main">
        <strong>{row.symbol} — {row.name}</strong>
        <span className="muted small">{minutesLabel(ctMinutes(row.start))} – {minutesLabel(ctMinutes(row.end))}{row.sizing?.ok ? ` · ${row.sizing.sentence}` : ''}</span>
      </div>
      <span className={`badge state-${row.event?.state ?? 'idea'}`}>{row.status}</span>
      <div className="plan-actions">
        <button type="button" className="btn outline small" onClick={review}>Review</button>
        {!row.event && open && <button type="button" className="btn ghost small" disabled={busy} onClick={() => setSkipping((v) => !v)}>Skip</button>}
      </div>
      {skipping && <SkipPicker busy={busy} onCancel={() => setSkipping(false)} onSkip={(reason) => run(async () => { await actions.skipIdea(row.prediction.id, reason); setSkipping(false) })} />}
      {error && <p className="error small" role="alert">{error}</p>}
    </li>
  )
}

/** Morning planning view: the day's proposed setups in one queue, then budget, prices and reports. */
function GamePlan({ day, today, onSelect, actions }) {
  const d = day ?? today
  if (!d) return <div className="panel-empty">Loading…</div>
  const viewingToday = d.session === d.today
  const rows = gamePlanRows(d)
  const ideas = rows.filter((r) => !r.event).length
  const planned = rows.length - ideas
  const risk = d.risk
  return (
    <>
      <div className="panel-head stacked">
        <h2>{viewingToday ? 'Today’s Game Plan' : `Game Plan · ${longDate(d.session)}`}</h2>
        <span className="muted small">{rows.length ? `${ideas} idea${ideas === 1 ? '' : 's'} · ${planned} planned` : 'Nothing proposed'}</span>
      </div>
      <div className="details-body">
        {!d.calendar ? <div className="card"><p>Market closed — no trading this day.</p></div>
          : rows.length === 0 ? <div className="card"><p>No ideas published for this day yet.</p></div>
            : <ul className="game-plan">{rows.map((r) => <GamePlanRow key={r.key} row={r} day={d} onSelect={onSelect} actions={actions} />)}</ul>}
        {viewingToday && today && (
          <div className="card">
            <h3>Budget</h3>
            <p>{budgetText(risk)}{risk.tradesTaken > 0 && <> · <span className={risk.realizedPnlCents >= 0 ? 'up' : 'down'}>{dollars(risk.realizedPnlCents, { signed: true })} today</span></>}</p>
            <p className="muted small">Risk {dollars(risk.riskPerTradeCents)} per trade · stop after {dollars(risk.dailyLossLimitCents)} lost or {risk.maxConsecutiveLosses} losses in a row{risk.usingDefaults ? ' (default settings)' : ''}</p>
          </div>
        )}
        {viewingToday && today && <PriceList today={today} />}
        <div className="report-links">
          <button type="button" className="btn outline" onClick={() => onSelect({ id: 'report:summary', kind: 'report' })}>My Day Summary</button>
          <button type="button" className="btn outline" onClick={() => onSelect({ id: 'report:ideas', kind: 'report' })}>How Ideas Did</button>
        </div>
      </div>
    </>
  )
}

function IdeaDetails({ block, day, actions }) {
  const p = block.prediction
  const rules = p.rules ?? {}
  const sizing = sizeLong({ entry: rules.entry, stop: rules.stop, goal: rules.goal, riskCents: day?.risk?.riskPerTradeCents ?? 10_000 })
  return (
    <>
      <div className="panel-head"><h2>{p.symbol} · {setupName(p.setupId)}</h2><span className="badge muted-badge">Idea</span></div>
      <div className="details-body">
        <ChartSection symbol={p.symbol} day={day} defaultShowPath
          plan={{ setupId: p.setupId, entry: rules.entry, stop: rules.stop, goal: rules.goal, windowStartAt: p.windowStartAt, windowEndAt: p.windowEndAt }} />
        <div className="card"><h3>Window</h3><p>{minutesLabel(ctMinutes(p.windowStartAt))} – {minutesLabel(ctMinutes(p.windowEndAt))}</p></div>
        <div className="card"><h3>Sizing</h3><p>{sizing ? sizing.sentence : 'Levels are set when the window opens'}</p></div>
        <div className="card"><h3>Evidence</h3><p>{evidenceSentence(p.evidence)}</p></div>
        <details className="card"><summary>Details</summary>
          <dl>
            <dt>Setup</dt><dd>{p.setupId}/{p.setupVersion}</dd>
            <dt>Published</dt><dd>{ctTime(p.publishedAt)} CT (frozen {ctTime(p.frozenAt)})</dd>
            <dt>Data</dt><dd>{p.source === 'live' ? 'Live' : 'Practice test (history)'}</dd>
            {sizing && <><dt>Shares</dt><dd>floor({dollars(day?.risk?.riskPerTradeCents ?? 10_000)} ÷ ${sizing.perShare.toFixed(2)}) = {sizing.qty}</dd></>}
          </dl>
        </details>
      </div>
      <IdeaActions p={p} day={day} actions={actions} />
    </>
  )
}

function IdeaActions({ p, day, actions }) {
  const { busy, error, run } = useAction()
  const [skipping, setSkipping] = useState(false)
  const closed = isPastDay(day) || Date.parse(day?.now ?? Date.now()) >= Date.parse(p.windowEndAt)
  if (closed) return <p className="muted small pad">This idea’s window has closed.</p>
  return (
    <>
      {skipping
        ? <SkipPicker busy={busy} onCancel={() => setSkipping(false)} onSkip={(reason) => run(() => actions.skipIdea(p.id, reason))} />
        : (
          <div className="details-actions">
            <button type="button" className="btn outline" disabled={busy} onClick={() => setSkipping(true)}>Skip this idea</button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => run(() => actions.plan(p.id))}>+ Plan this trade</button>
          </div>
        )}
      {error && <p className="error small pad" role="alert">{error}</p>}
    </>
  )
}

const LEVEL_FIELDS = [['entryPrice', 'Buy if it hits'], ['stopPrice', 'Get out if it drops to'], ['goalPrice', 'Goal']]
const num = (v) => (v == null || v === '' ? '' : String(Number(v)))

function TradeDetails({ event, day, actions }) {
  const v = event.current
  const [form, setForm] = useState(() => Object.fromEntries(LEVEL_FIELDS.map(([k]) => [k, num(v?.[k])])))
  const [skipping, setSkipping] = useState(false)
  const { busy, error, run } = useAction()
  const riskCents = day?.risk?.riskPerTradeCents ?? 10_000
  const preview = sizeLong({ entry: form.entryPrice, stop: form.stopPrice, goal: form.goalPrice, riskCents })
  const editable = event.state === 'planned' && !isPastDay(day)
  const dirty = LEVEL_FIELDS.some(([k]) => form[k] !== num(v?.[k]))
  const windowOpenLeft = Date.parse(day?.now ?? Date.now()) < Date.parse(v.windowEndAt)
  const feed = day?.feed?.symbols?.find((s) => s.symbol === event.symbol)
  const prediction = day?.plan?.predictions?.find((x) => x.id === event.predictionId)
  const movingLevel = prediction?.setupId === 'vwap_reclaim'
  return (
    <>
      <div className="panel-head"><h2>{event.symbol} · Plan</h2><span className={`badge state-${event.state}`}>{STATE_LABEL[event.state] ?? event.state}</span></div>
      <div className="details-body">
        <ChartSection symbol={event.symbol} day={day} defaultShowPath={event.state === 'planned'}
          plan={{ setupId: prediction?.setupId, entry: form.entryPrice, stop: form.stopPrice, goal: form.goalPrice, windowStartAt: v.windowStartAt, windowEndAt: v.windowEndAt }} />
        <div className="card"><h3>Window</h3><p>{minutesLabel(ctMinutes(v.windowStartAt))} – {minutesLabel(ctMinutes(v.windowEndAt))}</p>
          {event.state === 'watching' && <p className="muted small">{feed?.state === 'LIVE' ? `Watching ${event.symbol} on live prices — you’ll get a sound and a notification.` : `Prices aren’t live right now, so nothing will fire until they are.`}</p>}
          {event.state === 'skipped' && event.skipReason && <p className="muted small">Skipped: {SKIP_REASONS.find(([k]) => k === event.skipReason)?.[1] ?? event.skipReason}</p>}
        </div>
        <div className="card levels">
          <h3>Levels</h3>
          {LEVEL_FIELDS.map(([k, label]) => (
            <label key={k} className="level">
              <span>{label}</span>
              {editable
                ? <input inputMode="decimal" value={form[k]} aria-label={label} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value.replace(/[^0-9.]/g, '') }))} />
                : <strong>{price(v[k])}</strong>}
            </label>
          ))}
          <p className={preview && !preview.ok ? 'error small' : 'small'}>{preview ? preview.sentence : 'Set Buy if it hits and Get out prices to size this trade'}</p>
          {editable && dirty && (
            <div className="details-actions inline">
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => setForm(Object.fromEntries(LEVEL_FIELDS.map(([f]) => [f, num(v?.[f])])))}>Undo</button>
              <button type="button" className="btn outline small" disabled={busy || !preview?.ok} onClick={() => run(() => actions.edit(event.id, form))}>Save changes</button>
            </div>
          )}
          {event.state === 'watching' && <p className="muted small">Pause watching to change levels.</p>}
        </div>
        <details className="card"><summary>Details</summary>
          <dl>
            <dt>Version</dt><dd>{v.version} · by {v.author}</dd>
            <dt>Trigger</dt><dd>{v.triggerMode === 'bar_close' ? 'A 1-minute candle closes above the buy price' : 'Price crosses up through the buy price'}</dd>
            <dt>Mode</dt><dd>Alert only · {AUTO_BUY_LATER}</dd>
          </dl>
        </details>
      </div>
      {skipping
        ? <SkipPicker busy={busy} onCancel={() => setSkipping(false)} onSkip={(reason) => run(() => actions.setState(event.id, 'skipped', reason))} />
        : (
          <div className="details-actions">
            {['planned', 'watching'].includes(event.state) && !isPastDay(day) && (
              <button type="button" className="btn outline" disabled={busy} onClick={() => setSkipping(true)}>Skip</button>
            )}
            {event.state === 'planned' && windowOpenLeft && !isPastDay(day) && movingLevel && (
              <p className="muted small">Today’s average price moves all day, so watching isn’t available for this idea yet — check it by hand.</p>
            )}
            {event.state === 'planned' && windowOpenLeft && !isPastDay(day) && !movingLevel && (
              <button type="button" className="btn primary" disabled={busy || dirty || !v.sizedQty} title={dirty ? 'Save your changes first' : undefined}
                onClick={() => run(() => actions.setState(event.id, 'watching'))}>Start watching</button>
            )}
            {event.state === 'watching' && (
              <button type="button" className="btn outline" disabled={busy} onClick={() => run(() => actions.setState(event.id, 'planned'))}>Pause watching</button>
            )}
          </div>
        )}
      {error && <p className="error small pad" role="alert">{error}</p>}
    </>
  )
}

function RuleDetails({ block }) {
  return (
    <>
      <div className="panel-head"><h2>{block.title}</h2></div>
      <div className="details-body">
        <div className="card"><p>At this time every open practice trade is closed at the market price, so nothing is held overnight.</p>
          {block.subtitle && <p className="muted small">{block.subtitle}.</p>}
          <p className="muted small">A block can opt out with “Hold past 2:55”.</p></div>
      </div>
    </>
  )
}

function ReportDetails({ block, day }) {
  const ideas = day?.plan.predictions.length ?? 0
  const trades = day?.events.filter((e) => e.kind === 'trade').length ?? 0
  const isIdeas = block.id === 'report:ideas'
  return (
    <>
      <div className="panel-head"><h2>{isIdeas ? 'How Ideas Did' : 'My Day Summary'}</h2></div>
      <div className="details-body">
        <div className="card">
          <p>{isIdeas
            ? (ideas ? `${ideas} idea${ideas === 1 ? '' : 's'} published for this day.` : 'No ideas were published for this day.')
            : (trades ? `${trades} trade${trades === 1 ? '' : 's'} planned for this day.` : 'No trades for this day.')}</p>
          <p className="muted small">{isIdeas
            ? 'Results get a Quick check at 3:00 PM CT on live prices, then an Official check about 3:20 PM CT on full-market data.'
            : 'After the close this shows each trade’s result, money risked, and whether the plan was followed.'}</p>
        </div>
      </div>
    </>
  )
}

export function DetailsPanel({ selected, day, today, onClose, onSelect, actions }) {
  let body
  const event = selected?.id?.startsWith('event:') ? day?.events?.find((e) => `event:${e.id}` === selected.id) : null
  if (!selected) body = <GamePlan day={day} today={today} onSelect={onSelect} actions={actions} />
  else if (event?.current) body = <TradeDetails key={`${event.id}:${event.current.id}`} event={event} day={day} actions={actions} />
  else if (selected.kind === 'idea') body = <IdeaDetails key={selected.id} block={selected} day={day} actions={actions} />
  else if (selected.kind === 'rule') body = <RuleDetails block={selected} />
  else if (selected.kind === 'report') body = <ReportDetails block={selected} day={day} />
  else body = <div className="details-body"><div className="card"><h3>{selected.title}</h3><p>{selected.subtitle}</p></div></div>
  return (
    <section className="panel details" aria-label="Details">
      {selected && <button type="button" className="close" aria-label="Back to the Game Plan" onClick={onClose}>×</button>}
      {body}
    </section>
  )
}
