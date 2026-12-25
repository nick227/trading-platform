// 1-step "+ Schedule trade" modal: Date, Ticker, Entry / Stop / Target (with 1.5R/2R/3R presets),
// Time window presets, live share & dollar-risk sizing, and honest Reminders / Alpaca / Schwab selector.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { zoneShiftMin } from '../../../server/src/v2/displayTime.js'
import { ctMinutes, dollars, longDate, nextTradingDay, zoneLabel } from './format.js'
import { sizeLong } from './sizing.js'
import { placeWarning } from './budgetCopy.js'

const OTHER = '__other__'
const hhmm = (min) => {
  const clamped = Math.max(0, Math.min(23 * 60 + 55, Math.round(min)))
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`
}
const blankToNull = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, x === '' ? null : x]))

/** Anchor for 9:30 AM ET (8:30 AM CT) on a given YYYY-MM-DD trading day, DST-safe. */
function sessionOpenIso(session, referenceDay = null) {
  if (referenceDay?.session === session && referenceDay?.calendar?.openAt) return referenceDay.calendar.openAt
  // Check both UTC offsets for 9:30 AM Eastern (EDT = 13:30Z, EST = 14:30Z).
  const est = new Date(`${session}T14:30:00.000Z`)
  const edt = new Date(`${session}T13:30:00.000Z`)
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })
  return fmt.format(edt) === '09:30' ? edt.toISOString() : est.toISOString()
}

/** Convert "HH:MM" in the user's display timezone on `session` (YYYY-MM-DD) to ISO UTC. */
export function sessionTimeToIso(session, timeStr, referenceDay = null) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(timeStr ?? '')
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(session ?? '')) return null
  const openIso = sessionOpenIso(session, referenceDay)
  const min = Number(m[1]) * 60 + Number(m[2]) - zoneShiftMin(openIso)
  return new Date(Date.parse(openIso) + (min - (8 * 60 + 30)) * 60_000).toISOString()
}

/** Default 1-hour window starting at `startMinCt` (or the next half hour after now / open), clamped inside the session. */
export function defaultPlanWindow(day, startMinCt = null, targetSession = null) {
  const s = targetSession ?? day?.session
  const isToday = s != null && s === day?.today
  const open = isToday && day?.calendar ? ctMinutes(day.calendar.openAt) : 510
  const closeOutMin = isToday && day?.calendar
    ? ctMinutes(day.calendar.closeAt) - (day?.risk?.closeOutMinutesBeforeClose ?? 5)
    : 895
  let start
  if (startMinCt != null) {
    start = Math.max(open, Math.min(closeOutMin - 15, startMinCt))
  } else if (isToday) {
    const now = ctMinutes(day.now)
    const nextHalf = Math.max(open + 5, Math.ceil((now + 1) / 30) * 30)
    start = Math.min(closeOutMin - 15, nextHalf)
  } else {
    start = open + 5
  }
  const end = Math.min(closeOutMin, start + 60)
  const openIso = s ? sessionOpenIso(s, day) : (day?.calendar?.openAt ?? Date.now())
  const shift = zoneShiftMin(openIso)
  return { start: hhmm(start + shift), end: hhmm(Math.max(start + 5, end) + shift) }
}

export function windowPreset(session, day, startCtMin, endCtMin) {
  const openIso = session ? sessionOpenIso(session, day) : (day?.calendar?.openAt ?? Date.now())
  const shift = zoneShiftMin(openIso)
  return { start: hhmm(startCtMin + shift), end: hhmm(endCtMin + shift) }
}

/** Convert an ISO timestamp to "HH:MM" in the user's display timezone for `<input type="time">`. */
export function isoToClockInput(iso) {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const min = ctMinutes(ms) + zoneShiftMin(iso)
  return hhmm(min)
}

function initialValuesFrom(initial, symbols, defaultSymbol) {
  const fallbackSym = symbols.includes(defaultSymbol) ? defaultSymbol : (symbols[0] ?? '')
  if (initial?.kind === 'prediction' && initial.prediction) {
    const p = initial.prediction
    const lv = p.resolved ?? p.rules ?? {}
    return {
      symbol: p.symbol || fallbackSym,
      title: '',
      thesis: '',
      entryPrice: lv.entry != null ? String(Number(lv.entry)) : '',
      stopPrice: lv.stop != null ? String(Number(lv.stop)) : '',
      goalPrice: lv.goal != null ? String(Number(lv.goal)) : '',
    }
  }
  if (initial?.kind === 'card' && initial.card) {
    const c = initial.card
    const lv = c.levels ?? {}
    return {
      symbol: c.symbol || fallbackSym,
      title: c.tier === 'tested' ? '' : String(c.headline ?? '').replace(`${c.symbol} · `, '').slice(0, 80),
      thesis: (c.whyLines ?? []).map((w) => w.text).join(' ').slice(0, 500),
      entryPrice: lv.entryPrice != null ? String(Number(lv.entryPrice)) : '',
      stopPrice: lv.stopPrice != null ? String(Number(lv.stopPrice)) : '',
      goalPrice: lv.goalPrice != null ? String(Number(lv.goalPrice)) : '',
    }
  }
  if ((initial?.kind === 'draft' || initial?.kind === 'duplicate') && initial.event) {
    const e = initial.event
    const v = e.current ?? {}
    return {
      symbol: e.symbol || fallbackSym,
      title: e.title ?? '',
      thesis: e.thesis ?? '',
      entryPrice: v.entryPrice != null ? String(Number(v.entryPrice)) : '',
      stopPrice: v.stopPrice != null ? String(Number(v.stopPrice)) : '',
      goalPrice: v.goalPrice != null ? String(Number(v.goalPrice)) : '',
    }
  }
  return {
    symbol: fallbackSym,
    title: '',
    thesis: '',
    entryPrice: '',
    stopPrice: '',
    goalPrice: '',
  }
}

export function PlanTradeModal({
  day,
  symbols = [],
  defaultSymbol = '',
  initialStartMin = null,
  initial = null,
  onSchedule,
  onSaveDraft,
  onClose,
}) {
  const kind = initial?.kind ?? null
  const isIdeaMode = initial?.mode === 'idea' && !kind
  const isSystemFork = kind === 'prediction' || kind === 'card'
  const isDraftEdit = kind === 'draft'
  const isDuplicate = kind === 'duplicate'
  const todayStr = day?.today ?? day?.session ?? ''
  const tomorrowStr = todayStr ? nextTradingDay(todayStr) : ''

  const initialSession = (() => {
    if (isDuplicate && initial.targetSession) return initial.targetSession
    if (kind === 'prediction' && initial.prediction?.session) return initial.prediction.session
    if (kind === 'card' && initial.card?.session) return initial.card.session
    if (initialStartMin == null && !isDraftEdit && !isIdeaMode && day?.session === todayStr && day && !day.marketOpen && tomorrowStr) {
      return tomorrowStr
    }
    return day?.session ?? todayStr
  })()

  const initialWindow = (() => {
    if (initial?.dropWindow?.startMin != null && initial?.dropWindow?.endMin != null) {
      return windowPreset(initialSession, day, initial.dropWindow.startMin, initial.dropWindow.endMin)
    }
    if (kind === 'prediction' && initial.prediction?.windowStartAt && initial.prediction?.windowEndAt) {
      return { start: isoToClockInput(initial.prediction.windowStartAt), end: isoToClockInput(initial.prediction.windowEndAt) }
    }
    if (kind === 'card' && initial.card?.suggestedWindow?.startAt && initial.card?.suggestedWindow?.endAt) {
      return { start: isoToClockInput(initial.card.suggestedWindow.startAt), end: isoToClockInput(initial.card.suggestedWindow.endAt) }
    }
    if ((isDraftEdit || isDuplicate) && initial.event?.current?.windowStartAt && initial.event?.current?.windowEndAt) {
      return { start: isoToClockInput(initial.event.current.windowStartAt), end: isoToClockInput(initial.event.current.windowEndAt) }
    }
    return defaultPlanWindow(day, initialStartMin, initialSession)
  })()

  const [targetSession, setTargetSession] = useState(initialSession)
  const [v, setV] = useState(() => {
    const init = initialValuesFrom(initial, symbols, defaultSymbol)
    if (init.symbol && !symbols.includes(init.symbol)) {
      return { ...init, symbol: OTHER }
    }
    return init
  })
  const [other, setOther] = useState(() => {
    const init = initialValuesFrom(initial, symbols, defaultSymbol)
    return init.symbol && !symbols.includes(init.symbol) ? init.symbol : ''
  })
  const [win, setWin] = useState(initialWindow)
  const [watchOnSchedule, setWatchOnSchedule] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const firstInputRef = useRef(null)
  const entryInputRef = useRef(null)

  useEffect(() => {
    if (initial?.focusLevels) entryInputRef.current?.focus?.()
    else firstInputRef.current?.focus?.()
  }, [initial?.focusLevels])

  const riskCents = initial?.kind === 'card' && initial.card?.practiceOnly
    ? Math.min(initial.card.riskCapCents ?? 2500, day?.risk?.riskPerTradeCents ?? 10_000)
    : (day?.risk?.riskPerTradeCents ?? 10_000)
  const entry = v.entryPrice === '' ? null : Number(v.entryPrice)
  const stop = v.stopPrice === '' ? null : Number(v.stopPrice)
  const goal = v.goalPrice === '' ? null : Number(v.goalPrice)

  const canPresetTarget = entry != null && stop != null && Number.isFinite(entry) && Number.isFinite(stop) && entry > stop
  const applyR = (mult) => {
    if (!canPresetTarget) return
    const nextGoal = entry + mult * (entry - stop)
    setV((prev) => ({ ...prev, goalPrice: nextGoal.toFixed(2) }))
  }

  const sizing = useMemo(
    () => (entry != null && stop != null ? sizeLong({ entry, stop, goal, riskCents }) : null),
    [entry, stop, goal, riskCents],
  )
  const rMultiple = sizing?.ok && sizing.riskCents > 0 && sizing.rewardCents != null
    ? (sizing.rewardCents / sizing.riskCents).toFixed(1)
    : null
  const warning = sizing?.ok && targetSession === day?.session ? placeWarning(day, sizing.riskCents) : null

  const canSchedule = Boolean(targetSession && targetSession >= todayStr && win.start && win.end && (!sizing || sizing.ok))
  const resolvedSymbol = v.symbol === OTHER ? other.trim().toUpperCase() : (v.symbol || symbols[0] || '')
  const alpacaConnected = Boolean(day?.broker?.alpaca?.connected ?? (day?.broker?.connected && day?.broker?.provider !== 'schwab'))
  const schwabConnected = Boolean(day?.broker?.schwab?.connected)
  const schwabConfigured = Boolean(day?.broker?.schwab?.configured)
  const modalTitle = isIdeaMode
    ? 'Add idea'
    : isSystemFork || isDraftEdit
      ? `${initial?.mode === 'idea' ? 'Edit idea' : 'Edit & schedule'} · ${resolvedSymbol || 'Trade'}`
      : isDuplicate
        ? `Duplicate to ${longDate(targetSession)} · ${resolvedSymbol || 'Trade'}`
        : `Your own trade${targetSession ? ` · ${longDate(targetSession)}` : ''}`
  const saveIdeaLabel = isSystemFork ? 'Save as my idea' : 'Save for later'

  async function submitSchedule(e) {
    e.preventDefault()
    if (!resolvedSymbol) { setError('Pick a ticker.'); return }
    if (sizing && !sizing.ok) { setError(sizing.sentence); return }
    const windowStartAt = sessionTimeToIso(targetSession, win.start, day)
    const windowEndAt = sessionTimeToIso(targetSession, win.end, day)
    if (!windowStartAt || !windowEndAt) { setError('Pick a start and end time.'); return }
    setBusy(true); setError(null)
    try {
      await onSchedule(blankToNull({
        ...v,
        symbol: resolvedSymbol,
        custom: true,
        state: 'planned',
        session: targetSession,
        windowStartAt,
        windowEndAt,
      }), { kind, initial, watchOnSchedule: targetSession === todayStr && watchOnSchedule })
      onClose()
    } catch (err) {
      setError(err?.message ?? 'Could not schedule this trade.')
    } finally {
      setBusy(false)
    }
  }

  async function submitDraft() {
    if (!resolvedSymbol) { setError('Pick a ticker.'); return }
    setBusy(true); setError(null)
    try {
      await onSaveDraft(blankToNull({
        ...v,
        symbol: resolvedSymbol,
        custom: true,
        state: 'unscheduled',
        session: targetSession || day?.session,
      }), { kind, initial })
      onClose()
    } catch (err) {
      setError(err?.message ?? 'Could not save this idea.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="plan-trade-title">
        <div className="modal-head">
          <h2 id="plan-trade-title">{modalTitle}</h2>
          <button type="button" className="btn ghost small" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <form className="plan-modal-form" onSubmit={isIdeaMode || initial?.mode === 'idea' ? (e) => { e.preventDefault(); submitDraft() } : submitSchedule}>
          <div className="tray-form-row plan-date-row">
            <div className="preset-row" role="group" aria-label="Quick date">
              {todayStr && (
                <button type="button" className={`preset-chip${targetSession === todayStr ? ' on' : ''}`} onClick={() => setTargetSession(todayStr)}>Today</button>
              )}
              {tomorrowStr && (
                <button type="button" className={`preset-chip${targetSession === tomorrowStr ? ' on' : ''}`} onClick={() => setTargetSession(tomorrowStr)}>Tomorrow</button>
              )}
            </div>
            <label>
              Session date
              <input type="date" aria-label="Session date" min={todayStr || undefined} value={targetSession} onChange={(e) => setTargetSession(e.target.value)} />
            </label>
          </div>

          <div className="tray-form-row">
            <label>
              Ticker
              <select ref={firstInputRef} disabled={isSystemFork || isDraftEdit} value={v.symbol} onChange={(e) => setV({ ...v, symbol: e.target.value })} aria-label="Ticker">
                {symbols.map((s) => <option key={s} value={s}>{s}</option>)}
                <option value={OTHER}>Other…</option>
              </select>
            </label>
            {v.symbol === OTHER && (
              <label>
                Symbol
                <input value={other} disabled={isSystemFork || isDraftEdit} maxLength={8} required placeholder="COIN" onChange={(e) => setOther(e.target.value.toUpperCase())} />
              </label>
            )}
            <label className="grow">
              Note <span className="muted">(optional)</span>
              <input maxLength={80} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Opening range breakout" />
            </label>
          </div>

          <div className="tray-form-row plan-levels-row">
            <label>
              Entry
              <input ref={entryInputRef} inputMode="decimal" aria-label="Entry" value={v.entryPrice} onChange={(e) => setV({ ...v, entryPrice: e.target.value })} placeholder="$" />
            </label>
            <label>
              Stop
              <input inputMode="decimal" aria-label="Stop" value={v.stopPrice} onChange={(e) => setV({ ...v, stopPrice: e.target.value })} placeholder="$" />
            </label>
            <label>
              Target
              <input inputMode="decimal" aria-label="Target" value={v.goalPrice} onChange={(e) => setV({ ...v, goalPrice: e.target.value })} placeholder="$" />
            </label>
          </div>

          {canPresetTarget && (
            <div className="preset-row" role="group" aria-label="Target R-multiple presets">
              <span className="muted tiny">Set target:</span>
              {[1.5, 2, 3].map((mult) => (
                <button key={mult} type="button" className="preset-chip" onClick={() => applyR(mult)}>{mult}R</button>
              ))}
            </div>
          )}

          {sizing && (
            <p className={`plan-sizing-preview${sizing.ok ? '' : ' error'}`} role="status">
              {sizing.ok
                ? `${sizing.qty} sh · Risk ${dollars(sizing.riskCents)}${sizing.rewardCents != null ? ` → +${dollars(sizing.rewardCents)}` : ''}${rMultiple ? ` (${rMultiple}R)` : ''}`
                : sizing.sentence}
            </p>
          )}
          {warning && <p className="budget-warn small" role="note">{warning}</p>}

          <div className="preset-row" role="group" aria-label="Window presets">
            <span className="muted tiny">Window:</span>
            <button type="button" className="preset-chip" onClick={() => setWin(windowPreset(targetSession, day, 515, 570))}>Open</button>
            <button type="button" className="preset-chip" onClick={() => setWin(windowPreset(targetSession, day, 540, 660))}>Morning</button>
            <button type="button" className="preset-chip" onClick={() => setWin(windowPreset(targetSession, day, 515, 895))}>Session</button>
          </div>

          <div className="tray-form-row plan-window-row">
            <label>
              From
              <input type="time" step={300} aria-label="From" value={win.start} onChange={(e) => setWin({ ...win, start: e.target.value })} />
            </label>
            <label>
              To
              <input type="time" step={300} aria-label="To" value={win.end} onChange={(e) => setWin({ ...win, end: e.target.value })} />
            </label>
            <span className="muted tiny plan-tz">{zoneLabel()} · {dollars(riskCents)}/trade</span>
          </div>

          <fieldset className="exec-options" aria-label="When triggered">
            <legend className="muted tiny">When triggered</legend>
            <label className="exec-option on">
              <input type="radio" name="exec-route" value="reminders" checked readOnly />
              <span>
                <strong>Reminders only</strong>
                <small className="muted">Desk, push &amp; webhook alerts + copyable order ticket</small>
              </span>
              <span className="badge pill-live">Active</span>
            </label>
            <div className="exec-option disabled" aria-disabled="true">
              <input type="radio" name="exec-route" value="alpaca" disabled aria-label="Route to Alpaca (disabled in beta)" />
              <span>
                <strong>Alpaca</strong>
                <small className="muted">
                  {alpacaConnected ? 'Fill sync connected · live order routing disabled in beta' : 'Live order routing disabled in beta'}
                  {' · '}
                  <Link to="/settings/connections" onClick={onClose}>{alpacaConnected ? 'Manage' : 'Connect paper sync'}</Link>
                </small>
              </span>
              <span className="badge pill-muted">Beta</span>
            </div>
            <div className="exec-option disabled" aria-disabled="true">
              <input type="radio" name="exec-route" value="schwab" disabled aria-label="Route to Schwab (disabled in beta)" />
              <span>
                <strong>Charles Schwab</strong>
                <small className="muted">
                  {schwabConnected
                    ? 'Fill sync connected · live order routing disabled in beta'
                    : schwabConfigured
                      ? 'Read-only fill sync ready · live order routing disabled in beta'
                      : 'Commercial OAuth pending · live order routing disabled in beta'}
                  {(schwabConnected || schwabConfigured) && (
                    <>
                      {' · '}
                      <Link to="/settings/connections" onClick={onClose}>{schwabConnected ? 'Manage' : 'Connect'}</Link>
                    </>
                  )}
                </small>
              </span>
              <span className="badge pill-muted">{schwabConnected || schwabConfigured ? 'Beta' : 'Soon'}</span>
            </div>
          </fieldset>

          {targetSession === todayStr && !isIdeaMode && initial?.mode !== 'idea' && (
            <label className="watch-toggle-row">
              <input type="checkbox" checked={watchOnSchedule} onChange={(e) => setWatchOnSchedule(e.target.checked)} />
              <span>Watch &amp; alert automatically during this window</span>
            </label>
          )}

          {sizing && (
            <div className={`plan-math-summary tabular-nums${sizing.ok ? '' : ' error'}`} role="region" aria-label="Sizing summary">
              {sizing.ok
                ? `${sizing.qty} shares · Risk ${dollars(sizing.riskCents)}${stop != null ? ` (Stop $${Number(stop).toFixed(2)})` : ''}${sizing.rewardCents != null ? ` · Target +${dollars(sizing.rewardCents)}` : ''}${rMultiple ? ` (${rMultiple}R)` : ''}`
                : sizing.sentence}
            </div>
          )}

          {error && <p className="form-error" role="alert">{error}</p>}

          <div className="plan-modal-actions">
            <button type="button" className="btn ghost small" onClick={onClose}>Cancel</button>
            {isIdeaMode || initial?.mode === 'idea' ? (
              <>
                <button type="button" className="btn outline small" disabled={busy || !canSchedule} onClick={submitSchedule}>Schedule</button>
                <button type="submit" className="btn primary small" disabled={busy}>{saveIdeaLabel}</button>
              </>
            ) : (
              <>
                <button type="button" className="btn outline small" disabled={busy} onClick={submitDraft}>{saveIdeaLabel}</button>
                <button type="submit" className="btn primary small" disabled={busy || !canSchedule}>Schedule</button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
