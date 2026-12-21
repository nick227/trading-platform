import { useState } from 'react'
import { dollars, FEED_SENTENCE, FEED_LABEL, longDate, price } from './format.js'
import { budgetText } from './TopBar.jsx'
import { gamePlanRows } from './gamePlan.js'
import { SkipPicker, useAction } from './actionsUi.jsx'
import { DecisionSheet } from './DecisionSheet.jsx'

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
        <strong>{row.copy.line1}</strong>
        <span className="muted small">{row.copy.line2}</span>
        <span className="muted tiny">{row.name}</span>
      </div>
      <span className={`badge pill-${row.copy.pill.tone}`}>{row.copy.pill.label}</span>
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

function RuleDetails({ block }) {
  return (
    <>
      <div className="panel-head stacked"><h2>{block.title}</h2><span className="muted small">Safety rule</span></div>
      <div className="details-body">
        <div className="card">
          <p>{block.subtitle}.</p>
          <p className="muted small">Day trades end the same day, so nothing carries overnight risk while you’re away from the screen.</p>
          <p className="muted small">Right now TradeLoom only sends alerts — it doesn’t buy or sell for you — so closing out is up to you. When Auto-buy arrives, open practice trades will close automatically at this time.</p>
        </div>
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
  else if (event?.current) body = <DecisionSheet key={`${event.id}:${event.current.id}`} day={day} event={event} actions={actions} focus={selected.focus} />
  else if (selected.kind === 'idea') body = <DecisionSheet key={selected.id} day={day} prediction={selected.prediction} actions={actions} focus={selected.focus} />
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
