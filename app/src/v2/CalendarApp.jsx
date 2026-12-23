import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { usePolling, postV2, delV2 } from './api.js'
import { PlanTradeModal } from './PlanTradeModal.jsx'
import { ctTime, nextTradingDay } from './format.js'
import { setDisplayZone } from '../../../server/src/v2/displayTime.js'
import { useAlerts, askNotificationPermission } from './alerts.jsx'
import { TopBar } from './TopBar.jsx'
import { DeskToastStack } from './components/DeskToastStack.jsx'
import { LiveActivityPill } from './components/LiveActivityPill.jsx'
import { initDeskAudioUnlock } from './utils/deskAudio.js'
import {
  adaptWorkerAlert,
  brokerLabelForDay,
  buildFillSyncedToastsBySymbol,
  deriveDeskConditions,
  extractNewBrokerFills,
  useDeskToasts,
} from './utils/deskNotifications.js'
import { MonthCalendar } from './MonthCalendar.jsx'
import { AskAiPanel } from './AskAiPanel.jsx'
import { DayGrid } from './DayGrid.jsx'
import { DetailsPanel } from './DetailsPanel.jsx'
import { LiveView } from './LiveView.jsx'
import { NewsView } from './NewsView.jsx'
import { useUrlState } from './urlState.js'
import { activeTradeSymbols, focusBlockFor, symbolOf } from './live.js'
import { BudgetBar, MorningCheckIn, CloseOutRitual } from './Rituals.jsx'

/** Keyboard shortcuts never fire while the user is typing in a field. */
const isTyping = (el) => Boolean(el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable))

const FEED_POLL_MS = 5_000
const DAY_POLL_MS = 30_000

