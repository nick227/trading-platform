// Unscheduled tray (L4): ideas kept off the grid until you give them a time. Sits between the day header and
// the 7 AM line; hidden when empty, collapsed by default. Only blocks placed on today's grid can watch or alert.
import { useState } from 'react'
import { TRAY_CHIPS, chipCounts, trayRow, ctTimeToIso } from './tray.js'
import { formatClock, displayZone, zoneShiftMin } from '../../../server/src/v2/displayTime.js'
import { ctMinutes, zoneLabel } from './format.js'
import { placeWarning } from './budgetCopy.js'
import { usePolling } from './api.js'

const dayShort = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

/** Default window: the next half hour after now (or the open), for an hour. */
function defaultWindow(day) {
  const open = day?.calendar ? ctMinutes(day.calendar.openAt) : 510
  const now = day?.session === day?.today ? ctMinutes(day.now) : open
  const start = Math.max(open + 5, Math.ceil((now + 1) / 30) * 30)
  const shift = zoneShiftMin(day?.calendar?.openAt ?? Date.now()) // the inputs read in the display zone
  return { start: hhmm(start + shift), end: hhmm(start + 60 + shift) }
}

function useRun() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const run = async (fn) => {
    setBusy(true); setError(null)
    try { await fn(); return true } catch (err) { setError(err?.message ?? 'Something went wrong — try again'); return false } finally { setBusy(false) }
  }
  return { busy, error, run }
}

function LevelInputs({ v, set }) {
  return (
    <>
      <label>Buy if it hits<input inputMode="decimal" value={v.entryPrice} onChange={(e) => set({ ...v, entryPrice: e.target.value })} placeholder="$" /></label>
      <label>Get out<input inputMode="decimal" value={v.stopPrice} onChange={(e) => set({ ...v, stopPrice: e.target.value })} placeholder="$" /></label>
      <label>Goal<input inputMode="decimal" value={v.goalPrice} onChange={(e) => set({ ...v, goalPrice: e.target.value })} placeholder="$" /></label>
    </>
  )
}
const OTHER = '__other__'
const blankToNull = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, x === '' ? null : x]))

/** "+ New idea": saved to the tray with whatever is known so far. */
export function NewIdeaForm({ symbols, defaultSymbol, onCreate, onClose }) {
  const [v, setV] = useState({ symbol: symbols.includes(defaultSymbol) ? defaultSymbol : symbols[0] ?? '', title: '', thesis: '', entryPrice: '', stopPrice: '', goalPrice: '' })
  const [other, setOther] = useState('') // L7: a ticker not on the watchlist (looked up on save; daily context only)
  const { busy, error, run } = useRun()
  const submit = async (e) => {
    e.preventDefault()
    const symbol = v.symbol === OTHER ? other.trim().toUpperCase() : v.symbol || symbols[0]
    if (await run(() => onCreate(blankToNull({ ...v, symbol, custom: true, state: 'unscheduled' })))) onClose()
  }
  return (
    <form className="tray-form" aria-label="New idea" onSubmit={submit}>
      <div className="tray-form-row">
        <label>Stock<select value={v.symbol} onChange={(e) => setV({ ...v, symbol: e.target.value })}>{symbols.map((s) => <option key={s}>{s}</option>)}<option value={OTHER}>Other…</option></select></label>
        {v.symbol === OTHER && <label>Ticker<input value={other} maxLength={8} required placeholder="COIN" onChange={(e) => setOther(e.target.value.toUpperCase())} /></label>}
        <label className="grow">Name <span className="muted">(optional)</span><input maxLength={80} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Mid-morning pullback hold" /></label>
      </div>
      <div className="tray-form-row"><LevelInputs v={v} set={setV} /></div>
      <label>Note <span className="muted">(optional)</span><textarea rows={2} maxLength={500} value={v.thesis} onChange={(e) => setV({ ...v, thesis: e.target.value })} placeholder="What you’re waiting for, in a sentence." /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="tray-form-actions">
        <span className="muted tiny">{v.symbol === OTHER ? 'A ticker off your watchlist gets daily levels only — add it to the watchlist for history and live prices.' : 'Prices can wait. It stays in Unscheduled until you place it on the grid.'}</span>
        <button type="button" className="btn ghost small" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn primary small" disabled={busy}>Save to Unscheduled</button>
      </div>
    </form>
  )
}

