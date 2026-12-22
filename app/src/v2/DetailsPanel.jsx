import { useState } from 'react'
import { BRAND } from '../config/brand.js'
import { dollars, FEED_SENTENCE, FEED_LABEL, longDate, price, minutesLabel, zoneLabel, ctTime } from './format.js'
import { budgetText } from './TopBar.jsx'
import { gamePlanRows } from './gamePlan.js'
import { SkipPicker, useAction } from './actionsUi.jsx'
import { DecisionSheet } from './DecisionSheet.jsx'
import { dayVerdict, positionOf } from '../../../server/src/v2/explain.js'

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
      <p className="muted small">{today.marketOpen ? FEED_SENTENCE[today.feed.overall] : `Live prices stream ${minutesLabel(420)} – ${minutesLabel(960)} ${zoneLabel()} on trading days.`}</p>
      <ul className="feed-list">
        {today.feed.symbols.map((s) => (
          <li key={s.symbol}>
            <span className="sym">{s.symbol}</span>
            <span className="px">{price(s.lastPrice)}</span>
            <span className={`state feed-${s.state}`} title={s.slot === 'polling' ? 'Past the 30-stock live limit: checked every 15 s' : undefined}>{FEED_LABEL[s.state]}{s.slot === 'polling' ? ' · 15 s' : ''}</span>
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
        {(() => {
          const flags = (row.cautions ?? []).filter((c) => c.level !== 'note')
          return flags.length > 0 && (
            <span className={`caution-line caution-${flags[0].level}`}>⚑ {flags[0].text}{flags.length > 1 ? ` · +${flags.length - 1} more` : ''}</span>
          )
        })()}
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
  const verdict = d.calendar ? dayVerdict({ events: d.events ?? [], risk, sessionOver: sessionOver(d) }) : null
  return (
    <>
      <div className="panel-head stacked">
        <h2>{viewingToday ? 'Today’s Game Plan' : `Game Plan · ${longDate(d.session)}`}</h2>
        <span className="muted small">{rows.length ? `${ideas} idea${ideas === 1 ? '' : 's'} · ${planned} planned` : 'Nothing proposed'}</span>
      </div>
      <div className="details-body">
        {viewingToday && d.calendar && Date.parse(d.now) >= Date.parse(d.calendar.closeAt) - 5 * 60_000 && (
          <p className="empty-hint">Session closed. Review any logged trades below—tomorrow’s setups appear after the nightly run.</p>
        )}
        {verdict && <p className={`day-verdict tone-${verdict.tone}`}>{verdict.text}</p>}
        {!d.calendar ? <div className="card"><p>Market closed — no trading this day.</p></div>
          : rows.length === 0 ? (
            <div className="card">
              <p>No ideas published for this day yet.</p>
              <p className="muted small">Create a custom setup from + New idea or select another trading day from the month calendar.</p>
            </div>
          )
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

// The day is over for planning once the last window has closed (or the market has closed).
function sessionOver(d) {
  if (!d?.calendar) return false
  if (d.session < d.today) return true
  const now = Date.parse(d.now)
  const lastWindow = Math.max(0, ...(d.plan?.predictions ?? []).map((p) => Date.parse(p.windowEndAt)))
  return now >= Date.parse(d.calendar.closeAt) || (lastWindow > 0 && now >= lastWindow && !(d.events ?? []).some((e) => ['watching', 'in_trade'].includes(e.state)))
}

/** A grouped card: the same setup and window on several stocks, one row each. */
function GroupDetails({ block, day, onSelect, actions }) {
  const ids = new Set(block.group.map((p) => p.id))
  const rows = gamePlanRows(day).filter((r) => ids.has(r.key))
  return (
    <>
      <div className="panel-head stacked"><h2>{block.title}</h2><span className="muted small">{block.subtitle}</span></div>
      <div className="details-body">
        <p className="muted small pad-x">Same rule, different stocks. Review one to see its chart, prices and record — you have room for {day?.risk?.tradesLeft ?? 3} more trade{day?.risk?.tradesLeft === 1 ? '' : 's'} today.</p>
        <ul className="game-plan">{rows.map((r) => <GamePlanRow key={r.key} row={r} day={day} onSelect={onSelect} actions={actions} />)}</ul>
      </div>
    </>
  )
}

function SitOutDetails({ event, actions }) {
  const [busy, setBusy] = useState(false)
  const url = event.current?.sizingInputs?.sourceUrl
  return (
    <>
      <div className="panel-head stacked"><h2>{event.title}</h2><span className="muted small">Sit Out · {clockRange(event.current)}</span></div>
      <div className="details-body">
        <div className="card">
          {event.thesis && <p>{event.thesis}</p>}
          <p className="muted small">You placed this from the Idea Lab. It marks time to keep clear; it doesn’t change alerts on its own.</p>
          {url && <p className="small"><a href={url} target="_blank" rel="noreferrer">Official calendar</a></p>}
          <button type="button" className="btn ghost small" disabled={busy} onClick={async () => { setBusy(true); try { await actions.cancel(event.id) } finally { setBusy(false) } }}>Remove from schedule</button>
        </div>
      </div>
    </>
  )
}
const clockRange = (v) => (v ? `${ctTime(v.windowStartAt)}–${ctTime(v.windowEndAt)}` : '')

function RuleDetails({ block }) {
  return (
    <>
      <div className="panel-head stacked"><h2>{block.title}</h2><span className="muted small">Safety rule</span></div>
      <div className="details-body">
        <div className="card">
          <p>{block.subtitle}.</p>
          <p className="muted small">Day trades close before the market bell so positions do not carry overnight exposure.</p>
          <p className="muted small">{BRAND.name} sends alerts and tracks recorded fills; it does not place or close brokerage orders. Close open positions at your broker and record the exit in Live.</p>
        </div>
      </div>
    </>
  )
}

const CHECK_IN_LABEL = { followed: 'Followed the plan', late: 'Entered late', moved_stop: 'Moved the stop', other: 'Other' }

function ReportDetails({ block, day }) {
  const ideas = day?.plan.predictions.length ?? 0
  const isIdeas = block.id === 'report:ideas'
  const trades = (day?.events ?? []).filter((e) => e.fills?.some((f) => f.side === 'buy'))
  const verdict = day?.calendar ? dayVerdict({ events: day.events ?? [], risk: day.risk, sessionOver: sessionOver(day) }) : null
  return (
    <>
      <div className="panel-head"><h2>{isIdeas ? 'How Ideas Did' : 'My Day Summary'}</h2></div>
      <div className="details-body">
        {isIdeas ? (
          <div className="card">
            <p>{ideas ? `${ideas} idea${ideas === 1 ? '' : 's'} published for this day.` : 'No ideas were published for this day.'}</p>
            <p className="muted small">Results get a Quick check at {minutesLabel(900)} {zoneLabel()} on live prices, then an Official check about {minutesLabel(920)} {zoneLabel()} on full-market data.</p>
          </div>
        ) : (
          <>
            {verdict && <p className={`day-verdict tone-${verdict.tone}`}>{verdict.text}</p>}
            <div className="card">
              {trades.length === 0 ? <p>No trades recorded for this day.</p> : (
                <ul className="summary-trades">
                  {trades.map((e) => {
                    const pos = positionOf(e.fills, Number(e.current?.entryPrice), Number(e.current?.sizingInputs?.riskStop ?? e.current?.stopPrice))
                    return (
                      <li key={e.id}>
                        <strong>{e.symbol}</strong> · bought {pos.qty} at {price(pos.buy)}{pos.sell != null
                          ? `, sold ${pos.sells.length > 1 ? `in ${pos.sells.length} parts, average ` : ''}${price(pos.sell)}`
                          : pos.soldQty ? ` · sold ${pos.soldQty}, ${pos.openQty} still open` : ' · still open'}
                        {(pos.pnlCents ?? (pos.soldQty ? pos.realizedCents : null)) != null && <> · <span className={(pos.pnlCents ?? pos.realizedCents) >= 0 ? 'up' : 'down'}>{dollars(pos.pnlCents ?? pos.realizedCents, { signed: true })}{pos.pnlCents == null ? ' so far' : ''}</span></>}
                        {e.checkIn && <span className="muted"> · {CHECK_IN_LABEL[e.checkIn]}</span>}
                      </li>
                    )
                  })}
                </ul>
              )}
              <p className="muted small">Calculated from the fills recorded in this workspace. {BRAND.name} does not connect to your brokerage account.</p>
            </div>
          </>
        )}
      </div>
    </>
  )
}

export function DetailsPanel({ selected, day, today, onClose, onSelect, actions, showChart = true, showReview = true, onOpenLive = null }) {
  let body
  const event = selected?.id?.startsWith('event:') ? day?.events?.find((e) => `event:${e.id}` === selected.id) : null
  if (!selected) body = <GamePlan day={day} today={today} onSelect={onSelect} actions={actions} />
  else if (event?.kind === 'rule') body = <SitOutDetails key={event.id} event={event} actions={actions} />
  else if (event?.current) body = <DecisionSheet key={`${event.id}:${event.current.id}`} day={day} event={event} actions={actions} focus={selected.focus} showChart={showChart} showReview={showReview} />
  else if (selected.group) body = <GroupDetails key={selected.id} block={selected} day={day ?? today} onSelect={onSelect} actions={actions} />
  else if (selected.kind === 'idea') body = <DecisionSheet key={selected.id} day={day} prediction={selected.prediction} actions={actions} focus={selected.focus} showChart={showChart} showReview={showReview} />
  else if (selected.kind === 'rule') body = <RuleDetails block={selected} />
  else if (selected.kind === 'report') body = <ReportDetails block={selected} day={day} />
  else body = <div className="details-body"><div className="card"><h3>{selected.title}</h3><p>{selected.subtitle}</p></div></div>
  return (
    <section className="panel details" aria-label="Details">
      {selected && <button type="button" className="close" aria-label="Back to the Game Plan" onClick={onClose}>×</button>}
      {body}
      {onOpenLive && (event?.symbol ?? selected?.symbol) && (
        <button type="button" className="btn outline small open-live" onClick={() => onOpenLive(event?.symbol ?? selected.symbol)}>Open {event?.symbol ?? selected.symbol} in Live</button>
      )}
    </section>
  )
}