// The desk shell: Schedule · Live · News share one day, one selection, one active ticker (all in the URL) and one
// Ask AI panel that stays docked — and mounted — whichever view is showing.
export function CalendarApp() {
  const navigate = useNavigate()
  const [url, setUrl] = useUrlState()
  const view = url.view
  const today = usePolling('/v2/day', {}, FEED_POLL_MS)
  const settings = usePolling('/v2/settings', {}, 0)
  const prefs = settings.data?.preferences
  // Display only: every clock label reads the zone at render time; session math never does.
  setDisplayZone(prefs?.displayTimezone ?? 'America/Chicago')
  const todaySession = today.data?.today ?? null
  const picked = url.day && url.day !== todaySession ? url.day : null
  const session = picked ?? todaySession
  const viewingToday = session != null && session === todaySession
  const day = usePolling(session && !viewingToday ? '/v2/day' : null, { session }, DAY_POLL_MS)
  const dayData = viewingToday ? today.data : (session ? day.data : null)
  const [month, setMonth] = useState(null)
  const shownMonth = month ?? session?.slice(0, 7) ?? null
  const monthState = usePolling(shownMonth ? '/v2/month' : null, { month: shownMonth }, 60_000)
  const [zoom, setZoom] = useState('hour')
  // Schedule's grid filter ("All Stocks" or one) is separate from the active ticker, so clicking a card never hides
  // the rest of the day; picking one stock in the filter does make it the active ticker.
  const [filter, setFilter] = useState(() => url.ticker ?? 'ALL')
  const [selected, setSelectedRaw] = useState(null)
  const lastSelectedTriggerRef = useRef(null)
  // Ask AI: collapsed to a quiet bottom-left bar by default on Schedule so the timeline leads.
  const [aiExpanded, setAiExpanded] = useState(false)
  const [aiCollapsed, setAiCollapsed] = useState(true)
  const [preview, setPreview] = useState(null)
  // A message another view hands to Ask AI (News "Triage in Ask AI"). The panel sends it; it never expands.
  const [aiRequest, setAiRequest] = useState(null)
  const [composer, setComposer] = useState(null) // null | { mode?, startMin?, kind?, prediction?, card?, event?, targetSession?, focusLevels? }
  const composing = composer != null
  const [railTab, setRailTab] = useState('schedule') // 'schedule' | 'ideas'
  const [hoveredIdea, setHoveredIdea] = useState(null)
  const [dragItem, setDragItem] = useState(null)
  const [pulseEventId, setPulseEventId] = useState(null)
  const pulseTimerRef = useRef(null)
  const [ritual, setRitual] = useState(null) // L9: 'morning' | 'evening' panel above the grid
  const [loopDismissed, setLoopDismissed] = useState(() => {
    try { return window.localStorage?.getItem('cd_core_loop_dismissed') === '1' } catch { return false }
  })
  const triggerPulse = useCallback((eventId) => {
    if (!eventId) return
    if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current)
    setPulseEventId(eventId)
    pulseTimerRef.current = setTimeout(() => setPulseEventId(null), 1600)
  }, [])
  useEffect(() => () => { if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current) }, [])
  const openComposer = useCallback((opts = null) => {
    if (typeof opts === 'number') setComposer({ mode: 'schedule', startMin: opts })
    else if (opts && typeof opts === 'object') setComposer(opts)
    else setComposer({ mode: 'schedule', startMin: null })
  }, [])
  const closeComposer = useCallback(() => {
    setComposer(null)
  }, [])
  const dismissLoop = useCallback(() => {
    setLoopDismissed(true)
    try { window.localStorage?.setItem('cd_core_loop_dismissed', '1') } catch { /* ignore */ }
  }, [])
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'A' || e.key === 'a')) { e.preventDefault(); setAiCollapsed(false); setAiExpanded((x) => !x) }
      else if (e.key === 'Escape') {
        if (e.defaultPrevented) return
        if (ritual) { e.preventDefault(); setRitual(null) }
        else if (composing) { e.preventDefault(); closeComposer() }
        else if (aiExpanded) { e.preventDefault(); setAiExpanded(false) }
      }
      // L9: Alt+P opens the Pre-Market Check-In on Schedule; never while typing.
      else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'p' || e.key === 'P') && !isTyping(e.target) && view === 'schedule') {
        e.preventDefault(); setRitual('morning')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view, ritual, composing, aiExpanded])

  // Idea Lab cards for the shown day (L6): refreshed every minute while the day is today or ahead.
  const ideas = usePolling(session && session >= (todaySession ?? '') ? '/v2/ideas/tray' : null, { session }, 60_000)
  const reloadAll = () => Promise.all([today.reload(), day.reload(), monthState.reload(), ideas.reload()])
  const soundEnabled = prefs?.soundEnabled ?? true
  const { toasts, dismiss, alertsError, history: alertHistory, unread: unreadAlerts, clearUnread } = useAlerts({ onAlert: () => { today.reload() }, sound: soundEnabled, notifications: prefs?.browserNotifications ?? true })
  const { toasts: deskToasts, pushToast, reconcileConditions, dismissToast } = useDeskToasts({ soundEnabled })
  const seenFillIdsRef = useRef(null)
  const seenUnprotectedAtRef = useRef(new Map())

  useEffect(() => initDeskAudioUnlock(), [])

  const { conditionToasts, liveActivities } = useMemo(
    () => deriveDeskConditions(today.data, { seenUnprotectedAt: seenUnprotectedAtRef.current }),
    [today.data],
  )

  useEffect(() => {
    if (!today.data) return
    reconcileConditions(conditionToasts)
  }, [today.data, conditionToasts, reconcileConditions])

  useEffect(() => {
    if (!today.data) return
    const freshFills = extractNewBrokerFills(today.data, seenFillIdsRef)
    if (freshFills.length === 0) return
    const fillToasts = buildFillSyncedToastsBySymbol(freshFills, { brokerLabel: brokerLabelForDay(today.data) })
    fillToasts.forEach((t) => pushToast(t))
  }, [today.data, pushToast])

  const combinedToasts = useMemo(() => {
    const workerAdapted = toasts.map((a) => adaptWorkerAlert(a, dayData)).filter(Boolean)
    return [...deskToasts, ...workerAdapted]
  }, [deskToasts, toasts, dayData])

  const dismissAnyToast = useCallback((id) => {
    dismissToast(id)
    dismiss(id)
  }, [dismissToast, dismiss])
  const actions = {
    async plan(predictionId) {
      const r = await postV2('/v2/events', { predictionId })
      await reloadAll(); setSelected({ id: `event:${r.event.id}`, kind: 'planned' })
    },
    async skipIdea(predictionId, skip) {
      await postV2('/v2/events', { predictionId, skip })
      await reloadAll(); setSelected(null)
    },
    async edit(eventId, changes) {
      await postV2(`/v2/events/${eventId}/versions`, changes)
      await reloadAll()
    },
    async setState(eventId, state, reason) {
      if (state === 'watching' && prefs?.browserNotifications !== false) askNotificationPermission()
      await postV2(`/v2/events/${eventId}/state`, { state, reason })
      await reloadAll()
      if (state === 'skipped') setSelected(null)
    },
    async fill(eventId, body) {
      await postV2(`/v2/events/${eventId}/fills`, body)
      await reloadAll()
    },
    async undoFill(eventId) {
      await postV2(`/v2/events/${eventId}/fills/undo`, {})
      await reloadAll()
    },
    async moveStop(eventId, body) {
      await postV2(`/v2/events/${eventId}/stop`, body)
      await reloadAll()
    },
    // Slice 1 read-only broker sync.
    async brokerRefresh() {
      await postV2('/v2/broker/refresh', {})
      await reloadAll()
    },
    async reassignFill(fillId, eventId) {
      await postV2(`/v2/broker/fills/${encodeURIComponent(fillId)}/reassign`, { eventId })
      await reloadAll()
    },
    async mentalStop(positionId) {
      await postV2(`/v2/broker/positions/${encodeURIComponent(positionId)}/mental-stop`, {})
      await reloadAll()
    },
    // L4: the user's own blocks and the Unscheduled tray.
    async createIdea(body) {
      await postV2('/v2/events', body)
      await reloadAll()
    },
    async schedule(eventId, body) {
      const r = await postV2(`/v2/events/${eventId}/schedule`, body)
      await reloadAll()
      return r
    },
    async toTray(eventId) {
      await postV2(`/v2/events/${eventId}/state`, { state: 'unscheduled' })
      await reloadAll(); setSelected(null)
    },
    async promote(cardId, body) {
      const r = await postV2(`/v2/ideas/tray/${encodeURIComponent(cardId)}/promote`, body)
      await reloadAll()
      return r
    },
    async restore(eventId) {
      await postV2(`/v2/events/${eventId}/restore`, {})
      await reloadAll()
    },
    async cancel(eventId) {
      await delV2(`/v2/events/${eventId}`)
      await reloadAll()
    },
    async checkIn(eventId, answer, note = null) {
      await postV2(`/v2/events/${eventId}/check-in`, { answer, note })
      await reloadAll()
    },
  }

  const symbols = useMemo(() => today.data?.feed.symbols.map((s) => s.symbol) ?? [], [today.data])
  const defaultActiveTicker = activeTradeSymbols(dayData)[0]?.symbol ?? symbols[0] ?? null
  const ticker = url.ticker ?? symbolOf(selected, dayData) ?? defaultActiveTicker

  // Selecting a card about one stock makes that stock the active ticker everywhere.
  function setSelected(next) {
    if (next && typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
      lastSelectedTriggerRef.current = document.activeElement
    }
    setSelectedRaw(next)
    const sym = typeof next === 'function' ? null : symbolOf(next, dayData)
    if (sym) setUrl({ ticker: sym })
  }
  function closeDetails() {
    setSelectedRaw(null)
    requestAnimationFrame(() => {
      const target = lastSelectedTriggerRef.current
      if (target?.isConnected && typeof target.focus === 'function') {
        target.focus()
      } else {
        document.getElementById('main-content')?.focus()
      }
      lastSelectedTriggerRef.current = null
    })
  }
  function setView(v) {
    setUrl({ view: v }, { push: true })
  }
  function openAlert(a) {
    const ev = dayData?.events?.find((e) => e.id === a?.eventId)
    const sym = a?.symbol ?? ev?.symbol ?? ticker
    if (sym) openLive(sym)
    if (ev) setSelectedRaw({ id: `event:${ev.id}`, kind: ev.state, at: Date.now() })
  }
  function setTicker(sym) {
    setUrl({ ticker: sym })
    if (symbolOf(selected, dayData) !== sym) setSelectedRaw(view === 'schedule' ? null : focusBlockFor(dayData, sym))
  }
  function openLive(sym) {
    const s = sym ?? ticker
    setUrl({ view: 'live', ticker: s }, { push: true })
    if (symbolOf(selected, dayData) !== s) setSelectedRaw(focusBlockFor(dayData, s))
  }
  function onFilter(v) { setFilter(v); if (v !== 'ALL') setTicker(v) }
  // Arriving in Live with nothing about the ticker selected: follow its open trade / watching / planned block.
  useEffect(() => {
    if (view !== 'live' || !dayData || !ticker) return
    if (symbolOf(selected, dayData) !== ticker) setSelectedRaw(focusBlockFor(dayData, ticker))
  }, [view, ticker, dayData?.session]) // eslint-disable-line react-hooks/exhaustive-deps
  // Previewing an AI proposal draws on the Schedule grid, so show it.
  function onPreview(p) { setPreview(p); if (p && view !== 'schedule') setView('schedule') }

  const closeRitual = useCallback(() => setRitual(null), [])

  function pickDay(date) {
    setUrl({ day: date === todaySession ? null : date })
    setSelectedRaw(null)
    setMonth(date.slice(0, 7))
  }

  function handleToastAction(action) {
    if (!action) return
    if (action.kind === 'undo_schedule' && action.eventId) {
      actions.toTray(action.eventId).then(() => {
        dismissAnyToast(`scheduled:${action.eventId}`)
        setRailTab('ideas')
      }).catch(() => {})
    } else if (action.kind === 'undo_reschedule' && action.eventId && action.prevStart && action.prevEnd) {
      actions.edit(action.eventId, { windowStartAt: action.prevStart, windowEndAt: action.prevEnd }).then(() => {
        dismissAnyToast(`rescheduled:${action.eventId}`)
        triggerPulse(action.eventId)
      }).catch(() => {})
    } else if (action.kind === 'open_symbol') {
      if (action.symbol) openLive(action.symbol)
      const ev = action.eventId ? dayData?.events?.find((e) => e.id === action.eventId) : null
      if (ev) setSelectedRaw({ id: `event:${ev.id}`, kind: ev.state, at: Date.now() })
    } else if (action.kind === 'mental_stop' && action.positionId) {
      actions.mentalStop(action.positionId).catch(() => {})
    } else if (action.kind === 'review_day') {
      setView('schedule')
      setRitual('evening')
    } else if (action.kind === 'sync_health') {
      navigate('/settings/connections')
    }
  }

  function handleLiveActivitySelect(item) {
    if (!item) return
    if (item.eventType === 'loss_lock_trip') {
      setView('schedule')
      setRitual('evening')
    } else if (item.eventType === 'feed_degraded') {
      navigate('/settings/connections')
    } else if (item.symbol) {
      openLive(item.symbol)
      const ev = item.eventId ? dayData?.events?.find((e) => e.id === item.eventId) : null
      if (ev) setSelectedRaw({ id: `event:${ev.id}`, kind: ev.state, at: Date.now() })
    }
  }

  function notifyScheduled(event, current, fallbackSymbol = null) {
    if (!event?.id) return
    const sym = event.symbol ?? fallbackSymbol ?? 'TRADE'
    const winStart = current?.windowStartAt ?? null
    const winEnd = current?.windowEndAt ?? null
    const winText = winStart ? `${ctTime(winStart)}${winEnd ? `–${ctTime(winEnd)}` : ''}` : 'Scheduled'
    triggerPulse(event.id)
    pushToast({
      id: `scheduled:${event.id}`,
      eventType: 'trade_scheduled',
      severity: 'info',
      accent: 'green',
      sticky: false,
      autoDismissMs: 6000,
      symbol: sym,
      eventId: event.id,
      title: `SCHEDULED · ${sym}`,
      body: `Added to your schedule (${winText}).`,
      actions: event.kind === 'rule'
        ? []
        : [{ label: 'Undo', kind: 'undo_schedule', eventId: event.id, primary: true }],
    })
  }

  async function quickSchedulePrediction(p) {
    const r = await postV2('/v2/events', { predictionId: p.id })
    await reloadAll()
    setHoveredIdea(null)
    notifyScheduled(r?.event, r?.current, p.symbol)
    return r
  }

  async function quickPromoteCard(c) {
    const r = await actions.promote(c.id, {
      windowStartAt: c.suggestedWindow?.startAt,
      windowEndAt: c.suggestedWindow?.endAt,
    })
    setHoveredIdea(null)
    notifyScheduled(r?.event, r?.current, c.symbol ?? 'Sit out')
    return r
  }

  async function quickScheduleDraft(e, winBody) {
    const r = await actions.schedule(e.id, winBody)
    setHoveredIdea(null)
    notifyScheduled(r?.event, r?.current, e.symbol)
    return r
  }

  function notifyDragError(symbol, err) {
    pushToast({
      id: `drag_error:${symbol ?? 'trade'}:${Date.now()}`,
      eventType: 'drag_error',
      severity: 'warning',
      accent: 'amber',
      sticky: false,
      autoDismissMs: 6000,
      symbol: symbol ?? null,
      title: `COULD NOT SCHEDULE · ${symbol ?? 'TRADE'}`,
      body: err?.message ?? 'That time window is not available — try another slot.',
      actions: [],
    })
  }

  async function handleDropIdea(payload, { startMin, endMin, windowStartAt, windowEndAt }) {
    if (!payload) return
    setHoveredIdea(null)
    if (payload.kind === 'idea_draft_incomplete') {
      openComposer({ kind: 'draft', event: payload.event, dropWindow: { startMin, endMin }, focusLevels: true })
      return
    }
    try {
      let r
      if (payload.kind === 'idea_prediction' && payload.prediction?.id) {
        r = await postV2('/v2/events', {
          predictionId: payload.prediction.id,
          session,
          windowStartAt,
          windowEndAt,
        })
        await reloadAll()
      } else if (payload.kind === 'idea_card' && payload.card?.id) {
        r = await actions.promote(payload.card.id, { session, windowStartAt, windowEndAt })
      } else if (payload.kind === 'idea_draft' && payload.event?.id) {
        r = await actions.schedule(payload.event.id, { windowStartAt, windowEndAt })
      }
      if (r?.event?.id) notifyScheduled(r.event, r.current, payload.symbol)
    } catch (err) {
      notifyDragError(payload.symbol, err)
    }
  }

  async function handleRescheduleBlock(event, { windowStartAt, windowEndAt }) {
    if (!event?.id) return
    const prevStart = event.current?.windowStartAt ?? null
    const prevEnd = event.current?.windowEndAt ?? null
    try {
      await actions.edit(event.id, { windowStartAt, windowEndAt })
      triggerPulse(event.id)
      const winText = `${ctTime(windowStartAt)}–${ctTime(windowEndAt)}`
      pushToast({
        id: `rescheduled:${event.id}`,
        eventType: 'trade_rescheduled',
        severity: 'info',
        accent: 'green',
        sticky: false,
        autoDismissMs: 6000,
        symbol: event.symbol,
        eventId: event.id,
        title: `RESCHEDULED · ${event.symbol}`,
        body: `Moved to ${winText}.`,
        actions: prevStart && prevEnd
          ? [{ label: 'Undo', kind: 'undo_reschedule', eventId: event.id, prevStart, prevEnd, primary: true }]
          : [],
      })
    } catch (err) {
      notifyDragError(event.symbol, err)
    }
  }

  function handleDuplicate(event) {
    if (!event) return
    const baseSession = event.session || session || todaySession
    openComposer({
      kind: 'duplicate',
      event,
      targetSession: baseSession ? nextTradingDay(baseSession) : undefined,
    })
  }

  return (
    <div className={`app view-${view}${aiExpanded ? ' ai-wide' : ''}`} data-theme="dark">
      <a href="#main-content" className="cd-skip-link">Skip to content</a>
      <div className="topbar-wrap">
        <TopBar today={today.data} error={today.error} view={view} onView={setView}
          alertsError={alertsError} alertHistory={alertHistory} unreadAlerts={unreadAlerts} onOpenAlerts={clearUnread} onSelectAlert={openAlert}
          onBrokerRefresh={() => actions.brokerRefresh().catch(() => {})} />
        <LiveActivityPill items={liveActivities} onSelect={handleLiveActivitySelect} />
      </div>
      <div className="columns">
        <aside className="left" aria-label="Calendar and Ask AI">
          {view === 'schedule' && (
            <MonthCalendar month={shownMonth} data={monthState.data?.month === shownMonth ? monthState.data : null}
              error={monthState.error} selected={session} onPick={pickDay} onMonth={setMonth} defaultMode={prefs?.defaultCalendarDots ?? 'process'} />
          )}
          <AskAiPanel selected={selected} activeTicker={filter !== 'ALL' ? filter : ticker} day={dayData} session={session}
            expanded={aiExpanded} onToggleExpand={() => { setAiCollapsed(false); setAiExpanded((x) => !x) }}
            collapsed={view === 'schedule' && aiCollapsed && !aiExpanded} onToggleCollapse={(c) => setAiCollapsed(c)}
            preview={preview} onPreview={onPreview} onChanged={reloadAll} request={aiRequest} />
        </aside>
        {view === 'schedule' && (() => {
          const todayFillsCount = (dayData?.events ?? []).reduce((n, ev) => n + (ev.fills?.length ?? 0), 0)
          const showAfterHours = Boolean(viewingToday && dayData && !dayData.marketOpen && todayFillsCount === 0 && session)
          const monthHasTrades = (monthState.data?.days ?? []).some((d) => (d.trades ?? 0) > 0 || d.realizedPnlCents != null)
          const showCoreLoop = Boolean(!loopDismissed && dayData && todayFillsCount === 0 && !monthHasTrades)
          const morningDone = Boolean(dayData?.ritual?.morningCompletedAt || dayData?.ritual?.morningSkippedAt)
          const banner = (showAfterHours || showCoreLoop) ? (
            <div className="schedule-banners">
              {showAfterHours && (
                <div className="after-hours-banner" role="status">
                  <span>Market closed · </span>
                  <button type="button" className="link-btn" onClick={() => pickDay(nextTradingDay(session))}>Plan tomorrow’s session →</button>
                </div>
              )}
              {showCoreLoop && (
                <div className="core-loop-banner" role="note">
                  <span>1. Plan trade window → 2. Watch in Live → 3. Log fill</span>
                  <button type="button" className="btn ghost small" aria-label="Dismiss guide" onClick={dismissLoop}>×</button>
                </div>
              )}
            </div>
          ) : null
          return (
            <main id="main-content" className="center" tabIndex={-1}>
              <DayGrid session={session} day={dayData} loading={!dayData && (today.loading || day.loading)}
                error={viewingToday ? today.error : day.error} zoom={zoom} onZoom={setZoom}
                symbol={filter} symbols={symbols} onSymbol={onFilter}
                selectedId={selected?.id ?? null} onSelect={(b, focus) => setSelected({ ...b, focus: focus ?? null, at: Date.now() })}
                onShift={(d) => pickDay(d)}
                onPickHour={dayData?.calendar && session >= (dayData?.today ?? '') ? (m) => openComposer(m) : null}
                preview={preview}
                ghostBlock={hoveredIdea}
                pulseEventId={pulseEventId}
                dragItem={dragItem}
                onDragItem={setDragItem}
                onDropIdea={handleDropIdea}
                onRescheduleBlock={handleRescheduleBlock}
                banner={banner}
                headAction={dayData?.calendar && session >= (dayData?.today ?? '') && (
                  <span className="head-actions">
                    {session === dayData.today && !morningDone && (
                      <button type="button" className="btn ghost small" aria-keyshortcuts="Alt+P" aria-expanded={ritual === 'morning'} onClick={() => setRitual(ritual === 'morning' ? null : 'morning')}>Start Day</button>
                    )}
                    <button type="button" className="btn primary small new-idea" aria-expanded={composing} onClick={() => openComposer(null)}>+ Schedule trade</button>
                  </span>
                )}
                budget={<BudgetBar day={dayData} onWrapUp={() => setRitual('evening')} />}
                ritual={dayData?.calendar && ritual === 'morning' ? <MorningCheckIn key={`m${session}`} day={dayData} onClose={closeRitual} onChanged={reloadAll} />
                  : dayData?.calendar && ritual === 'evening' ? <CloseOutRitual key={`e${session}`} day={dayData} onClose={closeRitual} onChanged={reloadAll} onSelect={setSelected} />
                    : null} />
            </main>
          )
        })()}
        {view === 'live' && (
          <main id="main-content" className="center" tabIndex={-1}>
            <LiveView
              day={dayData}
              ticker={ticker}
              onTicker={setTicker}
              selected={selected}
              actions={actions}
              onScheduleTicker={(sym) => openComposer({ mode: 'schedule', defaultSymbol: sym })}
              onGoSchedule={() => setView('schedule')}
              onFocusTrade={(ev) => setSelected({ id: `event:${ev.id}`, kind: ev.state, focus: 'trade', at: Date.now() })}
            />
          </main>
        )}
        {view === 'news' && (
          <main id="main-content" className="center wide" tabIndex={-1}>
            <NewsView day={dayData} ticker={ticker} symbols={symbols} onTicker={setTicker} onOpenLive={openLive}
              onTriage={({ symbol, eventId, headline }) => { setAiCollapsed(false); setAiRequest({ id: Date.now(), message: `Triage this headline for ${symbol}: “${headline}”`, action: 'news', selectedId: eventId }) }} />
          </main>
        )}
        {view !== 'news' && (
          <aside className="right" aria-label="Trade details">
            <DetailsPanel
              selected={selected}
              day={dayData}
              today={today.data}
              ideas={ideas.data}
              railTab={railTab}
              onRailTab={(t) => { setRailTab(t); setHoveredIdea(null) }}
              onClose={closeDetails}
              onSelect={setSelected}
              actions={actions}
              showChart={view !== 'live'}
              showReview={view !== 'live'}
              onOpenLive={view === 'schedule' ? openLive : null}
              onHoverIdea={setHoveredIdea}
              draggingId={dragItem?.id ?? null}
              onDragItem={setDragItem}
              onAddIdea={() => openComposer({ mode: 'idea' })}
              onEditIdea={(opts) => openComposer(opts)}
              onQuickSchedulePrediction={quickSchedulePrediction}
              onQuickPromoteCard={quickPromoteCard}
              onQuickScheduleDraft={quickScheduleDraft}
              onDuplicate={handleDuplicate}
              onPickSession={(targetSession, eventId) => {
                if (targetSession && targetSession !== session) pickDay(targetSession)
                if (eventId) setSelectedRaw({ id: `event:${eventId}`, kind: 'planned', at: Date.now() })
              }}
            />
          </aside>
        )}
      </div>
      {composing && dayData?.calendar && (
        <PlanTradeModal
          key={`${session}:${composer?.kind ?? composer?.mode ?? 'default'}:${composer?.startMin ?? composer?.dropWindow?.startMin ?? ''}:${composer?.prediction?.id ?? composer?.card?.id ?? composer?.event?.id ?? ''}`}
          day={dayData}
          symbols={symbols}
          defaultSymbol={composer?.defaultSymbol ?? (filter !== 'ALL' ? filter : ticker)}
          initialStartMin={composer?.startMin ?? null}
          initial={composer}
          onClose={closeComposer}
          onSchedule={async (body, meta) => {
            let r
            if (meta?.kind === 'prediction' && meta.initial?.prediction?.id) {
              r = await postV2('/v2/events', {
                predictionId: meta.initial.prediction.id,
                session: body.session,
                entryPrice: body.entryPrice,
                stopPrice: body.stopPrice,
                goalPrice: body.goalPrice,
                windowStartAt: body.windowStartAt,
                windowEndAt: body.windowEndAt,
                title: body.title,
                thesis: body.thesis,
              })
              await reloadAll()
            } else if (meta?.kind === 'card' && meta.initial?.card?.id) {
              r = await actions.promote(meta.initial.card.id, {
                session: body.session,
                entryPrice: body.entryPrice,
                stopPrice: body.stopPrice,
                goalPrice: body.goalPrice,
                windowStartAt: body.windowStartAt,
                windowEndAt: body.windowEndAt,
                title: body.title,
                thesis: body.thesis,
              })
            } else if (meta?.kind === 'draft' && meta.initial?.event?.id) {
              r = await actions.schedule(meta.initial.event.id, {
                entryPrice: body.entryPrice,
                stopPrice: body.stopPrice,
                goalPrice: body.goalPrice,
                windowStartAt: body.windowStartAt,
                windowEndAt: body.windowEndAt,
                title: body.title,
                thesis: body.thesis,
              })
            } else {
              r = await postV2('/v2/events', body)
              await reloadAll()
            }
            if (body.session && body.session !== session) pickDay(body.session)
            if (r?.event?.id) {
              setSelected({ id: `event:${r.event.id}`, kind: 'planned', at: Date.now() })
              notifyScheduled(r.event, r.current, body.symbol)
            }
          }}
          onSaveDraft={async (body, meta) => {
            if (meta?.kind === 'draft' && meta.initial?.event?.id) {
              await actions.edit(meta.initial.event.id, {
                entryPrice: body.entryPrice,
                stopPrice: body.stopPrice,
                goalPrice: body.goalPrice,
                title: body.title,
                thesis: body.thesis,
              })
            } else {
              await actions.createIdea(body)
            }
            setRailTab('ideas')
          }}
        />
      )}
      <DeskToastStack toasts={combinedToasts} onDismiss={dismissAnyToast} onAction={handleToastAction} />
    </div>
  )
}
