// The Review (L2): what happened against the plan, after the exit is logged. Planned vs actual slippage, MFE / MAE
// from the 1-minute bars while the trade was open, the 4-tag check-in with an optional one-line note, and the
// step-back cue after a red trade. Shown in Live's bottom drawer and in the closed Details card on Schedule.
import { ctTime, zoneLabel } from './format.js'
import { useState } from 'react'
import { reviewOf } from '../../../server/src/v2/review.js'
import { money, price as px } from '../../../server/src/v2/explain.js'
import { useAction } from './actionsUi.jsx'
import { Gloss } from './Gloss.jsx'

export const CHECK_IN_TAGS = Object.freeze([['followed', 'Followed the plan'], ['late', 'Entered late'], ['moved_stop', 'Moved my stop'], ['other', 'Other']])
const NOTE_MAX = 140
const ctClock = (iso) => ctTime(iso)
const perShare = (v) => {
  const abs = Math.abs(v)
  return abs >= 1 ? `$${abs.toFixed(2)}` : `${Math.round(abs * 100)}¢`
}
const signedR = (r) => (r == null ? null : `${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(1)}R`)

function SlipRow({ label, s, worseWord }) {
  if (!s) return null
  const tone = s.perShare > 0 ? 'down' : s.perShare < 0 ? 'up' : ''
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{px(s.planned)}</td>
      <td>{px(s.actual)}</td>
      <td className={tone}>{s.perShare === 0 ? 'on plan' : `${perShare(s.perShare)} ${s.perShare > 0 ? worseWord : 'better'}`}</td>
      <td className={tone}>{s.cents === 0 ? '$0' : `${s.cents > 0 ? '−' : '+'}${money(Math.abs(s.cents))}`}</td>
    </tr>
  )
}

function CheckIn({ event, rv, actions }) {
  const { busy, error, run } = useAction()
  const [editing, setEditing] = useState(!rv.checkIn)
  const [tag, setTag] = useState(rv.checkIn)
  const [note, setNote] = useState(rv.note ?? '')
  if (!editing) {
    return (
      <div className="review-checkin done">
        <span>Check-in: <strong>{CHECK_IN_TAGS.find(([k]) => k === rv.checkIn)?.[1]}</strong>{rv.note && <span className="muted"> · “{rv.note}”</span>}</span>
        <button type="button" className="btn ghost small" onClick={() => setEditing(true)}>Change</button>
      </div>
    )
  }
  return (
    <form className="review-checkin" onSubmit={(e) => { e.preventDefault(); if (tag) run(async () => { await actions.checkIn(event.id, tag, note.trim() || null); setEditing(false) }) }}>
      <div role="group" aria-label="Was the plan followed?" className="tags">
        <span>Was the plan followed?</span>
        {CHECK_IN_TAGS.map(([k, label]) => (
          <button key={k} type="button" className={`btn outline small${tag === k ? ' on' : ''}`} aria-pressed={tag === k} onClick={() => setTag(k)}>{label}</button>
        ))}
      </div>
      <div className="note-row">
        <input aria-label="Note (optional)" placeholder="One line, optional" maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="submit" className="btn primary small" disabled={busy || !tag}>Save</button>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
    </form>
  )
}

export function Review({ event, day, bars = null, feed = null, actions }) {
  const rv = reviewOf(event, { bars })
  if (!rv?.closed) return null
  const x = rv.excursions
  const s = rv.slippage
  const red = rv.pnlCents < 0
  const cooldown = day?.risk?.cooldownUntil && day?.now && Date.parse(day.risk.cooldownUntil) > Date.parse(day.now) ? day.risk.cooldownUntil : null
  return (
    <section id="sheet-review" className="review" aria-label="Review">
      <div className="review-head">
        <strong className={red ? 'down' : rv.pnlCents > 0 ? 'up' : ''}>
          {rv.pnlCents > 0 ? `Made ${money(rv.pnlCents)}` : rv.pnlCents < 0 ? `Lost ${money(Math.abs(rv.pnlCents))}` : `Break-even ${money(0)}`}
        </strong>
        {rv.r != null && <span className="muted small">{signedR(rv.r)} <Gloss term="r" /></span>}
        <span className="muted small">{rv.qty} shares · bought {px(rv.buy)} at {ctClock(rv.boughtAt)}, sold {px(rv.sell)} at {ctClock(rv.soldAt)}</span>
      </div>

      {red && (day?.risk?.cooldownMinutes ?? 5) > 0 && (
        <p className="step-back-cue" role="status">
          Post-loss cooldown: new watch alerts pause for {day?.risk?.cooldownMinutes ?? 5} minutes.{cooldown && <> Watching resumes at {ctClock(cooldown)} {zoneLabel()}.</>} <Gloss term="stepBack" />
        </p>
      )}

      {s.entry && (
        <p className="muted small tabular-nums">
          Entry price: {s.entry.perShare === 0 ? 'on plan' : `${perShare(s.entry.perShare)} per share ${s.entry.perShare > 0 ? 'worse' : 'better'}`}.
          {s.exit ? ` Exit price: ${s.exit.perShare === 0 ? 'on plan' : `${perShare(s.exit.perShare)} per share ${s.exit.perShare > 0 ? 'worse' : 'better'}`}.` : ''}
        </p>
      )}

      <CheckIn key={`${event.id}:${rv.checkIn}:${rv.note}`} event={event} rv={rv} actions={actions} />

      <details className="review-stats">
        <summary>Price and move details</summary>
        <div className="review-grid">
          <div className="review-block">
            <h4>Slippage <Gloss term="slippage" /></h4>
            <table className="slip">
              <thead><tr><th /><th>Planned</th><th>Got</th><th>Per share</th><th>Cost</th></tr></thead>
              <tbody>
                <SlipRow label="Entry" s={s.entry} worseWord="worse" />
                {s.exit ? <SlipRow label={s.exitKind === 'goal' ? 'Target' : 'Stop'} s={s.exit} worseWord="worse" />
                  : <tr><th scope="row">Exit</th><td colSpan={4} className="muted">By hand at {px(rv.sell)} — no planned exit price to compare</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="review-block">
            <h4>Best and worst while you held <Gloss term="mfeMae" /></h4>
            {x ? (
              <>
                <dl className="excursions">
                  <div><dt>MFE (best)</dt><dd className="up">{px(x.best)} · +{money(x.mfe.cents)}{x.mfe.r != null ? ` · ${x.mfe.r.toFixed(1)}R` : ''}</dd></div>
                  <div><dt>MAE (worst)</dt><dd className="down">{px(x.worst)} · −{money(x.mae.cents)}{x.mae.r != null ? ` · ${x.mae.r.toFixed(1)}R` : ''}</dd></div>
                </dl>
                {x.captured == null ? <p className="small muted">Price never went above your buy while you held.</p>
                  : x.captured < 0 ? <p className="small">It was up as much as {money(x.mfe.cents)} before it turned and you sold below your buy.</p>
                    : <p className="small">You kept {Math.round(x.captured * 100)}% of the best move{x.gaveBack && x.gaveBack.cents > 0 ? ` and gave back ${money(x.gaveBack.cents)}` : ''}.</p>}
                <p className="muted tiny">From {x.minutes} one-minute bar{x.minutes === 1 ? '' : 's'} ({feed === 'sip' ? 'full-market prices' : 'IEX prices; full-market prices replace them after the close'}).</p>
              </>
            ) : <p className="muted small">{bars ? 'No recorded minute prices while you held.' : 'Loading minute prices…'}</p>}
          </div>
        </div>
      </details>
    </section>
  )
}
