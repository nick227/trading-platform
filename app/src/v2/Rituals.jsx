// L9: the live risk budget bar above the grid, the optional Pre-Market Check-In (P) and the Close-Out Ritual.
// Inline panels in the day column (no modal, no tour); about 90 seconds each; Esc or "Skip for today" dismisses.
import { useState } from 'react'
import { usePolling, postV2 } from './api.js'
import { dollars, longDate } from './format.js'
import { formatClock, zoneShortLabel } from '../../../server/src/v2/displayTime.js'
import { budgetReadout, budgetSegments, practiceNote, draftAgeText } from './budgetCopy.js'
import { Gloss } from './Gloss.jsx'
import { price as px } from '../../../server/src/v2/explain.js'
import { ReconciliationSummaryCard } from './components/ReconciliationSummaryCard.jsx'
import { LockRiskEventsFeed } from './components/LockRiskEventsFeed.jsx'
import { RegimeBackdropTag } from './components/RegimeBackdropTag.jsx'

const STATE_LABEL = { clean: 'Clean', minor_slip: 'Minor slip', rule_break: 'Rule break', disciplined_wait: 'Watched, no triggers', missed_trigger: 'Trigger missed', inactive: 'No blocks planned', future_planned: 'Scheduled' }
const READINESS = [['rested', 'Rested'], ['steady', 'Steady'], ['rushed', 'Rushed'], ['tired', 'Tired'], ['distracted', 'Distracted']]
const LOW = new Set(['rushed', 'tired', 'distracted'])

function useRun() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const run = async (fn) => {
    setBusy(true); setError(null)
    try { await fn(); return true } catch (err) { setError(err?.message ?? 'Something went wrong — try again'); return false } finally { setBusy(false) }
  }
  return { busy, error, run }
}

function useEsc(_onClose) {
  // Escape handling is centralized in CalendarApp's LIFO stack.
}

/** The budget bar: realized loss, active risk, planned risk and what's left of the daily loss limit. */
export function BudgetBar({ day, onWrapUp }) {
  const b = day?.riskBudget
  if (!b || !day.calendar) return null
  const segs = budgetSegments(b)
  const over = segs.some((s) => s.over > 0)
  const note = practiceNote(b)
  const isToday = day.session === day.today
  const wrap = isToday && !day.ritual?.eveningCompletedAt && !day.ritual?.eveningSkippedAt && (day.closeOutTimer?.wrapUp || day.risk?.locked)
  const override = day.risk?.profileRiskPerTradeCents != null
  const hasActivity = (b.realizedLossCents ?? 0) > 0 || (b.openTradeRiskCents ?? 0) > 0 || (b.watchingRiskCents ?? 0) > 0 || (b.plannedRiskCents ?? 0) > 0
  if (!hasActivity && !wrap && !(isToday && day.ritual?.eveningCompletedAt) && !override) return null
  return (
    <div className="budget-bar" aria-label="Risk budget">
      <div className="budget-track" role="img" aria-label={`${budgetReadout(b)}${over ? ' · over the daily limit' : ''}`}>
        {segs.map((s) => <span key={s.key} className={`seg seg-${s.key}`} style={{ width: `${s.width}%` }} title={`${s.label} ${dollars(s.cents)}`} />)}
        {over && <span className="seg-over" title="Planned past the daily limit" />}
      </div>
      {(note || override || b.limitsConfirmed || wrap || (isToday && day.ritual?.eveningCompletedAt)) && (
        <div className="budget-line">
          {note && <span className="muted tiny">{note}</span>}
          {override && <span className="muted tiny">Risk per trade {dollars(day.risk.riskPerTradeCents)} today</span>}
          {b.limitsConfirmed && <span className="badge pill-plain">Limits confirmed</span>}
          {wrap && <button type="button" className="btn ghost small" onClick={onWrapUp}>Close Out</button>}
          {isToday && day.ritual?.eveningCompletedAt && <span className="muted tiny">Desk closed for {longDate(day.session)}.</span>}
        </div>
      )}
    </div>
  )
}

function Steps({ step, labels }) {
  return (
    <ol className="ritual-steps" aria-label="Steps">
      {labels.map((l, i) => <li key={l} className={i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''} aria-current={i + 1 === step ? 'step' : undefined}>{l}</li>)}
    </ol>
  )
}

