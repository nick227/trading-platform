import { useState } from 'react'
import { BRAND } from '../config/brand.js'
import { usePolling } from './api.js'
import { dollars, longDate, price, minutesLabel, zoneLabel, ctTime } from './format.js'
import { stepBackText } from './TopBar.jsx'
import { gamePlanRows } from './gamePlan.js'
import { SkipPicker, useAction } from './actionsUi.jsx'
import { DecisionSheet } from './DecisionSheet.jsx'
import { dayVerdict, positionOf, MOVING_LEVEL } from '../../../server/src/v2/explain.js'

const isPastDay = (day) => day?.session && day?.today && day.session < day.today
const CHECK_IN_SHORT = { followed: 'Followed', late: 'Late', moved_stop: 'Moved stop', other: 'Other' }

function GamePlanRow({ row, day, onSelect, actions, onOpenLive }) {
  const [skipping, setSkipping] = useState(false)
  const { busy, error, run } = useAction()
  const open = !isPastDay(day) && Date.parse(day.now) < Date.parse(row.end)
  const moving = row.prediction ? MOVING_LEVEL.has(row.prediction.setupId) : false
  const stepBack = stepBackText(day?.risk, day?.now)
  const canArm = Boolean(row.event?.state === 'planned' && open && !moving && !stepBack && row.event.current?.sizedQty)
  const isArmed = row.event?.state === 'watching'
  const isInTrade = row.event?.state === 'in_trade'
  const showBadge = row.event?.state !== 'planned'
  const lv = row.levels ?? {}
  const line1 = row.sizing?.ok && lv.entry != null
    ? `${row.symbol} · ${row.sizing.qty} sh @ ${price(lv.entry)}`
    : lv.entry != null
      ? `${row.symbol} · Entry ${price(lv.entry)}`
      : `${row.symbol} · ${row.name}`
  const levelsText = [
    lv.stop != null ? `Stop ${price(lv.stop)}` : null,
    lv.goal != null ? `Target ${price(lv.goal)}` : null,
    row.sizing?.ok ? `Risk ${dollars(row.sizing.riskCents)}${row.sizing.rewardCents != null ? ` → +${dollars(row.sizing.rewardCents)}` : ''}` : null,
  ].filter(Boolean).join(' · ')
  const review = (focus = null) => onSelect(row.event
    ? { id: `event:${row.event.id}`, kind: row.event.state, focus }
    : { id: `idea:${row.prediction.id}`, kind: 'idea', symbol: row.symbol, prediction: row.prediction, focus })
  return (
    <li className={`plan-row status-${row.event?.state ?? 'idea'}`}>
      <div className="plan-main" onClick={() => review()}>
        <strong className="tabular-nums">{line1}</strong>
        {levelsText && <span className="muted small tabular-nums">{levelsText}</span>}
        {(() => {
          const flags = (row.cautions ?? []).filter((c) => c.level !== 'note')
          return flags.length > 0 && (
            <span className={`caution-line caution-${flags[0].level}`}>⚑ {flags[0].text}{flags.length > 1 ? ` · +${flags.length - 1} more` : ''}</span>
          )
        })()}
      </div>
      {showBadge && <span className={`badge pill-${row.copy.pill.tone}`}>{row.copy.pill.label}</span>}
      <div className="plan-actions">
        {canArm && (
          <button type="button" className="btn primary small" disabled={busy} onClick={() => run(() => actions.setState(row.event.id, 'watching'))}>Arm</button>
        )}
        {isArmed && onOpenLive && (
          <button type="button" className="btn primary small" onClick={() => onOpenLive(row.symbol)}>Live →</button>
        )}
        {isInTrade && (
          <button type="button" className="btn primary small" onClick={() => review('trade')}>Exit</button>
        )}
        {!row.event && open && (
          <button type="button" className="btn primary small" disabled={busy} onClick={() => run(() => actions.plan(row.prediction.id))}>Schedule</button>
        )}
        <button type="button" className="btn outline small" onClick={() => review()}>Review</button>
        {!row.event && open && <button type="button" className="btn ghost small" disabled={busy} onClick={() => setSkipping((v) => !v)}>Skip</button>}
      </div>
      {skipping && <SkipPicker busy={busy} onCancel={() => setSkipping(false)} onSkip={(reason) => run(async () => { await actions.skipIdea(row.prediction.id, reason); setSkipping(false) })} />}
      {error && <p className="error small" role="alert">{error}</p>}
    </li>
  )
}

