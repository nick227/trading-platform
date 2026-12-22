// L9: the live risk budget bar above the grid, the optional Pre-Market Check-In (P) and the Close-Out Ritual.
// Inline panels in the day column (no modal, no tour); about 90 seconds each; Esc or "Skip for today" dismisses.
import { useEffect, useState } from 'react'
import { usePolling, postV2 } from './api.js'
import { dollars, longDate } from './format.js'
import { formatClock, zoneShortLabel } from '../../../server/src/v2/displayTime.js'
import { budgetReadout, budgetSegments, practiceNote, closeOutText, draftAgeText } from './budgetCopy.js'
import { Gloss } from './Gloss.jsx'

const STATE_LABEL = { clean: 'Clean', minor_slip: 'Minor slip', rule_break: 'Rule break', disciplined_wait: 'Watched, no triggers', missed_trigger: 'Buy signal missed', inactive: 'No blocks planned', future_planned: 'Scheduled' }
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

function useEsc(onClose) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
}

/** The budget bar: realized loss, active risk, planned risk and what's left of the daily loss limit. */
export function BudgetBar({ day, onWrapUp }) {
  const b = day?.riskBudget
  if (!b || !day.calendar) return null
  const segs = budgetSegments(b)
  const over = segs.some((s) => s.over > 0)
  const note = practiceNote(b)
  const pill = day.session === day.today ? closeOutText(day.closeOutTimer) : null
  const isToday = day.session === day.today
  const wrap = isToday && !day.ritual?.eveningCompletedAt && (day.closeOutTimer?.wrapUp || day.risk?.locked)
  const override = day.risk?.profileRiskPerTradeCents != null
  return (
    <div className="budget-bar" aria-label="Risk budget">
      <div className="budget-track" role="img" aria-label={`${budgetReadout(b)}${over ? ' · over the daily limit' : ''}`}>
        {segs.map((s) => <span key={s.key} className={`seg seg-${s.key}`} style={{ width: `${s.width}%` }} title={`${s.label} ${dollars(s.cents)}`} />)}
        {over && <span className="seg-over" title="Planned past the daily limit" />}
      </div>
      <div className="budget-line">
        <span className="budget-readout">{budgetReadout(b)}<Gloss term="budget" /></span>
        {note && <span className="muted tiny">{note}</span>}
        {override && <span className="muted tiny">Risk per trade {dollars(day.risk.riskPerTradeCents)} today</span>}
        {b.limitsConfirmed && <span className="badge pill-plain">Limits confirmed</span>}
        {pill && <span className={`closeout-pill closeout-${day.closeOutTimer.level}`} role="status">{pill}</span>}
        {wrap && <button type="button" className="btn ghost small" onClick={onWrapUp}>Wrap up today</button>}
        {isToday && day.ritual?.eveningCompletedAt && <span className="muted tiny">Desk closed for {longDate(day.session)}.</span>}
      </div>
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
    <section className="ritual" aria-label="Pre-market check-in">
      <div className="ritual-head">
        <h3>Pre-market check-in · {longDate(session)}</h3>
        <Steps step={step} labels={['Releases', 'Limits', 'Windows']} />
        <button type="button" className="btn ghost small" disabled={busy} onClick={() => save({ skip: true }).then(onClose)}>Skip for today</button>
      </div>
      {!m && <p className="muted small">{view.error ? 'Couldn’t load the check-in.' : 'Loading…'}</p>}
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
          {m.carryover && <p className="muted small">Last traded day: {m.carryover.line}{m.carryover.note ? ` · “${m.carryover.note}”` : ''}</p>}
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
  return (
    <section className="ritual" aria-label="Close-out ritual">
      <div className="ritual-head">
        <h3>Wrap up · {longDate(session)}</h3>
        <Steps step={step} labels={['Open items', 'Review', 'Drafts']} />
        <button type="button" className="btn ghost small" onClick={onClose}>Close</button>
      </div>
      {!e && <p className="muted small">{view.error ? 'Couldn’t load the wrap-up.' : 'Loading…'}</p>}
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
          <ul className="ritual-list">
            <li>P&amp;L {dollars(e.realizedPnlCents, { signed: true })} · {e.tradesTaken} trade{e.tradesTaken === 1 ? '' : 's'}</li>
            {e.process?.tiltTaxCents > 0 && <li>Tilt Tax {dollars(e.process.tiltTaxCents)} <Gloss term="tilt" /></li>}
            {e.process?.unpaidRiskCents > 0 && <li>Extra risk taken {dollars(e.process.unpaidRiskCents)}</li>}
          </ul>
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
            <button type="button" className="btn primary small" disabled={busy} onClick={finish}>Close out today</button>
          </div>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>
  )
}
