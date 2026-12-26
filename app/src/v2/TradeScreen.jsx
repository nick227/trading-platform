// The Trade screen (cockpit lift 2026-12-25): one trade, one task at a time.
//   Suggested      → read the plan, set the amount, Add to schedule
//   Watching       → I bought, or Practice this (the simulator runs it)
//   Practicing     → the simulator's record; Stop practicing until it buys
//   Holding        → I sold (or move the stop)
//   Closed         → did you follow the plan?
// No charts, no rules text, no second panel. Everything else the old details panel did is gone on purpose.
import { useMemo, useState } from 'react'
import { planSteps, lineage, MOVING_LEVEL } from '../../../server/src/v2/suggestions.js'
import { orderTicket, positionOf } from '../../../server/src/v2/explain.js'
import { engineInput } from './gamePlan.js'
import { dollars, longDate, price, setupName, ctTime, zoneLabel } from './format.js'
import { useAction } from './actionsUi.jsx'
import { addedText, reliabilityOf } from './tradeCopy.js'
import { isPractice, practiceStatus, practiceSentence, practiceAssumptions } from './practiceCopy.js'
import { StockHeadlines } from './Headlines.jsx'

const num = (v) => (v == null || v === '' ? null : Number(v))
const CHECK_INS = [['followed', 'Yes, I followed it'], ['late', 'I got in late'], ['moved_stop', 'I moved my stop'], ['other', 'Something else']]

/** The plan behind an event: its published setup when there is one, with the event's own (current) prices. */
export function planOf(event, day) {
  const v = event?.current ?? {}
  const pred = (day?.plan?.predictions ?? []).find((p) => p.id === event?.predictionId) ?? null
  const rules = { entry: num(v.entryPrice), stop: num(v.stopPrice), goal: num(v.goalPrice) }
  return {
    ...(pred ?? {}),
    id: pred?.id ?? event?.id, symbol: event?.symbol, setupId: pred?.setupId ?? null,
    windowStartAt: v.windowStartAt ?? pred?.windowStartAt, windowEndAt: v.windowEndAt ?? pred?.windowEndAt,
    rules: { ...(pred?.rules ?? {}), ...Object.fromEntries(Object.entries(rules).filter(([, x]) => x != null)) },
    // The trade's own prices win. A Morning Breakout scheduled before 8:35 has none yet: then the levels measured
    // at 8:35 (pred.resolved) fill in, and until they exist the plan stays conditional.
    resolved: rules.entry == null && pred?.resolved ? pred.resolved : undefined,
  }
}

function feedFor(day, symbol) {
  return (day?.feed?.symbols ?? []).find((s) => s.symbol === symbol) ?? null
}

/** Where a block is in its life, in the words the screen uses. */
export function stepOf(item) {
  if (item?.kind === 'suggestion') return 'suggested'
  const e = item?.event
  if (!e) return null
  if (e.state === 'skipped' || e.state === 'cancelled') return 'passed'
  if (isPractice(e)) return 'practice'
  if (e.state === 'done') return 'closed'
  if (e.state === 'in_trade') return 'holding'
  return 'waiting'
}

const STEP_TITLE = { suggested: 'Suggested trade', waiting: 'Scheduled', holding: 'Holding', closed: 'Closed', passed: 'Not taken', practice: 'Practicing' }

function PlanList({ steps }) {
  return (
    <dl className="ts-plan">
      {steps.map((s) => (
        <div key={s.label} className={`ts-plan-row ts-plan-${s.label.toLowerCase().replace(/\s+/g, '-')}`}>
          <dt>{s.label}</dt><dd>{s.text}</dd>
        </div>
      ))}
    </dl>
  )
}

