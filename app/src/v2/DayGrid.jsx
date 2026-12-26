import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { buildBlocks } from './blocks.js'
import { previewTarget } from './askAi.js'
import { DRAG_MIME, SNAP_MIN, clampDragWindow, clampResizeWindow, ctMinutesToSessionIso, formatDurationShort, yToCtMinutes } from './dragMath.js'
import { zoneLabel, ctMinutes, longDate, minutesLabel, shiftDay, GRID_START_MIN, GRID_END_MIN, SESSION_START_MIN } from './format.js'
import { noPlanText } from './phase.js'

const SPAN = GRID_END_MIN - GRID_START_MIN
const PPM = { hour: 1.8, min: 5 }
const CARD_PX = 50
const COMPACT_PX = 32

function useNow(ms = 15_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}

const m2 = (v) => (v == null ? '—' : `$${Number(v).toFixed(2)}`)

const ZOOMS = [['day', 'Day'], ['hour', 'Hour']]

export function DayGrid({
  session,
  day,
  loading,
  error,
  zoom,
  onZoom = null,
  symbol,
  symbols = [],
  onSymbol = null,
  selectedId,
  onSelect,
  onShift,
  onPickHour = null,
  preview = null,
  ghostBlock = null,
  pulseEventId = null,
  dragItem = null,
  onDragItem = null,
  onDropIdea = null,
  onRescheduleBlock = null,
  headAction = null,
  banner = null,
  leftAction = null,
  calendarPopover = null,
  suggestions = [],
}) {
  const scrollRef = useRef(null)
  const laneRef = useRef(null)
  const calWrapRef = useRef(null)
  const [fit, setFit] = useState(1)
  const [dropPreview, setDropPreview] = useState(null)
  const [resizeState, setResizeState] = useState(null)
  const resizeStateRef = useRef(null)
  const [calOpen, setCalOpen] = useState(false)
  const now = useNow()
  useEffect(() => {
    if (!calOpen) return undefined
    const onDown = (e) => { if (calWrapRef.current && !calWrapRef.current.contains(e.target)) setCalOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') setCalOpen(false) }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [calOpen])
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return undefined
    const measure = () => setFit(Math.max(0.5, (el.clientHeight - 16) / SPAN))
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const ppm = zoom === 'day' ? fit : PPM[zoom]
  const y = (min) => (min - GRID_START_MIN) * ppm

  const compact = zoom === 'day'
  const cardPx = () => (compact ? COMPACT_PX : CARD_PX)
  const { blocks, sellBy } = buildBlocks(day, { symbol, suggestions, visualMinutes: Math.ceil(((compact ? COMPACT_PX : CARD_PX) + 4) / ppm) })
  const isToday = day && day.session === day.today
  const nowMin = isToday ? ctMinutes(now) : null
  const showNow = nowMin != null && nowMin >= GRID_START_MIN && nowMin <= GRID_END_MIN
  const sessionEnd = day?.calendar ? ctMinutes(day.calendar.closeAt) : null
  const sessionStart = day?.calendar ? ctMinutes(day.calendar.openAt) : SESSION_START_MIN
  const closeOutMin = sessionEnd != null ? sessionEnd - (day?.risk?.closeOutMinutesBeforeClose ?? 5) : 895
  const canDrop = Boolean(day?.calendar && day.session >= day.today && dragItem)

  const resolveDropWindow = (ev, fallbackStartMin = null) => {
    const rect = laneRef.current?.getBoundingClientRect?.()
    const rawMin = rect && rect.height > 0 && ev.clientY > 0
      ? yToCtMinutes({ clientY: ev.clientY, containerTop: rect.top, ppm, gridStartMin: GRID_START_MIN })
      : (fallbackStartMin != null ? fallbackStartMin : sessionStart)
    const minEndMin = isToday && nowMin != null ? nowMin + 5 : null
    return clampDragWindow({
      startMin: rawMin,
      durationMin: dragItem?.durationMin ?? 60,
      sessionStartMin: sessionStart,
      closeOutMin,
      minEndMin,
    })
  }

  const commitResize = (st) => {
    if (!st || (st.start === st.origStart && st.end === st.origEnd) || !day?.session) return
    const windowStartAt = ctMinutesToSessionIso(day.session, st.start, day)
    const windowEndAt = ctMinutesToSessionIso(day.session, st.end, day)
    if (!windowStartAt || !windowEndAt) return
    onRescheduleBlock?.(st.event, { startMin: st.start, endMin: st.end, windowStartAt, windowEndAt, action: 'resize' })
  }

  const nudgeResize = (b, edge, deltaMin) => {
    if (!day?.session) return
    const minEndMin = isToday && nowMin != null ? nowMin + 5 : null
    const targetMin = (edge === 'start' ? b.windowStart : b.windowEnd) + deltaMin
    const next = clampResizeWindow({
      edge,
      targetMin,
      origStart: b.windowStart,
      origEnd: b.windowEnd,
      sessionStartMin: sessionStart,
      closeOutMin,
      minEndMin,
    })
    commitResize({ event: b.event, start: next.start, end: next.end, origStart: b.windowStart, origEnd: b.windowEnd })
  }

  useEffect(() => {
    if (!resizeState) return undefined
    resizeStateRef.current = resizeState
    const onMove = (ev) => {
      const current = resizeStateRef.current
      const rect = laneRef.current?.getBoundingClientRect?.()
      if (!current || !rect || rect.height <= 0) return
      const rawMin = yToCtMinutes({ clientY: ev.clientY, containerTop: rect.top, ppm, gridStartMin: GRID_START_MIN })
      const minEndMin = isToday && nowMin != null ? nowMin + 5 : null
      const nextWin = clampResizeWindow({
        edge: current.edge,
        targetMin: rawMin,
        origStart: current.origStart,
        origEnd: current.origEnd,
        sessionStartMin: sessionStart,
        closeOutMin,
        minEndMin,
      })
      if (nextWin.start === current.start && nextWin.end === current.end) return
      const updated = { ...current, ...nextWin }
      resizeStateRef.current = updated
      setResizeState(updated)
    }
    const onUp = () => {
      const finalState = resizeStateRef.current
      resizeStateRef.current = null
      setResizeState(null)
      commitResize(finalState)
    }
    const onCancel = () => {
      resizeStateRef.current = null
      setResizeState(null)
    }
    const onKey = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        onCancel()
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(resizeState), ppm, sessionStart, closeOutMin, isToday, nowMin, day?.session])

  useEffect(() => {
    if (zoom === 'day' || !scrollRef.current) return
    const target = showNow ? y(nowMin) - 120 : y(SESSION_START_MIN) - 40
    scrollRef.current.scrollTop = Math.max(0, target)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, session])

  const hours = []
  for (let m = GRID_START_MIN; m <= GRID_END_MIN; m += 60) hours.push(m)
  const ticks = []
  if (zoom === 'min') for (let m = GRID_START_MIN; m < GRID_END_MIN; m += 15) if (m % 60) ticks.push(m)

  let notice = null
  if (error && !day) notice = 'Couldn’t load this day. Retrying…'
  else if (loading) notice = 'Loading…'
  else if (day && !day.calendar) notice = `The market is closed on ${longDate(day.session)}.`
  else if (day && blocks.length === 0) {
    notice = day.session < day.today
      ? null // a past day with nothing on it: the rail says so once
      : `${day.plan?.published ? 'No open suggestions left today.' : noPlanText(day)} Click any hour to add your own trade.`
  }

  return (
    <section className="panel day" aria-label="Trading day">
      <div className="panel-head day-toolbar">
        <div className="day-date-nav">
          {leftAction}
          <button type="button" className="nav-arrow" aria-label="Previous day" disabled={!session} onClick={() => onShift(shiftDay(session, -1))}>←</button>
          <div className="day-date-popover-wrap" ref={calWrapRef}>
            {calendarPopover ? (
              <button
                type="button"
                className="day-date-trigger"
                aria-expanded={calOpen}
                aria-label="Open month calendar"
                onClick={() => setCalOpen((o) => !o)}
              >
                <span>{session ? longDate(session) : '—'}</span>
                <span className="muted small" aria-hidden="true">▾</span>
              </button>
            ) : (
              <h2>{session ? longDate(session) : '—'}</h2>
            )}
            {day?.calendar?.earlyClose && <span className="chip">Half day</span>}
            {(day?.macro?.items ?? []).filter((m) => m.allDay).map((m) => <span key={m.id} className="chip chip-macro" title={`Source: ${m.source}`}>{m.label}</span>)}
            {calendarPopover && calOpen && (
              <div className="calendar-popover" role="dialog" aria-label="Month calendar" onClick={(e) => { if (e.target.closest?.('.month-grid .day')) setCalOpen(false) }}>
                {calendarPopover}
              </div>
            )}
          </div>
          <button type="button" className="nav-arrow" aria-label="Next day" disabled={!session} onClick={() => onShift(shiftDay(session, 1))}>→</button>
        </div>
        <div className="day-controls">
          {onSymbol && (
            <label className="select">
              <span className="sr-only">Stock</span>
              <select value={symbol ?? 'ALL'} onChange={(e) => onSymbol(e.target.value)} aria-label="Stock">
                <option value="ALL">All Stocks</option>
                {symbols.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          )}
          {onZoom && (
            <div className="segmented toolbar-zoom" role="group" aria-label="Zoom">
              {ZOOMS.map(([k, label]) => (
                <button key={k} type="button" className={zoom === k ? 'on' : ''} aria-pressed={zoom === k} onClick={() => onZoom(k)}>{label}</button>
              ))}
            </div>
          )}
          {headAction}
        </div>
      </div>
      {banner}
      {notice && <div className="notice" role="status">{notice}</div>}
      <div className="grid-scroll" ref={scrollRef}>
        <div className="grid" style={{ height: SPAN * ppm }}>
          <div className="gutter-head">TIME {zoneLabel()}</div>
          {day?.calendar && (
            <>
              <div className="outside-tint" style={{ top: 0, height: y(sessionStart) }} aria-hidden />
              <div className="outside-tint" style={{ top: y(sessionEnd), height: y(GRID_END_MIN) - y(sessionEnd) }} aria-hidden />
            </>
          )}
          {(day?.macro?.items ?? []).filter((m) => m.at).map((m) => {
            const from = ctMinutes(m.at)
            if (from < GRID_START_MIN || from > GRID_END_MIN) return null
            return (
              <div key={m.id} className="macro-band" role="note" aria-label={`Sit out · ${m.label} · ${minutesLabel(from)} ${zoneLabel()}`}
                title={`${m.label} at ${minutesLabel(from)} ${zoneLabel()} (source: ${m.source}).${m.note ? ` ${m.note}.` : ''} Shaded for ${m.sitOutMin} minutes.`}
                style={{ top: y(from), height: Math.max(14, m.sitOutMin * ppm) }}>
                <span>Sit out · {m.label} · {minutesLabel(from)}</span>
              </div>
            )
          })}
          {hours.map((m) => (
            <div key={m} className="hour" style={{ top: y(m) }}><span>{minutesLabel(m)}</span></div>
          ))}
          {ticks.map((m) => (
            <div key={m} className="tick" style={{ top: y(m) }}><span>{minutesLabel(m)}</span></div>
          ))}
          <div
            ref={laneRef}
            className={`lane-area${canDrop ? ' is-drop-active' : ''}`}
            onDragOver={canDrop ? (ev) => {
              ev.preventDefault()
              if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move'
              const slotMin = ev.target?.closest?.('[data-hour-min]')?.dataset.hourMin
              const w = resolveDropWindow(ev, slotMin != null ? Number(slotMin) : null)
              setDropPreview({ ...w, symbol: dragItem.symbol || 'Sit out', kind: dragItem.kind })
            } : undefined}
            onDragLeave={canDrop ? (ev) => {
              if (!ev.currentTarget.contains(ev.relatedTarget)) setDropPreview(null)
            } : undefined}
            onDrop={canDrop ? (ev) => {
              ev.preventDefault()
              const slotMin = ev.target?.closest?.('[data-hour-min]')?.dataset.hourMin
              const w = resolveDropWindow(ev, slotMin != null ? Number(slotMin) : null)
              const windowStartAt = ctMinutesToSessionIso(day.session, w.start, day)
              const windowEndAt = ctMinutesToSessionIso(day.session, w.end, day)
              const currentDrag = dragItem
              setDropPreview(null)
              onDragItem?.(null)
              if (!windowStartAt || !windowEndAt) return
              if (currentDrag.kind === 'reschedule_event') {
                if (w.start !== currentDrag.origStart || w.end !== currentDrag.origEnd) {
                  onRescheduleBlock?.(currentDrag.event, { startMin: w.start, endMin: w.end, windowStartAt, windowEndAt })
                }
              } else {
                onDropIdea?.(currentDrag, { startMin: w.start, endMin: w.end, windowStartAt, windowEndAt })
              }
            } : undefined}
          >
            {onPickHour && day?.calendar && day.session >= day.today && hours.filter((m) => m >= sessionStart && m < sessionEnd).map((m) => (
              <button
                key={`slot-${m}`}
                type="button"
                data-hour-min={m}
                className="hour-slot"
                style={{ top: y(m), height: Math.max(24, Math.min(60, sessionEnd - m) * ppm) }}
                aria-label={`Add your own trade at ${minutesLabel(m)}`}
                onClick={() => onPickHour(m)}
              >
                <span className="hour-slot-hint">+ Your own trade at {minutesLabel(m)}</span>
              </button>
            ))}
            {(() => {
              const activePreview = resizeState
                ? { ...resizeState, mode: 'resize' }
                : (dropPreview ? { ...dropPreview, mode: 'drop' } : null)
              if (activePreview) {
                const laneStyle = activePreview.lanes > 1
                  ? { left: `calc(${(activePreview.lane / activePreview.lanes) * 100}% + 2px)`, width: `calc(${100 / activePreview.lanes}% - 4px)` }
                  : undefined
                return (
                  <div
                    className="block-drop-preview"
                    role="status"
                    aria-live="polite"
                    style={{
                      top: y(Math.max(GRID_START_MIN, Math.min(GRID_END_MIN - 20, activePreview.start))),
                      height: Math.max(cardPx(), Math.max(15, activePreview.end - activePreview.start) * ppm),
                      ...laneStyle,
                    }}
                  >
                    <strong>{activePreview.mode === 'resize' ? 'Resize' : 'Drop'} · {activePreview.symbol}</strong>
                    <span>{minutesLabel(activePreview.start)} – {minutesLabel(activePreview.end)} · {formatDurationShort(activePreview.end - activePreview.start)}</span>
                  </div>
                )
              }
              if (ghostBlock) {
                return (
                  <div
                    className="block-ghost"
                    aria-hidden="true"
                    style={{
                      top: y(Math.max(GRID_START_MIN, Math.min(GRID_END_MIN - 20, ghostBlock.start))),
                      height: Math.max(cardPx(), Math.max(15, ghostBlock.end - ghostBlock.start) * ppm),
                    }}
                  >
                    <strong>Preview · {ghostBlock.symbol || 'Sit out'}</strong>
                    {ghostBlock.label && <span>{ghostBlock.label}</span>}
                  </div>
                )
              }
              return null
            })()}
            {blocks.map((b) => {
              if (!(b.windowEnd > b.windowStart)) return null
              const isResizable = Boolean(onRescheduleBlock && day?.calendar && day.session >= day.today && b.event && b.event.kind === 'trade' && b.event.state === 'planned')
              const isResizing = resizeState?.id === b.id
              const startHandleKey = (ev) => {
                if (ev.key === 'ArrowUp') { ev.preventDefault(); nudgeResize(b, 'start', -SNAP_MIN) }
                else if (ev.key === 'ArrowDown') { ev.preventDefault(); nudgeResize(b, 'start', SNAP_MIN) }
              }
              const endHandleKey = (ev) => {
                if (ev.key === 'ArrowUp') { ev.preventDefault(); nudgeResize(b, 'end', -SNAP_MIN) }
                else if (ev.key === 'ArrowDown') { ev.preventDefault(); nudgeResize(b, 'end', SNAP_MIN) }
              }
              const startResize = (edge) => (ev) => {
                ev.preventDefault()
                ev.stopPropagation()
                const init = {
                  id: b.id,
                  event: b.event,
                  symbol: b.symbol,
                  edge,
                  start: b.windowStart,
                  end: b.windowEnd,
                  origStart: b.windowStart,
                  origEnd: b.windowEnd,
                  lane: b.lane,
                  lanes: b.lanes,
                }
                resizeStateRef.current = init
                setResizeState(init)
              }
              return (
                <div
                  key={`track-${b.id}`}
                  className={`block-track block-track-${b.kind}${isResizable ? ' is-resizable' : ''}${isResizing ? ' is-resizing' : ''}`}
                  aria-hidden={isResizable ? undefined : 'true'}
                  style={{
                    top: y(b.windowStart),
                    height: Math.max(cardPx(b), (b.windowEnd - b.windowStart) * ppm),
                    left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`,
                    width: `calc(${100 / b.lanes}% - 4px)`,
                  }}
                >
                  {isResizable && (
                    <>
                      <button
                        type="button"
                        className="resize-handle resize-handle-start"
                        aria-label={`Resize start time for ${b.symbol}`}
                        title="Drag or press ↑/↓ to adjust start time"
                        onPointerDown={startResize('start')}
                        onKeyDown={startHandleKey}
                      />
                      <button
                        type="button"
                        className="resize-handle resize-handle-end"
                        aria-label={`Resize end time for ${b.symbol}`}
                        title="Drag or press ↑/↓ to adjust end time"
                        onPointerDown={startResize('end')}
                        onKeyDown={endHandleKey}
                      />
                    </>
                  )}
                </div>
              )
            })}
            {blocks.map((b) => {
              const isDraggable = Boolean(onRescheduleBlock && day?.calendar && day.session >= day.today && b.event && b.event.kind === 'trade' && b.event.state === 'planned')
              const isWatching = Boolean(b.event?.kind === 'trade' && b.event?.state === 'watching')
              return (
                <button
                  key={b.id}
                  type="button"
                  draggable={isDraggable}
                  title={isDraggable ? 'Click to open · Drag to move · Drag edges to resize' : (isWatching ? 'Watching' : undefined)}
                  aria-label={[b.practice ? 'Simulated' : null, b.title, b.sync?.text, ...(b.parts ?? []).map((p) => p.text), b.stamp?.text ?? b.badge].filter(Boolean).join(' · ')}
                  className={`block block-${b.kind}${b.practice ? ' block-practice' : ''}${compact ? ' compact' : ''}${selectedId === b.id ? ' selected' : ''}${pulseEventId && b.id === `event:${pulseEventId}` ? ' block-pulse' : ''}${dragItem?.id === b.id ? ' is-dragging' : ''}`}
                  style={{ top: y(b.start), height: cardPx(b),
                    left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`, width: `calc(${100 / b.lanes}% - 4px)` }}
                  onDragStart={isDraggable ? (ev) => {
                    const durationMin = Math.max(15, b.windowEnd - b.windowStart)
                    const payload = { id: b.id, kind: 'reschedule_event', event: b.event, symbol: b.symbol, durationMin, origStart: b.windowStart, origEnd: b.windowEnd }
                    try {
                      ev.dataTransfer?.setData(DRAG_MIME, JSON.stringify({ id: b.id, kind: payload.kind, symbol: b.symbol, durationMin }))
                      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move'
                    } catch { /* ignore */ }
                    onDragItem?.(payload)
                  } : undefined}
                  onDragEnd={isDraggable ? () => { setDropPreview(null); onDragItem?.(null) } : undefined}
                  onClick={(ev) => onSelect(b, ev.target.closest?.('[data-focus]')?.dataset.focus ?? null)}
                >
                  <span className={`bdot ${b.kind === 'watching' || b.kind === 'in_trade' ? 'filled' : ''}`} />
                  <span className="btext">
                    {/* "NVDA · Above $143.58": the stock on the first line, the condition under it, so narrow lanes stay readable. */}
                    {(() => {
                      const cut = String(b.title ?? '').indexOf(' · ')
                      const head = cut > 0 ? b.title.slice(0, cut) : b.title
                      const rest = cut > 0 ? b.title.slice(cut + 3) : null
                      return (
                        <>
                          <span className="bhead">
                            <strong data-focus="why" title={b.title}>{head}</strong>
                            {!b.stamp && b.badge && <span className={`bstatus tone-${b.tone ?? 'plain'}`}>{b.badge}</span>}
                          </span>
                          {b.sync && <span className={`sync-badge sync-${b.sync.key}`} data-focus="trade">{b.sync.text}</span>}
                          {(rest || b.parts?.length > 0) && (
                            <small>
                              {rest && <span className="part">{rest}</span>}
                              {(b.parts ?? []).map((p, i) => (
                                <span key={p.key}>{(i > 0 || rest) && ' · '}<span data-focus={p.key} className={`part${p.tone ? ` tone-${p.tone}` : ''}`}>{p.text}</span></span>
                              ))}
                            </small>
                          )}
                        </>
                      )
                    })()}
                  </span>
                  {b.stamp && <span className={`stamp stamp-${b.stamp.tone}${b.stamp.needsCheckIn ? ' needs' : ''}`} data-focus="review">{b.stamp.text}</span>}
                </button>
              )
            })}
            {(() => {
              const b = previewTarget(blocks, preview)
              if (!b) return null
              const changed = [['Entry', 'entry'], ['Stop', 'stop'], ['Target', 'goal']].filter(([, k]) => preview.before[k] !== preview.after[k])
              return (
                <div className="ai-preview" role="note" aria-label="Proposed change preview"
                  style={{ top: y(b.start) + cardPx(b) + 4, left: `calc(${(b.lane / b.lanes) * 100}% + 2px)`, width: `calc(${100 / b.lanes}% - 4px)` }}>
                  <span className="btext">
                    <strong>Preview · {preview.symbol} · AI-proposed</strong>
                    <small>{changed.map(([l, k]) => `${l} ${m2(preview.before[k])} → ${m2(preview.after[k])}`).join(' · ')}
                      {preview.after.window_end_ct ? `${changed.length ? ' · ' : ''}Window ends ${preview.after.window_end_ct}` : ''}
                      {` · ${preview.shares} shares · risk $${Number(preview.risk_dollars).toFixed(2)}`}</small>
                  </span>
                  <span className="badge pill-idea">Not applied</span>
                </div>
              )
            })()}
          </div>
          {sellBy && sellBy.min > GRID_START_MIN && sellBy.min < GRID_END_MIN && (
            <div className="sell-by-line" style={{ top: y(sellBy.min) }} role="note"><span>{sellBy.label}</span></div>
          )}
          {showNow && (
            <div className="now-line" style={{ top: y(nowMin) }}><span>NOW · {minutesLabel(nowMin)}</span></div>
          )}
        </div>
      </div>
    </section>
  )
}
