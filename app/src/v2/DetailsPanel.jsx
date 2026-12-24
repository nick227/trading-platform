import { useState } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'
import { BRAND } from '../config/brand.js'
import { usePolling } from './api.js'
import { dollars, longDate, price, minutesLabel, zoneLabel, ctTime } from './format.js'
import { stepBackText } from './TopBar.jsx'
import { scheduledRows } from './gamePlan.js'
import { SkipPicker, useAction } from './actionsUi.jsx'
import { DecisionSheet } from './DecisionSheet.jsx'
import { IdeasPanel, countIdeasForDay } from './IdeasPanel.jsx'
import { environmentBadge, verificationBadge } from './brokerSync.js'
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
          <button type="button" className="btn go small" disabled={busy} onClick={() => run(() => actions.setState(row.event.id, 'watching'))}>Watch</button>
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

function formatScorecardRow(bucket, label, toneClass) {
  if (!bucket || !(bucket.trades > 0)) return null
  const rText = bucket.avgR != null ? `${bucket.avgR > 0 ? '+' : ''}${bucket.avgR}R` : null
  const wrText = bucket.winRatePct != null ? `${bucket.winRatePct}% win` : null
  return (
    <div className="scorecard-row">
      <span className={`scorecard-label ${toneClass}`}>{label}</span>
      <span className="scorecard-metrics muted tiny tabular-nums">
        {bucket.trades}t{wrText ? ` · ${wrText}` : ''}{rText ? ` · ${rText}` : ''}
      </span>
      <span className={`tabular-nums small ${bucket.pnlCents >= 0 ? 'up' : 'down'}`}>
        {dollars(bucket.pnlCents, { signed: true })}
      </span>
    </div>
  )
}