/** How strong the evidence behind a setup is, in two words. Never stronger than Alpha Engine says. */
/** Alpha Engine's evidence, always visible (Morning Plan): the reliability label first, then where each number comes from. */
function Evidence({ plan, day, riskCents }) {
  const lines = lineage(plan, day, { riskCents })
  if (!lines.length) return null
  const rel = reliabilityOf(plan)
  return (
    <section className="ts-evidence" aria-label="Alpha Engine evidence">
      <header className="ts-evidence-head">
        <h3>Alpha Engine evidence</h3>
        {rel && <span className={`rel-chip rel-${rel.key}`}>{rel.text}</span>}
      </header>
      <dl>
        {lines.filter((l) => l.key !== 'honest').map((l) => <div key={l.key}><dt>{l.label}</dt><dd>{l.text}</dd></div>)}
      </dl>
    </section>
  )
}

function Suggested({ prediction, day, onAdd, onPass }) {
  const defaultRisk = Math.round((day?.risk?.riskPerTradeCents ?? 10_000) / 100)
  const [risk, setRisk] = useState(String(defaultRisk))
  const [passing, setPassing] = useState(false)
  const { busy, error, run } = useAction()
  const riskCents = Math.round(Number(risk) * 100)
  const valid = Number.isFinite(riskCents) && riskCents >= 1_000 && riskCents <= 5_000_000
  const plan = planSteps(prediction, day, { riskCents: valid ? riskCents : null })
  const isFuture = day?.session > day?.today
  return (
    <>
      <PlanList steps={plan.steps} />
      <section className="ts-task" aria-label="Your amount">
        <label className="ts-field">
          <span>How much to risk on this trade</span>
          <span className="ts-money"><span aria-hidden="true">$</span>
            <input inputMode="numeric" value={risk} onChange={(e) => setRisk(e.target.value.replace(/[^\d]/g, ''))} aria-label="Risk in dollars" />
          </span>
        </label>
        <p className="ts-note">
          {plan.size
            ? `${plan.size.qty} shares, about ${dollars(plan.size.costCents)} to buy. If the stop is hit you lose about ${dollars(plan.size.riskCents)}${plan.size.rewardCents != null ? `; at the target you make about ${dollars(plan.size.rewardCents)}` : ''}.`
            : 'The share count is worked out when the buy price is known.'}
        </p>
        <p className="ts-note ts-what">{addedText(prediction, day, plan.alertable, isFuture)}</p>
        {!valid && <p className="error small" role="alert">Enter an amount from $10 to $50,000.</p>}
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="ts-actions">
          <button type="button" className="btn primary" disabled={busy || !valid} onClick={() => run(() => onAdd({ riskCents }))}>
            {busy ? 'Adding…' : 'Add to schedule'}
          </button>
          {day?.practiceEnabled && !MOVING_LEVEL.has(prediction.setupId) && (
            <button type="button" className="btn outline" disabled={busy || !valid} onClick={() => run(() => onAdd({ riskCents, practice: true }))}>Practice this</button>
          )}
          {!passing && <button type="button" className="btn ghost" disabled={busy} onClick={() => setPassing(true)}>Not today</button>}
        </div>
        {passing && (
          <div className="ts-actions" role="group" aria-label="Why not today?">
            <span className="muted small">Why not?</span>
            {[['news', 'News'], ['chop', 'Choppy market'], ['late', 'Too late'], ['other', 'Other']].map(([k, label]) => (
              <button key={k} type="button" className="btn outline small" disabled={busy} onClick={() => run(() => onPass(k))}>{label}</button>
            ))}
          </div>
        )}
      </section>
      <Evidence plan={prediction} day={day} riskCents={valid ? riskCents : 10_000} />
    </>
  )
}