/** Pre-Market Check-In: releases and Sit Out bands → limits and readiness → stage today's windows. */
export function MorningCheckIn({ day, onClose, onChanged }) {
  useEsc(onClose)
  const session = day.session
  const view = usePolling(`/v2/rituals/${session}/morning`, {}, 0)
  const [step, setStep] = useState(1)
  const [readiness, setReadiness] = useState(day.ritual?.readiness ?? null)
  const [half, setHalf] = useState(day.ritual?.riskOverrideCents != null)
  const { busy, error, run } = useRun()
  const save = (body) => run(async () => { await postV2(`/v2/rituals/${session}/morning`, body); await onChanged() })
  const m = view.data
  const L = m?.limits
  return (
    <section className="ritual" aria-label="Start Day">
      <div className="ritual-head">
        <h3>Start Day · {longDate(session)}</h3>
        <Steps step={step} labels={['Releases', 'Limits', 'Windows']} />
        <button type="button" className="btn ghost small" disabled={busy} onClick={() => save({ skip: true }).then(onClose)}>Skip for today</button>
      </div>
      {!m && (view.error ? (
        <div className="retry-row">
          <p className="muted small">Couldn’t load Start Day.</p>
          <button type="button" className="btn ghost small" onClick={() => view.reload()}>Retry</button>
        </div>
      ) : <p className="muted small">Loading…</p>)}
      {m && step === 1 && (
        <div className="ritual-body">
          {m.releases.length
            ? <ul className="ritual-list">{m.releases.map((r) => (
              <li key={r.id}>{r.label}{r.at ? ` · ${formatClock(r.at)} ${zoneShortLabel()}` : ' · all day'}{r.sitOutMin ? ` · Sit out ${r.sitOutMin} min` : ''}
                {' · '}{r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noreferrer">{r.source}</a> : <span className="muted">{r.source}</span>}</li>))}</ul>
            : <p className="small">No scheduled releases today.</p>}
          {m.releases.some((r) => r.at) && <p className="muted small">Their Sit Out bands are shaded on your grid.</p>}
          <p className="small">{m.earningsChecked ? (m.earnings.length ? `Earnings today: ${m.earnings.map((e) => e.symbol).join(', ')}` : 'No watchlist earnings today.') : 'Earnings not checked.'}</p>
          {m.halfDay && <p className="small">Half day: the market closes at {formatClock(m.halfDay.closeAt)} {zoneShortLabel()}.</p>}
          {m.carryover && (
            <div className="muted small">
              <p>Last traded day, {longDate(m.carryover.session)}: {dollars(m.carryover.realizedPnlCents, { signed: true })} · {m.carryover.tradesTaken} trade{m.carryover.tradesTaken === 1 ? '' : 's'}</p>
              {m.carryover.trades?.length > 0 && <ul className="ritual-list">{m.carryover.trades.map((line) => <li key={line}>{line}</li>)}</ul>}
              {m.carryover.note && <p>Your note: “{m.carryover.note}”</p>}
            </div>
          )}
          <div className="ritual-actions">
            <button type="button" className="btn primary small" disabled={busy} onClick={async () => { if (await save({ placeSitOutBands: true })) setStep(2) }}>Next</button>
          </div>
        </div>
      )}
      {m && step === 2 && (
        <div className="ritual-body">
          <ul className="ritual-list">
            <li>Risk per trade {dollars(L.riskPerTradeCents)}{half ? ` · ${dollars(Math.floor(L.riskPerTradeCents / 200) * 100)} today` : ''}</li>
            <li>Daily loss limit {dollars(L.dailyLossLimitCents)} · {L.maxTradesPerDay} trades max · stop after {L.maxConsecutiveLosses} losses in a row</li>
            {L.closeOutAt && <li>Close-out {formatClock(L.closeOutAt)} {zoneShortLabel()} ({L.closeOutMinutesBeforeClose} min before the close)</li>}
            {L.pendingEffectiveSession && <li className="muted">Looser limits queued for {longDate(L.pendingEffectiveSession)}.</li>}
          </ul>
          <div className="ritual-tags" role="group" aria-label="Readiness (optional)">
            {READINESS.map(([k, t]) => (
              <button key={k} type="button" aria-pressed={readiness === k} className={`chip-filter${readiness === k ? ' on' : ''}`}
                onClick={() => { const next = readiness === k ? null : k; setReadiness(next); save({ readiness: next }) }}>{t}</button>
            ))}
          </div>
          {LOW.has(readiness) && (
            <label className="check small"><input type="checkbox" checked={half} disabled={busy}
              onChange={(e) => { setHalf(e.target.checked); save({ halfRisk: e.target.checked }) }} />
              {' '}Cut risk per trade in half today ({dollars(Math.floor(L.riskPerTradeCents / 200) * 100)})</label>
          )}
          <div className="ritual-actions">
            <button type="button" className="btn ghost small" onClick={() => setStep(1)}>Back</button>
            <button type="button" className="btn primary small" disabled={busy} onClick={async () => { if (await save({ confirmLimits: true })) setStep(3) }}>Confirm today’s limits</button>
          </div>
        </div>
      )}
      {m && step === 3 && (
        <div className="ritual-body">
          <p className="small">Place today’s windows from the tray or the dashed ideas; the bar below updates as you plan.</p>
          <BudgetBar day={day} />
          <div className="ritual-actions">
            <button type="button" className="btn ghost small" onClick={() => setStep(2)}>Back</button>
            <button type="button" className="btn primary small" disabled={busy} onClick={async () => { if (await save({ complete: true })) onClose() }}>Begin session</button>
          </div>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  )
}

const EXIT_LABEL = { stop: 'at your stop', goal: 'at your target', manual: 'by hand' }
const CHECK_IN_LABEL = { followed: 'Followed the plan', late: 'Late', moved_stop: 'Moved the stop', other: 'Other' }
const cost = (c) => (c > 0 ? `cost ${dollars(c)}` : c < 0 ? `saved ${dollars(-c)}` : 'none')

/** One trade in the wrap-up review: facts from the fills, the bars and the check-in. No grades. */
function TradeReviewRow({ t }) {
  const s = t.slippage ?? {}
  const x = t.excursions
  const a = t.afterExit
  return (
    <li className="ritual-trade">
      <p className="small"><strong>{t.symbol}</strong> · {t.qty} shares · bought {px(t.buy)}{t.planned?.entry != null ? ` (planned ${px(t.planned.entry)})` : ''}
        {t.closed ? <> · sold {px(t.sell)} {EXIT_LABEL[s.exitKind] ?? ''} · <span className={t.pnlCents >= 0 ? 'up' : 'down'}>{dollars(t.pnlCents, { signed: true })}</span></> : ' · still open'}</p>
      <ul className="ritual-list">
        {s.entry && <li>Entry slippage {cost(s.entry.cents)}{s.exit ? ` · exit slippage ${cost(s.exit.cents)}` : ''} <Gloss term="slippage" /></li>}
        {x && <li>While you held: best {px(x.best)} (+{dollars(x.mfe.cents)}), worst {px(x.worst)} (−{dollars(x.mae.cents)}) <Gloss term="mfeMae" /></li>}
        {a?.high && a.high.perShare > 0 && <li>After you sold: up to {px(a.high.price)} within {a.minutes} min ({dollars(a.high.cents, { signed: true })} on your shares){a.close ? `, closed at ${px(a.close.price)}` : ''}</li>}
        {a && !(a.high?.perShare > 0) && a.close && <li>After you sold: it didn’t trade above your sale in the next {a.minutes} min; closed at {px(a.close.price)}</li>}
        {t.checkIn ? <li>Check-in: {CHECK_IN_LABEL[t.checkIn] ?? t.checkIn}{t.note ? ` · “${t.note}”` : ''}</li> : t.closed && <li className="muted">No check-in yet</li>}
      </ul>
    </li>
  )
}

/** Close-Out Ritual: resolve open items → process review → carry drafts and close the desk. */
export function CloseOutRitual({ day, onClose, onChanged, onSelect }) {
  useEsc(onClose)
  const session = day.session
  const view = usePolling(`/v2/rituals/${session}/evening`, {}, 0)
  const [step, setStep] = useState(1)
  const [note, setNote] = useState('')
  const [carry, setCarry] = useState([])
  const [closed, setClosed] = useState(false)
  const { busy, error, run } = useRun()
  const e = view.data
  const open = (e?.openTrades.length ?? 0) + (e?.missingCheckIns.length ?? 0)
  const finish = () => run(async () => {
    await postV2(`/v2/rituals/${session}/evening`, { note: note || null, carry, complete: true })
    setClosed(true); await onChanged()
  })
  const skip = () => run(async () => { await postV2(`/v2/rituals/${session}/evening`, { skip: true }); await onChanged() }).then((ok) => { if (ok) onClose() })
  return (
    <section className="ritual" aria-label="Close Out">
      <div className="ritual-head">
        <h3>Close Out · {longDate(session)}</h3>
        <Steps step={step} labels={['Open items', 'Review', 'Drafts']} />
        <button type="button" className="btn ghost small" disabled={busy} onClick={skip}>Skip for today</button>
        <button type="button" className="btn ghost small" onClick={onClose}>Close</button>
      </div>
      {!e && (view.error ? (
        <div className="retry-row">
          <p className="muted small">Couldn’t load Close Out.</p>
          <button type="button" className="btn ghost small" onClick={() => view.reload()}>Retry</button>
        </div>
      ) : <p className="muted small">Loading…</p>)}
      {e && closed && <p className="small" role="status">Desk closed for {longDate(session)}.</p>}
      {e && !closed && step === 1 && (
        <div className="ritual-body">
          {open === 0 ? <p className="small">Everything is closed and checked in.</p> : (
            <ul className="ritual-list">
              {e.openTrades.map((t) => <li key={t.id}>{t.symbol} · still open — record your exit <button type="button" className="btn ghost small" onClick={() => onSelect({ id: `event:${t.id}`, kind: 'in_trade', at: Date.now() })}>Open</button></li>)}
              {e.missingCheckIns.map((t) => <li key={t.id}>{t.symbol} · “Was the plan followed?” not answered <button type="button" className="btn ghost small" onClick={() => onSelect({ id: `event:${t.id}`, kind: 'done', focus: 'review', at: Date.now() })}>Open</button></li>)}
            </ul>
          )}
          <div className="ritual-actions"><button type="button" className="btn primary small" onClick={() => setStep(2)}>Next</button></div>
        </div>
      )}
      {e && !closed && step === 2 && (
        <div className="ritual-body">
          {e.process?.state
            ? <p className="small"><strong>{STATE_LABEL[e.process.state] ?? e.process.state}</strong>{e.process.reasons.length ? ` · ${e.process.reasons.join(', ')}` : ''}</p>
            : <p className="small">No trades today.</p>}
          {e.trades?.length > 0 && (
            <ul className="ritual-trades" aria-label="Today’s trades">
              {e.trades.map((t) => <TradeReviewRow key={t.id} t={t} />)}
            </ul>
          )}
          <ul className="ritual-list">
            <li>P&amp;L {dollars(e.realizedPnlCents, { signed: true })} · {e.tradesTaken} trade{e.tradesTaken === 1 ? '' : 's'}</li>
            {e.process?.tiltTaxCents > 0 && <li>Tilt Tax {dollars(e.process.tiltTaxCents)} <Gloss term="tilt" /></li>}
            {e.process?.unpaidRiskCents > 0 && <li>Extra risk taken {dollars(e.process.unpaidRiskCents)}</li>}
          </ul>
          {e.regimeBackdrop && (
            <div className="ritual-regime-row" data-testid="evening-regime-backdrop">
              <span className="muted small">AE multi-session backdrop ({e.regimeBackdrop.symbol})</span>
              <RegimeBackdropTag regimeTag={e.regimeBackdrop} />
            </div>
          )}
          <div className="ritual-closeout-ops">
            {e.reconciliation?.connected
              ? <ReconciliationSummaryCard report={e.reconciliation.report} />
              : <p className="small muted">No broker connected</p>}
            <LockRiskEventsFeed events={e.lockEvents} />
          </div>
          <label className="ritual-note">Note for tomorrow <span className="muted">(optional)</span>
            <textarea rows={2} maxLength={280} value={note} onChange={(x) => setNote(x.target.value)} placeholder="One line about today." />
          </label>
          <div className="ritual-actions">
            <button type="button" className="btn ghost small" onClick={() => setStep(1)}>Back</button>
            <button type="button" className="btn primary small" onClick={() => setStep(3)}>Next</button>
          </div>
        </div>
      )}
      {e && !closed && step === 3 && (
        <div className="ritual-body">
          {e.drafts.length ? (
            <ul className="ritual-list">
              {e.drafts.map((d) => (
                <li key={d.id}><label className="check small"><input type="checkbox" checked={carry.includes(d.id)}
                  onChange={(x) => setCarry(x.target.checked ? [...carry, d.id] : carry.filter((i) => i !== d.id))} />
                  {' '}{d.title ? `${d.symbol} · ${d.title}` : d.symbol} <span className="muted">· {draftAgeText(d) ?? 'Draft'}</span> · Carry to tomorrow</label></li>
              ))}
            </ul>
          ) : <p className="small">No drafts in the tray.</p>}
          <div className="ritual-actions">
            <button type="button" className="btn ghost small" onClick={() => setStep(2)}>Back</button>
            <button type="button" className="btn primary small" disabled={busy} onClick={finish}>Close Out</button>
          </div>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  )
}