function WeeklyReviewCard({ data, reviewDays = 7, onChangeDays = null, onReviewWeek = null }) {
  if (!data || !(data.totalTrades > 0)) return null
  const adhText = data.adherence?.pct != null ? `${data.adherence.pct}% followed plan` : 'No check-ins yet'
  const slipCents = data.avgEntrySlippageCents
  const slipText = slipCents == null
    ? null
    : slipCents === 0
      ? 'Entries on plan'
      : `Avg. price difference ${slipCents > 0 ? '+' : '−'}$${(Math.abs(slipCents) / 100).toFixed(2)}/share`
  const sortedWindows = [...(data.byWindow ?? [])].sort((a, b) => b.pnlCents - a.pnlCents)
  const bestWin = sortedWindows[0] ?? null
  const sc = data.disciplineScorecard ?? null
  const followed = sc?.followed ?? null
  const broke = sc?.broke ?? null
  const unplannedCount = sc?.unplanned?.trades ?? 0
  const unratedCount = sc?.unrated?.trades ?? 0
  const showScorecard = Boolean(sc && ((followed?.trades ?? 0) > 0 || (broke?.trades ?? 0) > 0))
  const reviewBtnLabel = reviewDays === 30 ? 'Review 30 days' : 'Review my week'
  return (
    <section className="card weekly-review-card" role="region" aria-label="Weekly review">
      <div className="weekly-review-head">
        <strong>{data.windowDays}-day review</strong>
        <div className="weekly-review-head-right">
          {onChangeDays && (
            <div className="seg small weekly-range-toggle" role="group" aria-label="Review window">
              {[7, 30].map((d) => (
                <button key={d} type="button" className={reviewDays === d ? 'on' : ''} aria-pressed={reviewDays === d} onClick={() => onChangeDays(d)}>
                  {d}d
                </button>
              ))}
            </div>
          )}
          <span className={`tabular-nums small ${data.realizedPnlCents >= 0 ? 'up' : 'down'}`}>
            {dollars(data.realizedPnlCents, { signed: true })}
          </span>
        </div>
      </div>
      <div className="weekly-review-stats muted small tabular-nums">
        <span>{data.totalTrades} trade{data.totalTrades === 1 ? '' : 's'}</span>
        <span>·</span>
        <span>{adhText}</span>
        {slipText && (
          <>
            <span>·</span>
            <span>{slipText}</span>
          </>
        )}
        {data.avgHoldMinutes != null && (
          <>
            <span>·</span>
            <span>Avg. hold {data.avgHoldMinutes} min</span>
          </>
        )}
      </div>
      {showScorecard && (
        <div className="scorecard-grid" aria-label="Discipline vs outcome">
          {formatScorecardRow(followed, 'Followed plan', 'tone-followed')}
          {formatScorecardRow(broke, 'Rule breaks', 'tone-broke')}
          {(unplannedCount > 0 || unratedCount > 0) && (
            <p className="muted tiny scorecard-footnote">
              {[
                unplannedCount > 0 ? `${unplannedCount} unplanned` : null,
                unratedCount > 0 ? `${unratedCount} unrated` : null,
              ].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      )}
      {bestWin && (
        <p className="muted tiny weekly-review-win tabular-nums">
          Best window: {bestWin.label} ({dollars(bestWin.pnlCents, { signed: true })})
        </p>
      )}
      {onReviewWeek && (
        <div className="weekly-review-actions">
          <button type="button" className="btn outline small" onClick={() => onReviewWeek(reviewDays)}>
            {reviewBtnLabel}
          </button>
        </div>
      )}
    </section>
  )
}

function HistoryLink() {
  const inRouter = useInRouterContext()
  if (inRouter) {
    return (
      <Link to="/portfolio?tab=history" className="btn ghost small agenda-history-link">
        View all completed trades in Trade History →
      </Link>
    )
  }
  return (
    <a href="/portfolio?tab=history" className="btn ghost small agenda-history-link">
      View all completed trades in Trade History →
    </a>
  )
}

function AgendaPast({ items, reminders = [], weekly, reviewDays, onChangeDays, onReviewWeek, onPickSession }) {
  const card = <WeeklyReviewCard data={weekly} reviewDays={reviewDays} onChangeDays={onChangeDays} onReviewWeek={onReviewWeek} />
  const reminderList = reminders.length > 0 && (
    <details className="agenda-reminders">
      <summary className="muted tiny">Past reminders ({reminders.length})</summary>
      <p className="muted tiny agenda-reminder-note">
        These reminders had no recorded trades and are not counted in your portfolio or performance totals.
      </p>
      <ul className="game-plan">
        {reminders.map((r) => (
          <li key={r.id} className="plan-row status-planned">
            <button type="button" className="agenda-row-btn" onClick={() => onPickSession?.(r.session, r.id)}>
              <div className="agenda-past-top">
                <strong className="tabular-nums">{r.symbol} <span className="muted tiny">{longDate(r.session)}</span></strong>
                <span className="muted tiny">{r.lifecycle === 'skipped' ? 'Skipped' : 'Not traded'}</span>
              </div>
              {r.entryPrice != null && <span className="muted small tabular-nums">Planned buy price {price(r.entryPrice)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </details>
  )
  if (!items.length) {
    return (
      <>
        {card}
        <div className="card">
          <p>You do not have any completed scheduled trades here yet.</p>
          <p className="muted small">Scheduled trades appear here after you record a buy or sell, or after your brokerage confirms one.</p>
          <HistoryLink />
        </div>
        {reminderList}
      </>
    )
  }
  return (
    <>
      {card}
      <ul className="game-plan">
        {items.map((i) => {
          const pos = i.position
          const pnl = pos?.pnlCents ?? null
          const r = pos?.r != null ? `${pos.r >= 0 ? '+' : '−'}${Math.abs(pos.r).toFixed(1)}R` : null
          const vb = verificationBadge(i)
          const eb = environmentBadge(i.environment)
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
                <span className="muted small tabular-nums agenda-past-meta">
                  <span>
                    {pos?.sell != null
                      ? `Bought ${price(pos.buy)} → Sold ${price(pos.sell)}`
                      : i.entryPrice != null ? `Planned ${price(i.entryPrice)}` : i.state}
                    {i.checkIn ? ` · ${CHECK_IN_SHORT[i.checkIn] ?? i.checkIn}` : ''}
                  </span>
                  {(vb || eb) && (
                    <span className="source-cell">
                      {vb && <span className={`verify-pill verify-${vb.key}`}>{vb.text}</span>}
                      {eb && <span className={`env-pill env-${eb.key}`}>{eb.text}</span>}
                    </span>
                  )}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <HistoryLink />
      {reminderList}
    </>
  )
}

/** Right rail: Schedule | Ideas switcher (Schedule keeps Today | Upcoming | Past agenda). */
function RightRailHome({
  day,
  today,
  ideas,
  railTab,
  onRailTab,
  onSelect,
  actions,
  onOpenLive,
  onPickSession,
  onHoverIdea,
  draggingId,
  onDragItem,
  onAddIdea,
  onEditIdea,
  onQuickSchedulePrediction,
  onQuickPromoteCard,
  onQuickScheduleDraft,
  onReviewWeek = null,
}) {
  const [agendaTab, setAgendaTab] = useState('today')
  const [reviewDays, setReviewDays] = useState(7)
  const agenda = usePolling(railTab === 'schedule' && agendaTab !== 'today' ? '/v2/events/agenda' : null, {}, 0)
  const weekly = usePolling(railTab === 'schedule' && agendaTab === 'past' ? '/v2/review/weekly' : null, { days: reviewDays }, 0)
  const d = day ?? today
  if (!d) return <div className="panel-empty">Loading…</div>
  const rows = scheduledRows(d)
  const ideasCount = countIdeasForDay(d, ideas)
  const hasLoggedTrades = (d.events ?? []).some((e) => (e.fills ?? []).length > 0)
  const showResults = Boolean(d.calendar && (isPastDay(d) || (sessionOver(d) && hasLoggedTrades)))
  return (
    <>
      <div className="panel-head stacked agenda-head">
        <div className="seg rail-tabs" role="tablist" aria-label="Right rail view">
          <button type="button" role="tab" aria-selected={railTab === 'schedule'} className={railTab === 'schedule' ? 'on' : ''} onClick={() => onRailTab('schedule')}>
            Schedule ({rows.length})
          </button>
          <button type="button" role="tab" aria-selected={railTab === 'ideas'} className={railTab === 'ideas' ? 'on' : ''} onClick={() => onRailTab('ideas')}>
            Ideas ({ideasCount})
          </button>
        </div>
        {railTab === 'schedule' && (
          <div className="seg small agenda-tabs" role="tablist" aria-label="Trade agenda">
            {[['today', 'Today'], ['upcoming', 'Upcoming'], ['past', 'Past']].map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={agendaTab === k} className={agendaTab === k ? 'on' : ''} onClick={() => setAgendaTab(k)}>{label}</button>
            ))}
          </div>
        )}
      </div>
      <div className="details-body">
        {railTab === 'schedule' && agendaTab === 'today' && (
          <>
            {!d.calendar ? <div className="card"><p>Market closed — no trading this day.</p></div>
              : rows.length === 0 ? (
                <div className="card">
                  <p>No trades scheduled for this day yet.</p>
                  <p className="muted small">
                    {ideasCount > 0
                      ? 'Pick an idea to schedule in one click, or click any hour on the timeline.'
                      : 'Click + Schedule trade or any hour on the timeline to add one.'}
                  </p>
                  {ideasCount > 0 && (
                    <button type="button" className="btn primary small" onClick={() => onRailTab('ideas')}>
                      Browse Ideas ({ideasCount}) →
                    </button>
                  )}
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
        {railTab === 'schedule' && agendaTab === 'upcoming' && (
          agenda.loading && !agenda.data
            ? <p className="muted small">Loading upcoming trades…</p>
            : <AgendaUpcoming items={agenda.data?.upcoming ?? []} onPickSession={onPickSession} />
        )}
        {railTab === 'schedule' && agendaTab === 'past' && (
          agenda.loading && !agenda.data
            ? <p className="muted small">Loading past executions…</p>
            : (
              <AgendaPast
                items={agenda.data?.past ?? []}
                reminders={agenda.data?.pastReminders ?? []}
                weekly={weekly.data}
                reviewDays={reviewDays}
                onChangeDays={setReviewDays}
                onReviewWeek={onReviewWeek}
                onPickSession={onPickSession}
              />
            )
        )}
        {railTab === 'ideas' && (
          <IdeasPanel
            day={d}
            ideas={ideas}
            actions={actions}
            onHoverIdea={onHoverIdea}
            draggingId={draggingId}
            onDragItem={onDragItem}
            onAddIdea={onAddIdea}
            onEditIdea={onEditIdea}
            onQuickSchedulePrediction={onQuickSchedulePrediction}
            onQuickPromoteCard={onQuickPromoteCard}
            onQuickScheduleDraft={onQuickScheduleDraft}
            onInspect={onSelect}
          />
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
              <p className="muted small">
                {day?.broker?.connected
                  ? 'Calculated from confirmed brokerage activity and trades recorded in this workspace.'
                  : 'Calculated from trades recorded in this workspace. Connect Charles Schwab or Alpaca in Settings to confirm completed trades automatically.'}
              </p>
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

function BrokerPositionDetails({ position, onOpenLive }) {
  const eb = environmentBadge(position.environment)
  const pnl = position.unrealizedPnlCents
  const pnlTone = pnl == null ? '' : pnl > 0 ? 'up' : pnl < 0 ? 'down' : ''
  const hasNoStop = !['protected', 'partial', 'wider'].includes(position.protection)
  const stopLabel = position.protection === 'protected'
    ? (position.stopPrice != null ? `Stop order set at ${price(position.stopPrice)}` : 'Stop order active')
    : position.protection === 'partial' ? 'Stop order covers part of these shares'
      : position.protection === 'wider' ? 'Stop order is wider than your plan'
        : 'None set at your broker'
  const accountTypePrefix = eb?.key === 'paper' ? 'Paper practice account. ' : eb?.key === 'live' ? 'Real-money account. ' : ''
  return (
    <>
      <div className="panel-head stacked sheet-head">
        <div className="sheet-title-row">
          <h2>{position.symbol}</h2>
          <span className="verify-pill verify-confirmed">Confirmed</span>
        </div>
        <span className="muted small">
          {accountTypePrefix}This position came directly from your connected brokerage account and was not planned on your schedule.
        </span>
      </div>
      <div className="details-body">
        <div className="card">
          <h3>Open position</h3>
          <dl className="detail-kv tabular-nums">
            <div><dt>Shares</dt><dd>{position.qty}{position.side === 'short' ? ' (short)' : ''}</dd></div>
            <div><dt>Avg. buy price</dt><dd>{position.avgEntryPrice != null ? price(position.avgEntryPrice) : '—'}</dd></div>
            <div><dt>Current price</dt><dd>{position.currentPrice != null ? price(position.currentPrice) : '—'}</dd></div>
            <div><dt>Open profit / loss</dt><dd className={pnlTone}>{pnl != null ? dollars(pnl, { signed: true }) : '—'}</dd></div>
            <div><dt>Stop-loss order</dt><dd>{stopLabel}</dd></div>
            {position.accountLabel && <div><dt>Account</dt><dd>{position.accountLabel}</dd></div>}
          </dl>
          {hasNoStop && (
            <p className="muted small detail-note">
              No active stop-loss order was found for these shares in your brokerage account.
            </p>
          )}
          {onOpenLive && (
            <button type="button" className="btn outline small" onClick={() => onOpenLive(position.symbol)}>
              Open in Live →
            </button>
          )}
        </div>
      </div>
    </>
  )
}

function UnplannedTradeReview({ detail, onOpenLive }) {
  const ev = detail.event
  const pos = positionOf(ev.fills ?? [])
  const vb = verificationBadge({ verification: detail.classification?.verification, fills: ev.fills })
  const eb = environmentBadge(detail.classification?.environment)
  const accountTypePrefix = eb?.key === 'paper' ? 'Paper practice account. ' : eb?.key === 'live' ? 'Real-money account. ' : ''
  const fillSourceText = (source) => {
    if (source === 'broker') return 'Confirmed by broker'
    if (source === 'paper') return 'Practice account'
    return 'Recorded by you'
  }
  return (
    <>
      <div className="panel-head stacked sheet-head">
        <div className="sheet-title-row">
          <h2>{ev.symbol}</h2>
          {vb && <span className={`verify-pill verify-${vb.key}`}>{vb.text}</span>}
        </div>
        <span className="muted small">
          {accountTypePrefix}This trade came directly from your connected brokerage account and was not planned on your schedule.
        </span>
      </div>
      <div className="details-body">
        {pos && (
          <div className="card">
            <h3>{pos.closed ? 'Completed trade' : 'Open trade'}</h3>
            <dl className="detail-kv tabular-nums">
              <div><dt>Shares</dt><dd>{pos.qty}</dd></div>
              <div><dt>Avg. buy price</dt><dd>{price(pos.buy)}</dd></div>
              {pos.sell != null && <div><dt>Avg. sell price</dt><dd>{price(pos.sell)}</dd></div>}
              {pos.pnlCents != null && (
                <div><dt>Completed profit / loss</dt><dd className={pos.pnlCents >= 0 ? 'up' : 'down'}>{dollars(pos.pnlCents, { signed: true })}</dd></div>
              )}
            </dl>
          </div>
        )}
        <div className="card">
          <h3>Recorded activity</h3>
          <ul className="summary-trades tabular-nums">
            {(ev.fills ?? []).map((f) => (
              <li key={f.id}>
                <strong>{f.side === 'buy' ? 'Bought' : 'Sold'}</strong> {f.qty} share{Number(f.qty) === 1 ? '' : 's'} at {price(f.price)}
                <span className="muted tiny"> at {ctTime(f.filledAt)} {zoneLabel()} ({fillSourceText(f.source)})</span>
              </li>
            ))}
          </ul>
          {onOpenLive && ev.symbol && (
            <button type="button" className="btn outline small" onClick={() => onOpenLive(ev.symbol)}>
              Open in Live →
            </button>
          )}
        </div>
      </div>
    </>
  )
}

export function DetailsPanel({
  selected,
  day,
  today,
  ideas = null,
  railTab = 'schedule',
  onRailTab = () => {},
  onClose,
  onSelect,
  actions,
  showChart = true,
  showReview = true,
  onOpenLive = null,
  onOpenSchedule = null,
  onPickSession = null,
  onHoverIdea = null,
  draggingId = null,
  onDragItem = null,
  onAddIdea = null,
  onEditIdea = null,
  onQuickSchedulePrediction = null,
  onQuickPromoteCard = null,
  onQuickScheduleDraft = null,
  onDuplicate = null,
  onReviewWeek = null,
  portfolioMode = false,
  selectedBrokerPosition = null,
  tradeDetail = null,
  tradeDetailLoading = false,
  tradeDetailError = null,
}) {
  let body
  let backLabel = '← Back to Schedule'
  if (portfolioMode) {
    backLabel = '← Close review'
    if (selectedBrokerPosition) {
      body = <BrokerPositionDetails position={selectedBrokerPosition} onOpenLive={onOpenLive} />
    } else if (!selected) {
      body = null
    } else if (tradeDetailLoading && !tradeDetail) {
      body = <div className="panel-empty">Loading trade review…</div>
    } else if (tradeDetailError && !tradeDetail) {
      body = <div className="details-body"><div className="card"><p className="error small" role="alert">{tradeDetailError}</p></div></div>
    } else if (tradeDetail?.event?.current) {
      const detailDay = { ...(day ?? today ?? {}), session: tradeDetail.session ?? day?.session }
      body = (
        <DecisionSheet
          key={`${tradeDetail.event.id}:${tradeDetail.event.current.id}`}
          day={detailDay}
          event={tradeDetail.event}
          prediction={tradeDetail.prediction ?? null}
          actions={actions}
          focus={selected?.focus ?? null}
          showChart={true}
          showReview={true}
          onOpenLive={onOpenLive}
          onOpenSchedule={onOpenSchedule}
          onDuplicate={onDuplicate}
          portfolioMode={true}
          verification={tradeDetail.classification?.verification ?? null}
        />
      )
    } else if (tradeDetail?.event) {
      body = <UnplannedTradeReview detail={tradeDetail} onOpenLive={onOpenLive} />
    } else {
      body = null
    }
  } else {
    const event = selected?.id?.startsWith('event:') ? day?.events?.find((e) => `event:${e.id}` === selected.id) : null
    if (!selected) {
      body = (
        <RightRailHome
          day={day}
          today={today}
          ideas={ideas}
          railTab={railTab}
          onRailTab={onRailTab}
          onSelect={onSelect}
          actions={actions}
          onOpenLive={onOpenLive}
          onPickSession={onPickSession}
          onHoverIdea={onHoverIdea}
          draggingId={draggingId}
          onDragItem={onDragItem}
          onAddIdea={onAddIdea}
          onEditIdea={onEditIdea}
          onQuickSchedulePrediction={onQuickSchedulePrediction}
          onQuickPromoteCard={onQuickPromoteCard}
          onQuickScheduleDraft={onQuickScheduleDraft}
          onReviewWeek={onReviewWeek}
        />
      )
    } else if (event?.kind === 'rule') body = <SitOutDetails key={event.id} event={event} actions={actions} />
    else if (event?.current) body = <DecisionSheet key={`${event.id}:${event.current.id}`} day={day} event={event} actions={actions} focus={selected.focus} showChart={showChart} showReview={showReview} onOpenLive={onOpenLive} onOpenSchedule={onOpenSchedule} onDuplicate={onDuplicate} />
    else if (selected.kind === 'idea') body = <DecisionSheet key={selected.id} day={day} prediction={selected.prediction} actions={actions} focus={selected.focus} showChart={showChart} showReview={showReview} onOpenLive={onOpenLive} />
    else if (selected.kind === 'rule') body = <RuleDetails block={selected} />
    else if (selected.kind === 'report') body = <ReportDetails block={selected} day={day} />
    else body = <div className="details-body"><div className="card"><h3>{selected.title}</h3><p>{selected.subtitle}</p></div></div>
  }
  const hasSelection = portfolioMode ? Boolean(selected || selectedBrokerPosition) : Boolean(selected)
  return (
    <section className="panel details" aria-label="Details">
      {hasSelection && (
        <div className="sheet-back-bar">
          <button type="button" className="btn ghost small sheet-back-btn" aria-label={portfolioMode ? 'Close trade review' : 'Back to Schedule'} onClick={onClose}>
            {backLabel}
          </button>
        </div>
      )}
      {body}
    </section>
  )
}