function FillForm({ label, side, defaultPrice, defaultQty, maxQty = null, onSubmit, onCancel }) {
  const [p, setP] = useState(defaultPrice != null ? Number(defaultPrice).toFixed(2) : '')
  const [q, setQ] = useState(defaultQty != null ? String(defaultQty) : '')
  const { busy, error, run } = useAction()
  return (
    <form className="ts-task" onSubmit={(e) => { e.preventDefault(); run(() => onSubmit({ side, price: Number(p), qty: q ? Number(q) : null })) }}>
      <div className="ts-row">
        <label className="ts-field"><span>Price</span>
          <span className="ts-money"><span aria-hidden="true">$</span><input inputMode="decimal" value={p} onChange={(e) => setP(e.target.value)} aria-label={`${label} price`} required /></span>
        </label>
        <label className="ts-field"><span>Shares</span>
          <input inputMode="numeric" value={q} onChange={(e) => setQ(e.target.value.replace(/[^\d.]/g, ''))} aria-label={`${label} shares`} />
        </label>
      </div>
      {maxQty != null && maxQty > 1 && (
        <div className="ts-actions">
          <button type="button" className="btn outline small" onClick={() => setQ(String(Math.floor(maxQty / 2)))}>Half</button>
          <button type="button" className="btn outline small" onClick={() => setQ(String(maxQty))}>All</button>
        </div>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="ts-actions">
        <button type="submit" className="btn primary" disabled={busy || !p}>{busy ? 'Saving…' : `Save ${label.toLowerCase()}`}</button>
        <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function Waiting({ event, day, actions, focus }) {
  const [buying, setBuying] = useState(focus === 'trade')
  const [removing, setRemoving] = useState(false)
  const [copied, setCopied] = useState(false)
  const { busy, error, run } = useAction()
  const v = event.current ?? {}
  const plan = planSteps(planOf(event, day), day)
  const feed = feedFor(day, event.symbol)
  const entry = num(v.entryPrice)
  const live = feed?.state === 'LIVE' || feed?.state === 'DELAYED' ? feed.lastPrice : null
  const ticket = useMemo(() => {
    try { return orderTicket(engineInput(day, { event })) } catch { return null }
  }, [day, event])
  const setupId = (day?.plan?.predictions ?? []).find((p) => p.id === event.predictionId)?.setupId ?? null
  const windowOpen = !v.windowEndAt || new Date(v.windowEndAt) > new Date()
  const canPractice = Boolean(day?.practiceEnabled) && typeof actions.practice === 'function' && windowOpen && !MOVING_LEVEL.has(setupId) && (entry != null || setupId === 'orb') && !(event.fills ?? []).length
  const status = event.state === 'watching'
    ? (live != null && entry != null
      ? (live >= entry ? `${event.symbol} is at ${price(live)}, at or above the buy price.` : `${event.symbol} is at ${price(live)}, ${dollars(Math.round((entry - live) * 100))} below the buy price.`)
      : 'We’ll alert you when the condition is met.')
    : (day?.session > day?.today ? `Alerts start on ${longDate(day.session)}.` : 'Not being watched. You can still log a buy.')
  return (
    <>
      <p className="ts-status">{status}</p>
      <PlanList steps={plan.steps} />
      {v.sizedQty != null && <p className="ts-note">Planned: {v.sizedQty} shares, risking about {dollars(v.sizingInputs?.riskCents ?? 0)}.</p>}
      {buying ? (
        <FillForm label="Buy" side="buy" defaultPrice={live ?? entry} defaultQty={v.sizedQty}
          onSubmit={async (b) => { await actions.fill(event.id, b); setBuying(false) }} onCancel={() => setBuying(false)} />
      ) : (
        <section className="ts-task">
          <div className="ts-actions">
            {!(day?.session > day?.today) && <button type="button" className="btn primary" onClick={() => setBuying(true)}>I bought</button>}
            {canPractice && (
              <button type="button" className="btn outline" disabled={busy} onClick={() => run(() => actions.practice(event.id, true))}>Practice this</button>
            )}
            {ticket && (
              <button type="button" className="btn outline" onClick={() => { navigator.clipboard?.writeText(ticket.text).catch(() => {}); setCopied(true) }}>
                {copied ? 'Order copied' : 'Copy order'}
              </button>
            )}
            {!removing && <button type="button" className="btn ghost" onClick={() => setRemoving(true)}>Remove</button>}
          </div>
          {removing && (
            <div className="ts-actions">
              <span className="muted small">Take this off your schedule?</span>
              <button type="button" className="btn outline small" disabled={busy} onClick={() => run(() => actions.setState(event.id, 'skipped', 'other'))}>Yes, remove</button>
              <button type="button" className="btn ghost small" onClick={() => setRemoving(false)}>Keep</button>
            </div>
          )}
          {error && <p className="error small" role="alert">{error}</p>}
        </section>
      )}
    </>
  )
}

/** A practice plan: what the simulator has recorded, and (until it buys) a way to stop practicing. */
function Practice({ event, day, actions }) {
  const { busy, error, run } = useAction()
  const plan = planSteps(planOf(event, day), day)
  const st = practiceStatus(event)
  const started = Boolean(event.practice)
  return (
    <>
      <p className="ts-status"><span className="ts-sim">Simulated</span> {practiceSentence(event)}</p>
      {!st?.done && <PlanList steps={plan.steps} />}
      <p className="ts-note">{practiceAssumptions(event)}</p>
      {!started && (
        <section className="ts-task">
          <div className="ts-actions">
            <button type="button" className="btn outline" disabled={busy} onClick={() => run(() => actions.practice(event.id, false))}>Stop practicing</button>
          </div>
          {error && <p className="error small" role="alert">{error}</p>}
        </section>
      )}
    </>
  )
}

/** Every buy and sell on this trade, newest last, and a way to take back the last one you typed in. */
function Fills({ event, actions }) {
  const [confirming, setConfirming] = useState(false)
  const { busy, error, run } = useAction()
  const fills = [...(event.fills ?? [])].sort((a, b) => String(a.filledAt).localeCompare(String(b.filledAt)))
  if (!fills.length) return null
  const last = fills[fills.length - 1]
  const canUndo = last.source !== 'broker' && Boolean(actions?.undoFill)
  return (
    <section className="ts-fills-wrap" aria-label="Buys and sells">
      <ul className="ts-fills tabular-nums">
        {fills.map((f) => (
          <li key={f.id}>
            {f.side === 'buy' ? 'Bought' : 'Sold'} {Number(f.qty)} at {price(f.price)}
            <span className="muted small"> · {ctTime(f.filledAt)} {zoneLabel()} · {f.source === 'broker' ? 'from your broker' : f.source === 'paper' ? 'from your paper account' : 'entered by you'}</span>
          </li>
        ))}
      </ul>
      {canUndo && (confirming ? (
        <div className="ts-actions">
          <span className="small">Remove “{last.side === 'buy' ? 'Bought' : 'Sold'} {Number(last.qty)} at {price(last.price)}”?</span>
          <button type="button" className="btn outline small" disabled={busy} onClick={() => run(async () => { await actions.undoFill(event.id); setConfirming(false) })}>Remove it</button>
          <button type="button" className="btn ghost small" onClick={() => setConfirming(false)}>Keep</button>
        </div>
      ) : (
        <button type="button" className="btn ghost small" onClick={() => setConfirming(true)}>Undo last entry</button>
      ))}
      {error && <p className="error small" role="alert">{error}</p>}
    </section>
  )
}

function Holding({ event, day, actions, focus }) {
  const [mode, setMode] = useState(focus === 'trade' ? 'sell' : null) // null | 'sell' | 'stop'
  const [stop, setStop] = useState('')
  const [confirm, setConfirm] = useState(null)
  const { busy, error, run } = useAction()
  const v = event.current ?? {}
  const pos = positionOf(event.fills ?? [])
  const feed = feedFor(day, event.symbol)
  // Only a fresh price is shown as "now"; a stale one is labelled with its state, never passed off as current.
  const fresh = feed?.state === 'LIVE' || feed?.state === 'DELAYED'
  const live = fresh ? feed?.lastPrice ?? null : null
  const lastSeen = !fresh && feed?.lastPrice != null ? feed.lastPrice : null
  const openQty = pos?.openQty ?? 0
  const pnlNow = pos && live != null ? Math.round((live - pos.buy) * openQty * 100) + (pos.realizedCents ?? 0) : null
  const moveStop = (confirmWiden = false) => run(async () => {
    try {
      await actions.moveStop(event.id, { stopPrice: Number(stop), confirmWiden })
      setMode(null); setConfirm(null)
    } catch (err) {
      if (err.code === 'CONFIRM_WIDEN') { setConfirm(err.message); return }
      throw err
    }
  })
  return (
    <>
      <dl className="ts-facts">
        <div><dt>You hold</dt><dd>{openQty} shares at {price(pos?.buy)}</dd></div>
        <div><dt>Now</dt><dd className={pnlNow == null ? '' : pnlNow >= 0 ? 'up' : 'down'}>{live != null ? `${price(live)}${feed.state === 'DELAYED' ? ' (delayed)' : ''}` : lastSeen != null ? `No live price (last ${price(lastSeen)})` : 'No live price'}{pnlNow != null ? ` · ${dollars(pnlNow, { signed: true })}` : ''}</dd></div>
        <div><dt>Stop</dt><dd>{price(v.stopPrice)}</dd></div>
        <div><dt>Target</dt><dd>{price(v.goalPrice)}</dd></div>
      </dl>
      {mode == null && <Fills event={event} actions={actions} />}
      {mode === 'sell' && (
        <FillForm label="Sale" side="sell" defaultPrice={live} defaultQty={openQty} maxQty={openQty}
          onSubmit={async (b) => { await actions.fill(event.id, b); setMode(null) }} onCancel={() => setMode(null)} />
      )}
      {mode === 'stop' && (
        <form className="ts-task" onSubmit={(e) => { e.preventDefault(); moveStop(false) }}>
          <label className="ts-field"><span>New stop price</span>
            <span className="ts-money"><span aria-hidden="true">$</span><input inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value)} aria-label="New stop price" required /></span>
          </label>
          {confirm && <p className="ts-note" role="alert">{confirm}.</p>}
          {error && <p className="error small" role="alert">{error}</p>}
          <div className="ts-actions">
            {confirm
              ? <button type="button" className="btn primary" disabled={busy} onClick={() => moveStop(true)}>Move it anyway</button>
              : <button type="submit" className="btn primary" disabled={busy || !stop}>Move stop</button>}
            <button type="button" className="btn ghost" onClick={() => { setMode(null); setConfirm(null) }}>Cancel</button>
          </div>
        </form>
      )}
      {mode == null && (
        <section className="ts-task">
          <div className="ts-actions">
            <button type="button" className="btn primary" onClick={() => setMode('sell')}>I sold</button>
            <button type="button" className="btn outline" onClick={() => { setStop(v.stopPrice != null ? Number(v.stopPrice).toFixed(2) : ''); setMode('stop') }}>Move stop</button>
          </div>
        </section>
      )}
    </>
  )
}

function Closed({ event, actions }) {
  const pos = positionOf(event.fills ?? [])
  const [answer, setAnswer] = useState(event.checkIn ?? null)
  const [note, setNote] = useState(event.checkInNote ?? '')
  const [editing, setEditing] = useState(!event.checkIn)
  const { busy, error, run } = useAction()
  const result = pos?.realizedCents ?? null
  return (
    <>
      {pos ? (
        <p className={`ts-result ${result >= 0 ? 'up' : 'down'}`}>
          {dollars(result, { signed: true })}
          <span className="ts-result-sub"> · bought {pos.qty} at {price(pos.buy)}, sold at {price(pos.avgSell)}</span>
        </p>
      ) : <p className="ts-status">This trade closed without a buy.</p>}
      <Fills event={event} actions={actions} />
      {editing ? (
        <section className="ts-task" aria-label="Did you follow the plan?">
          <h3 className="ts-question">Did you follow the plan?</h3>
          <div className="ts-choices" role="radiogroup">
            {CHECK_INS.map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={answer === k} className={`btn outline${answer === k ? ' on' : ''}`} onClick={() => setAnswer(k)}>{label}</button>
            ))}
          </div>
          <label className="ts-field"><span>Note (optional)</span>
            <input maxLength={140} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
          </label>
          {error && <p className="error small" role="alert">{error}</p>}
          <div className="ts-actions">
            <button type="button" className="btn primary" disabled={busy || !answer} onClick={() => run(async () => { await actions.checkIn(event.id, answer, note.trim() || null); setEditing(false) })}>Save</button>
          </div>
        </section>
      ) : (
        <section className="ts-task">
          <p className="ts-status">{CHECK_INS.find(([k]) => k === answer)?.[1] ?? 'Saved'}.{note ? ` “${note}”` : ''}</p>
          <div className="ts-actions"><button type="button" className="btn ghost small" onClick={() => setEditing(true)}>Change</button></div>
        </section>
      )}
    </>
  )
}