function AgendaUpcoming({ items, onPickSession }) {
  if (!items.length) {
    return (
      <div className="card">
        <p>No upcoming trades scheduled.</p>
        <p className="muted small">Use + Schedule trade and pick Tomorrow or any future date.</p>
      </div>
    )
  }
  const sessions = [...new Set(items.map((i) => i.session))]
  return (
    <div className="agenda-groups">
      {sessions.map((sess) => (
        <div key={sess} className="agenda-group">
          <h3 className="agenda-date muted tiny">{longDate(sess)}</h3>
          <ul className="game-plan">
            {items.filter((i) => i.session === sess).map((i) => (
              <li key={i.id} className="plan-row status-planned">
                <button type="button" className="agenda-row-btn" onClick={() => onPickSession?.(i.session, i.id)}>
                  <strong className="tabular-nums">
                    {i.symbol}{i.sizedQty ? ` · ${i.sizedQty} sh` : ''}{i.entryPrice != null ? ` @ ${price(i.entryPrice)}` : ''}
                  </strong>
                  <span className="muted small tabular-nums">
                    {[
                      i.stopPrice != null ? `Stop ${price(i.stopPrice)}` : null,
                      i.goalPrice != null ? `Target ${price(i.goalPrice)}` : null,
                      i.windowStartAt ? `${ctTime(i.windowStartAt)}${i.windowEndAt ? `–${ctTime(i.windowEndAt)}` : ''}` : null,
                    ].filter(Boolean).join(' · ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

function AgendaPast({ items, onPickSession }) {
  if (!items.length) {
    return (
      <div className="card">
        <p>No past executions yet.</p>
        <p className="muted small">Logged fills and closed trades appear here for quick review.</p>
      </div>
    )
  }
  return (
    <ul className="game-plan">
      {items.map((i) => {
        const pos = i.position
        const pnl = pos?.pnlCents ?? null
        const r = pos?.r != null ? `${pos.r >= 0 ? '+' : '−'}${Math.abs(pos.r).toFixed(1)}R` : null
        return (
          <li key={i.id} className={`plan-row status-${i.state}`}>
            <button type="button" className="agenda-row-btn" onClick={() => onPickSession?.(i.session, i.id)}>
              <div className="agenda-past-top">
                <strong className="tabular-nums">{i.symbol} <span className="muted tiny">{longDate(i.session)}</span></strong>
                {pnl != null && (
                  <span className={`tabular-nums small ${pnl >= 0 ? 'up' : 'down'}`}>
                    {dollars(pnl, { signed: true })}{r ? ` (${r})` : ''}
                  </span>
                )}
              </div>
              <span className="muted small tabular-nums">
                {pos?.sell != null
                  ? `Bought ${price(pos.buy)} → Sold ${price(pos.sell)}`
                  : i.entryPrice != null ? `Planned ${price(i.entryPrice)}` : i.state}
                {i.checkIn ? ` · ${CHECK_IN_SHORT[i.checkIn] ?? i.checkIn}` : ''}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** Right rail: Scheduled Trades with Today | Upcoming | Past agenda switcher. */
function GamePlan({ day, today, onSelect, actions, onOpenLive, onPickSession }) {
  const [tab, setTab] = useState('today')
  const agenda = usePolling(tab !== 'today' ? '/v2/events/agenda' : null, {}, 0)
  const d = day ?? today
  if (!d) return <div className="panel-empty">Loading…</div>
  const viewingToday = d.session === d.today
  const rows = gamePlanRows(d)
  const hasLoggedTrades = (d.events ?? []).some((e) => (e.fills ?? []).length > 0)
  const showResults = Boolean(d.calendar && (isPastDay(d) || (sessionOver(d) && hasLoggedTrades)))
  return (
    <>
      <div className="panel-head stacked agenda-head">
        <h2>{tab === 'today' ? (viewingToday ? 'Scheduled Trades' : `Scheduled · ${longDate(d.session)}`) : 'Scheduled Trades'}</h2>
        <div className="seg small agenda-tabs" role="tablist" aria-label="Trade agenda">
          {[['today', 'Today'], ['upcoming', 'Upcoming'], ['past', 'Past']].map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="details-body">
        {tab === 'today' && (
          <>
            {!d.calendar ? <div className="card"><p>Market closed — no trading this day.</p></div>
              : rows.length === 0 ? (
                <div className="card">
                  <p>No trades scheduled for this day yet.</p>
                  <p className="muted small">Click + Schedule trade or any hour on the timeline to add one.</p>
                </div>
              )
                : <ul className="game-plan">{rows.map((r) => <GamePlanRow key={r.key} row={r} day={d} onSelect={onSelect} actions={actions} onOpenLive={onOpenLive} />)}</ul>}
            {showResults && (
              <div className="report-links">
                <button type="button" className="btn outline small" onClick={() => onSelect({ id: 'report:results', kind: 'report' })}>Day results</button>
              </div>
            )}
          </>
        )}
        {tab === 'upcoming' && (
          agenda.loading && !agenda.data
            ? <p className="muted small">Loading upcoming trades…</p>
            : <AgendaUpcoming items={agenda.data?.upcoming ?? []} onPickSession={onPickSession} />
        )}
        {tab === 'past' && (
          agenda.loading && !agenda.data
            ? <p className="muted small">Loading past executions…</p>
            : <AgendaPast items={agenda.data?.past ?? []} onPickSession={onPickSession} />
        )}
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
  const isIdeasOnly = block.id === 'report:ideas'
  const trades = (day?.events ?? []).filter((e) => e.fills?.some((f) => f.side === 'buy'))
  const verdict = day?.calendar ? dayVerdict({ events: day.events ?? [], risk: day.risk, sessionOver: sessionOver(day) }) : null
  return (
    <>
      <div className="panel-head"><h2>{isIdeasOnly ? 'Results' : 'Day results'}</h2></div>
      <div className="details-body">
        {!isIdeasOnly && (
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
        <div className="card">
          <h3>Setup results</h3>
          <p>{ideas ? `${ideas} setup${ideas === 1 ? '' : 's'} published for this day.` : 'No setups were published for this day.'}</p>
          <p className="muted small">Results get a Quick check at {minutesLabel(900)} {zoneLabel()} on live prices, then an Official check about {minutesLabel(920)} {zoneLabel()} on full-market data.</p>
        </div>
      </div>
    </>
  )
}

export function DetailsPanel({ selected, day, today, onClose, onSelect, actions, showChart = true, showReview = true, onOpenLive = null, onPickSession = null }) {
  let body
  const event = selected?.id?.startsWith('event:') ? day?.events?.find((e) => `event:${e.id}` === selected.id) : null
  if (!selected) body = <GamePlan day={day} today={today} onSelect={onSelect} actions={actions} onOpenLive={onOpenLive} onPickSession={onPickSession} />
  else if (event?.kind === 'rule') body = <SitOutDetails key={event.id} event={event} actions={actions} />
  else if (event?.current) body = <DecisionSheet key={`${event.id}:${event.current.id}`} day={day} event={event} actions={actions} focus={selected.focus} showChart={showChart} showReview={showReview} onOpenLive={onOpenLive} />
  else if (selected.group) body = <GroupDetails key={selected.id} block={selected} day={day ?? today} onSelect={onSelect} actions={actions} />
  else if (selected.kind === 'idea') body = <DecisionSheet key={selected.id} day={day} prediction={selected.prediction} actions={actions} focus={selected.focus} showChart={showChart} showReview={showReview} onOpenLive={onOpenLive} />
  else if (selected.kind === 'rule') body = <RuleDetails block={selected} />
  else if (selected.kind === 'report') body = <ReportDetails block={selected} day={day} />
  else body = <div className="details-body"><div className="card"><h3>{selected.title}</h3><p>{selected.subtitle}</p></div></div>
  return (
    <section className="panel details" aria-label="Details">
      {selected && <button type="button" className="close" aria-label="Back to Scheduled Trades" onClick={onClose}>×</button>}
      {body}
    </section>
  )
}