function TrayItem({ e, day, actions, onPlaced }) {
  const [mode, setMode] = useState(null) // place | edit | delete
  const [win, setWin] = useState(() => defaultWindow(day))
  const v0 = e.current ?? {}
  const [edit, setEdit] = useState({ title: e.title ?? '', thesis: e.thesis ?? '', entryPrice: v0.entryPrice ?? '', stopPrice: v0.stopPrice ?? '', goalPrice: v0.goalPrice ?? '' })
  const { busy, error, run } = useRun()
  const row = trayRow(e, e.current?.sizingInputs?.riskCents ?? day?.risk?.riskPerTradeCents)
  const canPlace = day?.calendar && day.session >= day.today
  const hasContent = row.draft === false || Boolean(e.thesis) || Boolean(e.title)
  const place = () => run(async () => {
    const r = await actions.schedule(e.id, { windowStartAt: ctTimeToIso(day, win.start), windowEndAt: ctTimeToIso(day, win.end) })
    onPlaced(r)
  })
  return (
    <li className="tray-item">
      <div className="tray-line">
        <span className="tray-text">
          <strong>{row.text}</strong>
          {row.draft && <span className="badge pill-plain">Draft</span>}
          {e.age?.archivesTonight && <span className="muted tiny archives-tonight">Archives tonight</span>}
          {(e.title || e.carried) && (
            <small className="muted">{[e.title, e.carried ? `Saved ${dayShort(e.session)}` : null].filter(Boolean).join(' · ')}</small>
          )}
        </span>
        {!mode && (
          <span className="tray-actions">
            {canPlace && <button type="button" className="btn ghost small" onClick={() => setMode('place')}>Place on grid</button>}
            <button type="button" className="btn ghost small" onClick={() => setMode('edit')}>Edit</button>
            <button type="button" className="btn ghost small" onClick={() => (hasContent ? setMode('delete') : run(() => actions.cancel(e.id)))}>Delete</button>
          </span>
        )}
      </div>
      {mode === 'place' && (
        <div className="tray-inline" role="group" aria-label={`Place ${e.symbol} on the grid`}>
          <label>From<input type="time" step={300} value={win.start} onChange={(x) => setWin({ ...win, start: x.target.value })} /></label>
          <label>To<input type="time" step={300} value={win.end} onChange={(x) => setWin({ ...win, end: x.target.value })} /></label>
          <span className="muted tiny">{zoneLabel()} · {dayShort(day.session)}</span>
          <button type="button" className="btn ghost small" onClick={() => setMode(null)}>Cancel</button>
          <button type="button" className="btn primary small" disabled={busy} onClick={place}>Place</button>
          {placeWarning(day, v0.sizingInputs?.riskCents, { practice: v0.sizingInputs?.practiceOnly }) && (
            <p className="budget-warn small" role="note">{placeWarning(day, v0.sizingInputs?.riskCents, { practice: v0.sizingInputs?.practiceOnly })}</p>
          )}
        </div>
      )}
      {mode === 'edit' && (
        <form className="tray-form" aria-label={`Edit ${e.symbol}`} onSubmit={async (x) => {
          x.preventDefault()
          if (await run(() => actions.edit(e.id, blankToNull(edit)))) setMode(null)
        }}>
          <label className="grow">Name<input maxLength={80} value={edit.title} onChange={(x) => setEdit({ ...edit, title: x.target.value })} /></label>
          <div className="tray-form-row"><LevelInputs v={edit} set={setEdit} /></div>
          <label>Note<textarea rows={2} maxLength={500} value={edit.thesis} onChange={(x) => setEdit({ ...edit, thesis: x.target.value })} /></label>
          <div className="tray-form-actions">
            <button type="button" className="btn ghost small" onClick={() => setMode(null)}>Cancel</button>
            <button type="submit" className="btn primary small" disabled={busy}>Save</button>
          </div>
        </form>
      )}
      {mode === 'delete' && (
        <div className="tray-inline" role="group" aria-label={`Delete ${e.symbol}`}>
          <span className="small">Delete this idea and its prices{e.thesis ? ' and note' : ''}?</span>
          <button type="button" className="btn ghost small" onClick={() => setMode(null)}>Keep</button>
          <button type="button" className="btn outline small" disabled={busy} onClick={() => run(() => actions.cancel(e.id))}>Delete</button>
        </div>
      )}
      {e.thesis && mode !== 'edit' && <p className="muted small tray-note">{e.thesis}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </li>
  )
}

const isoToInput = (iso) => {
  const d = new Date(iso)
  return d.toLocaleTimeString('en-GB', { timeZone: displayZone(), hour: '2-digit', minute: '2-digit', hour12: false })
}


/** One Idea Lab card: plain headline, where it comes from, and a place-on-grid flow that reports what the server found. */
function IdeaCard({ c, day, actions, onPlaced }) {
  const [mode, setMode] = useState(null) // place | why
  const [win, setWin] = useState(() => (c.suggestedWindow ? { start: isoToInput(c.suggestedWindow.startAt), end: isoToInput(c.suggestedWindow.endAt) } : defaultWindow(day)))
  const [result, setResult] = useState(null)
  const { busy, error, run } = useRun()
  const rule = c.kind === 'rule'
  const place = () => run(async () => {
    const body = { windowStartAt: ctTimeToIso(day, win.start), windowEndAt: ctTimeToIso(day, win.end) }
    const r = await actions.promote(c.id, body)
    setResult(r); setMode(null)
    if (!r.chaseCheck?.chased && !r.chaseCheck?.alreadyBroken && !r.pairedWarning && !r.overlappingEvents?.length) onPlaced(r)
  })
  const when = c.suggestedWindow ? `${formatClock(c.suggestedWindow.startAt)}–${formatClock(c.suggestedWindow.endAt)}` : null
  if (result) {
    const notes = [result.chaseCheck?.message, result.pairedWarning?.message,
      ...(result.overlappingEvents ?? []).map((o) => `Your ${o.symbol} block is watching during this time.`)].filter(Boolean)
    return (
      <li className="tray-item idea-card placed">
        <div className="tray-line"><span className="tray-text"><strong>{c.headline}</strong><small className="muted">Placed on the grid.</small></span>
          <span className="tray-actions"><button type="button" className="btn ghost small" onClick={() => onPlaced(result)}>Open it</button></span></div>
        {notes.map((n) => <p key={n} className="chase-line small" role="note">{n}</p>)}
        {(result.overlappingEvents ?? []).filter((o) => !o.paused).map((o) => (
          <button key={o.id} type="button" className="btn ghost small" disabled={busy} onClick={() => run(() => actions.setState(o.id, 'planned'))}>Stop watching {o.symbol} for now</button>
        ))}
        {error && <p className="form-error" role="alert">{error}</p>}
      </li>
    )
  }
  return (
    <li className={`tray-item idea-card tier-${c.tier}`}>
      <div className="tray-line">
        <span className="tray-text">
          <span className="tier-pill">{c.tierLabel}</span>
          <strong>{c.headline}</strong>
          <small className="muted">{[when, c.evidence?.summary].filter(Boolean).join(' · ')}</small>
          {c.practiceOnly && <small className="muted">Practice only · risk capped at {`$${Math.round((c.riskCapCents ?? 2500) / 100)}`}</small>}
        </span>
        {!mode && (
          <span className="tray-actions">
            <button type="button" className="btn ghost small" aria-expanded={false} onClick={() => setMode('why')}>Why</button>
            {day?.session === day?.today && <button type="button" className="btn ghost small" onClick={() => setMode('place')}>{rule ? 'Add to schedule' : 'Place on grid'}</button>}
          </span>
        )}
      </div>
      {mode === 'why' && (
        <div className="idea-why">
          <ul>{c.whyLines.map((w) => <li key={w.text}>{w.text} <span className="muted tiny">· {w.source}</span></li>)}</ul>
          {c.evidence?.sourceUrl && <a className="small" href={c.evidence.sourceUrl} target="_blank" rel="noreferrer">Official calendar</a>}
          <button type="button" className="btn ghost small" onClick={() => setMode(null)}>Close</button>
        </div>
      )}
      {mode === 'place' && (
        <div className="tray-inline" role="group" aria-label={`Place ${c.symbol ?? 'Sit out'} on the grid`}>
          <label>From<input type="time" step={300} value={win.start} onChange={(x) => setWin({ ...win, start: x.target.value })} /></label>
          <label>To<input type="time" step={300} value={win.end} onChange={(x) => setWin({ ...win, end: x.target.value })} /></label>
          <span className="muted tiny">{zoneLabel()} · {dayShort(day.session)}</span>
          <button type="button" className="btn ghost small" onClick={() => setMode(null)}>Cancel</button>
          <button type="button" className="btn primary small" disabled={busy} onClick={place}>{rule ? 'Add' : 'Place'}</button>
          {!rule && placeWarning(day, c.practiceOnly ? 0 : day?.risk?.riskPerTradeCents, { practice: c.practiceOnly }) && (
            <p className="budget-warn small" role="note">{placeWarning(day, day.risk.riskPerTradeCents)}</p>
          )}
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </li>
  )
}

/** Archived drafts (L9): a muted footer link opens them grouped by day, each with Restore to today or Remove. */
function ArchiveDrawer({ count, actions }) {
  const [open, setOpen] = useState(false)
  const [confirmRemoveId, setConfirmRemoveId] = useState(null)
  const list = usePolling(open ? '/v2/events/archived' : null, {}, 0)
  const { busy, error, run } = useRun()
  const items = list.data?.items ?? []
  const days = [...new Set(items.map((e) => e.session))]
  const act = (fn) => run(async () => { await fn(); setConfirmRemoveId(null); await list.reload() })
  return (
    <div className="archive">
      <button type="button" className="link-btn muted tiny" aria-expanded={open} onClick={() => setOpen(!open)}>Archived drafts ({count})</button>
      {open && (
        <div className="archive-body" aria-label="Archived drafts">
          {!list.data && (list.error ? (
            <div className="retry-row">
              <p className="muted tiny">Couldn’t load archived drafts.</p>
              <button type="button" className="btn ghost small" onClick={() => list.reload()}>Retry</button>
            </div>
          ) : <p className="muted tiny">Loading…</p>)}
          {days.map((d) => (
            <div key={d}>
              <p className="muted tiny archive-day">Saved {dayShort(d)}</p>
              <ul className="tray-list">
                {items.filter((e) => e.session === d).map((e) => (
                  <li key={e.id} className="tray-item">
                    <div className="tray-line">
                      <span className="tray-text"><strong>{trayRow(e).text}</strong>{e.title && <small className="muted">{e.title}</small>}</span>
                      {confirmRemoveId !== e.id && (
                        <span className="tray-actions">
                          <button type="button" className="btn ghost small" disabled={busy} onClick={() => act(() => actions.restore(e.id))}>Restore to today</button>
                          <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirmRemoveId(e.id)}>Remove</button>
                        </span>
                      )}
                    </div>
                    {confirmRemoveId === e.id && (
                      <div className="tray-inline" role="group" aria-label={`Remove ${e.symbol} permanently`}>
                        <span className="small">Remove permanently?</span>
                        <button type="button" className="btn ghost small" disabled={busy} onClick={() => setConfirmRemoveId(null)}>Keep</button>
                        <button type="button" className="btn outline small" disabled={busy} onClick={() => act(() => actions.cancel(e.id))}>Remove</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
      )}
    </div>
  )
}

export function UnscheduledTray({ day, ideas = null, actions, composing, onCloseCompose, symbols, defaultSymbol, onPlaced }) {
  const drafts = day?.unscheduled ?? []
  const cards = ideas?.cards ?? []
  const [open, setOpen] = useState(false)
  const [chip, setChip] = useState('all')
  const total = cards.length + drafts.length
  const archived = day?.archivedCount ?? 0
  if (!total && !composing && !archived) return null
  const counts = chipCounts(cards, drafts)
  const active = counts[chip] ? chip : 'all'
  const shownCards = active === 'all' ? cards : cards.filter((c) => c.tier === active)
  return (
    <section className={`tray${open ? ' open' : ''}`} aria-label="Unscheduled ideas">
      {composing && <NewIdeaForm symbols={symbols} defaultSymbol={defaultSymbol} onCreate={async (body) => { await actions.createIdea({ ...body, session: day?.session }); setOpen(true) }} onClose={onCloseCompose} />}
      {(total > 0 || archived > 0) && (() => {
        const tierSummary = TRAY_CHIPS.filter((c) => c.key !== 'all' && counts[c.key] > 0)
          .map((c) => `${counts[c.key]} ${c.label}`).join(' · ')
        return (
          <button type="button" className="tray-bar" aria-expanded={open} onClick={() => setOpen(!open)}>
            Unscheduled Ideas · {total}{!open && tierSummary ? ` (${tierSummary})` : ''} <span aria-hidden>{open ? '▾' : '▸'}</span>
          </button>
        )
      })()}
      {open && (total > 0 || archived > 0) && (
        <div className="tray-body">
          <div className="tray-chips" role="group" aria-label="Filter unscheduled ideas">
            {TRAY_CHIPS.filter((c) => c.key === 'all' || counts[c.key]).map((c) => (
              <button key={c.key} type="button" title={c.gloss} aria-pressed={active === c.key} className={`chip-filter${active === c.key ? ' on' : ''}`}
                onClick={() => setChip(c.key)}>
                {c.label}{c.key !== 'all' ? ` · ${counts[c.key]}` : ''}
              </button>
            ))}
          </div>
          <ul className="tray-list">
            {shownCards.map((c) => <IdeaCard key={c.id} c={c} day={day} actions={actions} onPlaced={onPlaced} />)}
            {active === 'all' && drafts.map((e) => <TrayItem key={e.id} e={e} day={day} actions={actions} onPlaced={onPlaced} />)}
          </ul>
          <p className="muted tiny tray-foot">Ideas are generated from prices available now. Only blocks placed on today’s grid can watch or alert.</p>
          {archived > 0 && <ArchiveDrawer count={archived} actions={actions} />}
        </div>
      )}
    </section>
  )
}