/**
 * item: { kind: 'suggestion', prediction } | { kind: 'event', event }. compact = shown in a side column (Live view).
 */
export function TradeScreen({ item, day, actions, onClose, onAdded = null, onOpenLive = null, onOpenNews = null, onAsk = null, compact = false, focus = null }) {
  const step = stepOf(item)
  const symbol = item?.prediction?.symbol ?? item?.event?.symbol ?? ''
  const setupId = item?.prediction?.setupId ?? (day?.plan?.predictions ?? []).find((p) => p.id === item?.event?.predictionId)?.setupId ?? null
  const title = item?.event?.title || (setupId ? setupName(setupId) : 'Your trade')
  if (!step) return null
  return (
    <section className={`panel trade-screen${compact ? ' compact' : ''}`} aria-label={`${symbol} trade`}>
      <header className="ts-head">
        <div className="ts-head-bar">
          {onClose && <button type="button" className="btn ghost small ts-back" onClick={onClose}>← Back</button>}
          <span className="ts-head-tools">
            {onOpenLive && symbol && <button type="button" className="btn ghost small" onClick={() => onOpenLive(symbol)}>Open chart</button>}
            {onAsk && <button type="button" className="btn ghost small ts-ask" onClick={onAsk}>Ask Partner</button>}
          </span>
        </div>
        <div className="ts-title">
          <span className={`ts-step ts-step-${step}`}>{step === 'waiting' && item.event?.state === 'watching' ? 'Watching' : step === 'practice' ? (practiceStatus(item.event)?.badge ?? 'Practicing') : STEP_TITLE[step]}</span>
          <h2><span className="tabular-nums">{symbol}</span> · {title}</h2>
          <span className="muted small">{day?.session ? longDate(day.session) : ''}</span>
        </div>
      </header>
      <div className="ts-body">
        {step === 'suggested' && (
          <Suggested prediction={item.prediction} day={day}
            onAdd={async ({ riskCents, practice }) => { await onAdded?.(item.prediction, { riskCents, practice }) }}
            onPass={async (reason) => { await actions.skipIdea(item.prediction.id, reason); onClose?.() }} />
        )}
        {step === 'waiting' && <Waiting event={item.event} day={day} actions={actions} focus={focus} />}
        {step === 'practice' && <Practice event={item.event} day={day} actions={actions} />}
        {step === 'holding' && <Holding event={item.event} day={day} actions={actions} focus={focus} />}
        {step === 'closed' && <Closed event={item.event} actions={actions} />}
        {step === 'passed' && <p className="ts-status">You passed on this trade{item.event.skipReason ? ` (${item.event.skipReason})` : ''}.</p>}
        {step !== 'suggested' && item.event?.predictionId && (() => {
          const plan = planOf(item.event, day)
          return plan.setupId ? <Evidence plan={plan} day={day} riskCents={item.event.current?.riskCents ?? day?.risk?.riskPerTradeCents ?? 10_000} /> : null
        })()}
        {step !== 'passed' && symbol && <StockHeadlines symbol={symbol} session={day?.session} onAll={onOpenNews} />}
      </div>
    </section>
  )
}
