import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { usePolling, getV2, postV2, delV2, putV2 } from './api.js'
import { PlanTradeModal } from './PlanTradeModal.jsx'
import { ctTime, nextTradingDay } from './format.js'
import { formatDurationShort } from './dragMath.js'
import { setDisplayZone } from '../../../server/src/v2/displayTime.js'
import { useAlerts, askNotificationPermission } from './alerts.jsx'
import { TopBar } from './TopBar.jsx'
import { DeskToastStack } from './components/DeskToastStack.jsx'
import { LiveActivityPill } from './components/LiveActivityPill.jsx'
import { initDeskAudioUnlock, playAlertSound } from './utils/deskAudio.js'
import {
  adaptWorkerAlert,
  brokerLabelForDay,
  buildFillSyncedToastsBySymbol,
  deriveDeskConditions,
  extractNewBrokerFills,
  useDeskToasts,
} from './utils/deskNotifications.js'
import { MonthCalendar } from './MonthCalendar.jsx'
import { PartnerPanel } from './PartnerPanel.jsx'
import { CommandPalette } from './CommandPalette.jsx'
import { PROMPTS } from '../../../server/src/v2/deskTemplates.js'
import { GUARD_KINDS } from '../../../server/src/v2/brokers/guard.js'
import { DayGrid } from './DayGrid.jsx'
import { DetailsPanel } from './DetailsPanel.jsx'
import { LiveView } from './LiveView.jsx'
import { NewsView } from './NewsView.jsx'
import { PortfolioView } from './PortfolioView.jsx'
import { ExploreView } from './ExploreView.jsx'
import { urlFor, useUrlState } from './urlState.js'
import { activeTradeSymbols, focusBlockFor, symbolOf } from './live.js'
import { countIdeasForDay } from './IdeasPanel.jsx'
import { buildSampleDay, buildSampleTriggerAlert, applySampleAction } from './sampleDay.js'
import { DayNextStrip } from './DayNextStrip.jsx'
import { BudgetBar, MorningCheckIn, CloseOutRitual } from './Rituals.jsx'

/** Keyboard shortcuts never fire while the user is typing in a field. */
const isTyping = (el) => Boolean(el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable))

const FEED_POLL_MS = 5_000
const DAY_POLL_MS = 30_000
const LEFT_RAIL_STORAGE_KEY = 'cadencedesk:leftRailCollapsed'

// The desk shell: Schedule · Live · News share one day, one selection, one active ticker (all in the URL) and one
// Partner panel that stays docked — and mounted — whichever view is showing.
export function CalendarApp() {
  const navigate = useNavigate()
  const location = useLocation()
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
  const [sampleDay, setSampleDay] = useState(null)
  const sampleMode = sampleDay != null
  const activeDay = sampleDay ?? dayData
  const lastSampleAlertIdRef = useRef(null)
  const sampleAutoEnteredRef = useRef(false)
  const [month, setMonth] = useState(null)
  const shownMonth = month ?? session?.slice(0, 7) ?? null
  const monthState = usePolling(shownMonth ? '/v2/month' : null, { month: shownMonth }, 60_000)
  const [zoom, setZoom] = useState('hour')
  // Schedule's grid filter ("All Stocks" or one) is separate from the active ticker, so clicking a card never hides
  // the rest of the day; picking one stock in the filter does make it the active ticker.
  const [filter, setFilter] = useState(() => url.ticker ?? 'ALL')
  const [selected, setSelectedRaw] = useState(null)
  const lastSelectedTriggerRef = useRef(null)
  // Left rail: 3-column desktop default (MonthCalendar + Partner open), collapsible and persisted in localStorage.
  const [leftRailCollapsed, setLeftRailCollapsed] = useState(() => {
    try { return window.localStorage?.getItem(LEFT_RAIL_STORAGE_KEY) === '1' } catch { return false }
  })
  const [isMobile, setIsMobile] = useState(() => {
    try { return Boolean(window.matchMedia?.('(max-width: 1100px)')?.matches) } catch { return false }
  })
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const mq = window.matchMedia('(max-width: 1100px)')
    const onChange = (e) => setIsMobile(Boolean(e.matches))
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])
  const useSlideOverAi = leftRailCollapsed || isMobile || view === 'portfolio' || view === 'explore'
  const [aiExpanded, setAiExpanded] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const toggleLeftRail = useCallback((nextCollapsed) => {
    setLeftRailCollapsed(nextCollapsed)
    try { window.localStorage?.setItem(LEFT_RAIL_STORAGE_KEY, nextCollapsed ? '1' : '0') } catch { /* ignore */ }
    if (!nextCollapsed) setAiOpen(false)
  }, [])
  const [preview, setPreview] = useState(null)
  // A message another view hands to Ask AI (News "Triage in Ask AI"). The panel sends it; it never expands.
  const [aiRequest, setAiRequest] = useState(null)
  const [paletteOpen, setPaletteOpen] = useState(false) // Ctrl/Cmd + K
  const [partnerAttention, setPartnerAttention] = useState(0) // open action items in the Partner feed
  const [composer, setComposer] = useState(null) // null | { mode?, startMin?, kind?, prediction?, card?, event?, targetSession?, focusLevels? }
  const composing = composer != null
  const [railTab, setRailTab] = useState('schedule') // 'schedule' | 'ideas'
  const [railTabTouched, setRailTabTouched] = useState(false)
  const [hoveredIdea, setHoveredIdea] = useState(null)
  const [dragItem, setDragItem] = useState(null)
  const [pulseEventId, setPulseEventId] = useState(null)
  const pulseTimerRef = useRef(null)
  const [ritual, setRitual] = useState(null) // L9: 'morning' | 'evening' panel above the grid
  const [portfolioRevision, setPortfolioRevision] = useState(0)
  const [portfolioSelection, setPortfolioSelection] = useState(null) // { id, session, symbol, kind }
  const [selectedBrokerPosition, setSelectedBrokerPosition] = useState(null)
  const [tradeDetailState, setTradeDetailState] = useState({ id: null, data: null, error: null, loading: false })
  const portfolioAsideRef = useRef(null)
  const portfolioHasSelection = Boolean(portfolioSelection || selectedBrokerPosition)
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
  const closeDetails = useCallback(() => {
    if (view === 'portfolio') {
      setPortfolioSelection(null)
      setSelectedBrokerPosition(null)
      return
    }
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
  }, [view])
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'A' || e.key === 'a')) {
        e.preventDefault()
        if (useSlideOverAi) setAiOpen(true)
        setAiExpanded((x) => !x)
      } else if (e.key === 'Escape') {
        if (e.defaultPrevented) return
        if (ritual) { e.preventDefault(); setRitual(null) }
        else if (composing) { e.preventDefault(); closeComposer() }
        else if (aiExpanded) { e.preventDefault(); setAiExpanded(false) }
        else if (useSlideOverAi && aiOpen) { e.preventDefault(); setAiOpen(false) }
        else if (view === 'portfolio' && portfolioHasSelection) { e.preventDefault(); closeDetails() }
      }
      // L9: Alt+P opens the Pre-Market Check-In on Schedule; never while typing.
      else if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'p' || e.key === 'P') && !isTyping(e.target) && view === 'schedule') {
        e.preventDefault(); setRitual('morning')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view, ritual, composing, aiExpanded, aiOpen, useSlideOverAi, closeComposer, closeDetails, portfolioHasSelection])

  useEffect(() => {
    if (isMobile && view === 'portfolio' && portfolioHasSelection) {
      portfolioAsideRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    }
  }, [isMobile, view, portfolioHasSelection, portfolioSelection?.id, selectedBrokerPosition?.id])

  // Idea Lab cards for the shown day (L6): refreshed every minute while the day is today or ahead.
  const ideas = usePolling(session && session >= (todaySession ?? '') ? '/v2/ideas/tray' : null, { session }, 60_000)
  const reloadAll = () => {
    setPortfolioRevision((n) => n + 1)
    return Promise.all([today.reload(), day.reload(), monthState.reload(), ideas.reload()])
  }
  useEffect(() => {
    const id = view === 'portfolio' ? portfolioSelection?.id ?? null : null
    if (!id) {
      setTradeDetailState({ id: null, data: null, error: null, loading: false })
      return undefined
    }
    let active = true
    setTradeDetailState((prev) => ({
      id,
      data: prev.id === id ? prev.data : null,
      error: null,
      loading: true,
    }))
    getV2(`/v2/trades/${encodeURIComponent(id)}`)
      .then((data) => {
        if (!active) return
        setTradeDetailState({ id, data, error: null, loading: false })
      })
      .catch((err) => {
        if (!active) return
        setTradeDetailState({ id, data: null, error: err?.message ?? 'Could not load trade details.', loading: false })
      })
    return () => { active = false }
  }, [view, portfolioSelection?.id, portfolioRevision])
  const soundEnabled = prefs?.soundEnabled ?? true
  const { toasts, dismiss, alertsError, history: alertHistory, unread: unreadAlerts, clearUnread } = useAlerts({
    onAlert: () => { today.reload() },
    onClickAlert: (a) => openAlert(a, 'trade'),
    sound: soundEnabled,
    notifications: prefs?.browserNotifications ?? true,
  })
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

  // A missing stop is warned about in the Partner card, but it still chimes once per position as soon as it appears.
  const chimedStopsRef = useRef(new Set())
  useEffect(() => {
    const ids = liveActivities.filter((a) => a.eventType === 'missing_stop').map((a) => a.id)
    const fresh = ids.filter((id) => !chimedStopsRef.current.has(id))
    chimedStopsRef.current = new Set(ids)
    if (fresh.length && soundEnabled) playAlertSound('urgent')
  }, [liveActivities, soundEnabled])

  // Today's open issues from the 5-second day data; Partner reads its feed again the moment this changes.
  const partnerSignal = useMemo(() => {
    const d = today.data
    if (!d) return ''
    const stops = (d.broker?.positions ?? []).filter((p) => p.bannerDue && !p.mentalStopAt).map((p) => p.id).sort().join(',')
    return `stops:${stops}|lock:${d.risk?.locked ? 1 : 0}|schwab:${d.broker?.schwab?.reconnectUrgent ? 1 : 0}`
  }, [today.data])

  useEffect(() => {
    if (!today.data) return
    const freshFills = extractNewBrokerFills(today.data, seenFillIdsRef)
    if (freshFills.length === 0) return
    const fillToasts = buildFillSyncedToastsBySymbol(freshFills, { brokerLabel: brokerLabelForDay(today.data) })
    fillToasts.forEach((t) => pushToast(t))
  }, [today.data, pushToast])

  const combinedToasts = useMemo(() => {
    // Missing-stop alerts are warned about once, in the Partner feed's card, not again as a toast.
    const workerAdapted = toasts.filter((a) => !GUARD_KINDS.includes(a.kind)).map((a) => adaptWorkerAlert(a, dayData)).filter(Boolean)
    return [...deskToasts, ...workerAdapted]
  }, [deskToasts, toasts, dayData])

  const dismissAnyToast = useCallback((id) => {
    dismissToast(id)
    dismiss(id)
  }, [dismissToast, dismiss])
  const actions = {
    async plan(predictionId) {
      if (sampleMode) {
        setSampleDay((prev) => applySampleAction(prev, { type: 'plan', predictionId }))
        setSelected({ id: `event:sample-ev-${predictionId}`, kind: 'watching' })
        return
      }
      const r = await postV2('/v2/events', { predictionId })
      await reloadAll(); setSelected({ id: `event:${r.event.id}`, kind: 'planned' })
    },
    async skipIdea(predictionId, skip) {
      if (sampleMode) { notifySampleReadOnly(); return }
      await postV2('/v2/events', { predictionId, skip })
      await reloadAll(); setSelected(null)
    },
    async edit(eventId, changes) {
      if (sampleMode) { notifySampleReadOnly(); return }
      await postV2(`/v2/events/${eventId}/versions`, changes)
      await reloadAll()
    },
    async setState(eventId, state, reason) {
      if (sampleMode) {
        setSampleDay((prev) => applySampleAction(prev, { type: 'setState', eventId, state }))
        if (state === 'skipped') setSelected(null)
        return
      }
      if (state === 'watching' && prefs?.browserNotifications !== false) askNotificationPermission()
      await postV2(`/v2/events/${eventId}/state`, { state, reason })
      await reloadAll()
      if (state === 'skipped') setSelected(null)
    },
    async fill(eventId, body) {
      if (sampleMode) {
        setSampleDay((prev) => applySampleAction(prev, { type: 'fill', eventId, ...body }))
        return
      }
      await postV2(`/v2/events/${eventId}/fills`, body)
      await reloadAll()
    },
    async undoFill(eventId) {
      if (sampleMode) {
        setSampleDay((prev) => applySampleAction(prev, { type: 'undoFill', eventId }))
        return
      }
      await postV2(`/v2/events/${eventId}/fills/undo`, {})
      await reloadAll()
    },
    async moveStop(eventId, body) {
      if (sampleMode) {
        setSampleDay((prev) => applySampleAction(prev, { type: 'moveStop', eventId, ...body }))
        return
      }
      await postV2(`/v2/events/${eventId}/stop`, body)
      await reloadAll()
    },
    // Slice 1 read-only broker sync.
    async brokerRefresh() {
      if (sampleMode) { notifySampleReadOnly(); return }
      await postV2('/v2/broker/refresh', {})
      await reloadAll()
    },
    async reassignFill(fillId, eventId) {
      if (sampleMode) { notifySampleReadOnly(); return }
      await postV2(`/v2/broker/fills/${encodeURIComponent(fillId)}/reassign`, { eventId })
      await reloadAll()
    },
    async mentalStop(positionId) {
      if (sampleMode) { notifySampleReadOnly(); return }
      await postV2(`/v2/broker/positions/${encodeURIComponent(positionId)}/mental-stop`, {})
      await reloadAll()
    },
    async submitPaperOrder(eventId, planVersion) {
      if (sampleMode) { notifySampleReadOnly(); return null }
      const r = await postV2('/v2/execution/one-click', { planId: eventId, planVersion })
      await reloadAll()
      return r
    },
    async cancelPaperOrder(brokerOrderId) {
      if (sampleMode) { notifySampleReadOnly(); return null }
      const r = await postV2('/v2/execution/paper/cancel', { brokerOrderId })
      await reloadAll()
      return r
    },
    // L4: the user's own blocks and the Unscheduled tray.
    async createIdea(body) {
      if (sampleMode) { notifySampleReadOnly(); return }
      await postV2('/v2/events', body)
      await reloadAll()
    },
    async schedule(eventId, body) {
      if (sampleMode) { notifySampleReadOnly(); return null }
      const r = await postV2(`/v2/events/${eventId}/schedule`, body)
      await reloadAll()
      return r
    },
    async toTray(eventId) {
      if (sampleMode) { notifySampleReadOnly(); return }
      await postV2(`/v2/events/${eventId}/state`, { state: 'unscheduled' })
      await reloadAll(); setSelected(null)
    },
    async promote(cardId, body) {
      if (sampleMode) { notifySampleReadOnly(); return null }
      const r = await postV2(`/v2/ideas/tray/${encodeURIComponent(cardId)}/promote`, body)
      await reloadAll()
      return r
    },
    async restore(eventId) {
      if (sampleMode) { notifySampleReadOnly(); return }
      await postV2(`/v2/events/${eventId}/restore`, {})
      await reloadAll()
    },
    async cancel(eventId) {
      if (sampleMode) { notifySampleReadOnly(); return }
      await delV2(`/v2/events/${eventId}`)
      await reloadAll()
    },
    async checkIn(eventId, answer, note = null) {
      if (sampleMode) {
        setSampleDay((prev) => applySampleAction(prev, { type: 'checkIn', eventId, answer, note }))
        return
      }
      await postV2(`/v2/events/${eventId}/check-in`, { answer, note })
      await reloadAll()
    },
  }

  const symbols = useMemo(() => (sampleDay ?? today.data)?.feed.symbols.map((s) => s.symbol) ?? [], [sampleDay, today.data])
  const defaultActiveTicker = activeTradeSymbols(activeDay)[0]?.symbol ?? symbols[0] ?? null
  const ticker = url.ticker ?? symbolOf(selected, activeDay) ?? defaultActiveTicker
  const activeIdeas = sampleMode ? null : ideas.data
  const ideasCount = countIdeasForDay(activeDay, activeIdeas)
  const scheduledCount = (activeDay?.events ?? []).filter((e) => e.kind === 'trade' && e.current).length
  const effectiveRailTab = railTabTouched ? railTab : (scheduledCount === 0 && ideasCount > 0 ? 'ideas' : 'schedule')
  const switchRailTab = useCallback((t) => {
    setRailTabTouched(true)
    setRailTab(t)
    setHoveredIdea(null)
  }, [])

  // Selecting a card about one stock makes that stock the active ticker everywhere.
  function setSelected(next) {
    if (next && typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
      lastSelectedTriggerRef.current = document.activeElement
    }
    setSelectedRaw(next)
    const sym = typeof next === 'function' ? null : symbolOf(next, activeDay)
    if (sym) setUrl({ ticker: sym })
  }
  function openScheduleTrade(targetSession, eventId) {
    if (sampleMode) exitSampleMode()
    const nextDay = targetSession && targetSession !== todaySession ? targetSession : null
    setUrl({ view: 'schedule', day: nextDay }, { push: true })
    if (targetSession) setMonth(targetSession.slice(0, 7))
    if (eventId) setSelectedRaw({ id: `event:${eventId}`, kind: 'planned', at: Date.now() })
  }
  function setView(v) {
    setUrl({ view: v }, { push: true })
  }
  function openAlert(a, focus = 'trade') {
    const ev = activeDay?.events?.find((e) => e.id === a?.eventId)
    const sym = a?.symbol ?? ev?.symbol ?? ticker
    if (sym) openLive(sym)
    if (ev) setSelectedRaw({ id: `event:${ev.id}`, kind: ev.state, focus, at: Date.now() })
  }
  function setTicker(sym) {
    setUrl({ ticker: sym })
    if (symbolOf(selected, activeDay) !== sym) setSelectedRaw(view === 'schedule' ? null : focusBlockFor(activeDay, sym))
  }
  function openLive(sym) {
    const s = sym ?? ticker
    setUrl({ view: 'live', ticker: s }, { push: true })
    if (symbolOf(selected, activeDay) !== s) setSelectedRaw(focusBlockFor(activeDay, s))
  }
  function onFilter(v) { setFilter(v); if (v !== 'ALL') setTicker(v) }
  // Arriving in Live with nothing about the ticker selected (or with ?focus=trade from a push link): follow its block.
  useEffect(() => {
    if (view !== 'live' || !activeDay || !ticker) return
    if (url.focus) {
      const target = focusBlockFor(activeDay, ticker)
      if (target) setSelectedRaw({ ...target, focus: url.focus, at: Date.now() })
      setUrl({ focus: null })
      return
    }
    if (symbolOf(selected, activeDay) !== ticker) setSelectedRaw(focusBlockFor(activeDay, ticker))
  }, [view, ticker, activeDay?.session, url.focus]) // eslint-disable-line react-hooks/exhaustive-deps
  // Previewing an AI proposal draws on the Schedule grid, so show it.
  function onPreview(p) { setPreview(p); if (p && view !== 'schedule') setView('schedule') }

  const closeRitual = useCallback(() => setRitual(null), [])

  function pickDay(date) {
    setUrl({ day: date === todaySession ? null : date })
    setSelectedRaw(null)
    setMonth(date.slice(0, 7))
  }

  function handleToastAction(action, toast = null) {
    if (!action) return
    if (action.kind === 'log_fill') {
      if (action.symbol) openLive(action.symbol)
      const ev = action.eventId ? activeDay?.events?.find((e) => e.id === action.eventId) : null
      if (ev) setSelectedRaw({ id: `event:${ev.id}`, kind: ev.state, focus: 'trade', at: Date.now() })
      if (toast?.id) dismissAnyToast(toast.id)
    } else if (action.kind === 'skip_trade' && action.eventId) {
      actions.setState(action.eventId, 'skipped').catch(() => {})
      if (toast?.id) dismissAnyToast(toast.id)
    } else if (action.kind === 'undo_schedule' && action.eventId) {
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
      const ev = action.eventId ? activeDay?.events?.find((e) => e.id === action.eventId) : null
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

  function simulateSampleAlert(dayObj = sampleDay, fresh = false) {
    if (!dayObj) return
    if (lastSampleAlertIdRef.current) dismissAnyToast(lastSampleAlertIdRef.current)
    const alert = buildSampleTriggerAlert(dayObj.session, fresh ? String(Date.now()) : '')
    lastSampleAlertIdRef.current = alert.id
    const adapted = adaptWorkerAlert(alert, dayObj)
    if (adapted) pushToast(adapted)
  }

  function enterSampleMode() {
    const next = buildSampleDay(todaySession)
    setSampleDay(next)
    setSelectedRaw(null)
    setRailTabTouched(false)
    simulateSampleAlert(next, false)
  }

  useEffect(() => {
    const asked = new URLSearchParams(location.search).get('sample') === '1'
    if (!asked || sampleAutoEnteredRef.current || sampleMode) return
    sampleAutoEnteredRef.current = true
    const next = buildSampleDay(todaySession)
    setSampleDay(next)
    setSelectedRaw(null)
    setRailTabTouched(false)
    const alert = buildSampleTriggerAlert(next.session, '')
    lastSampleAlertIdRef.current = alert.id
    const adapted = adaptWorkerAlert(alert, next)
    if (adapted) pushToast(adapted)
    navigate(urlFor(url), { replace: true })
  }, [location.search, sampleMode, todaySession, pushToast, navigate, url])

  function exitSampleMode() {
    if (lastSampleAlertIdRef.current) {
      dismissAnyToast(lastSampleAlertIdRef.current)
      lastSampleAlertIdRef.current = null
    }
    dismissAnyToast('sample_trigger:NVDA')
    setSampleDay(null)
    setSelectedRaw(null)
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

  function notifySampleReadOnly() {
    pushToast({
      id: `sample_readonly:${Date.now()}`,
      eventType: 'sample_readonly',
      severity: 'info',
      accent: 'steel',
      sticky: false,
      autoDismissMs: 4000,
      title: 'SAMPLE DAY',
      body: 'Exit sample mode to schedule or edit your real desk.',
      actions: [],
    })
  }

  async function tryAutoWatch(event, current, targetSession) {
    if (sampleMode || !event?.id || event.kind !== 'trade') return false
    if (!targetSession || targetSession !== todaySession) return false
    if (!current?.sizedQty || !current?.windowEndAt) return false
    if (Date.parse(dayData?.now ?? Date.now()) >= Date.parse(current.windowEndAt)) return false
    try {
      await postV2(`/v2/events/${event.id}/state`, { state: 'watching' })
      if (prefs?.browserNotifications !== false) askNotificationPermission()
      await reloadAll()
      return true
    } catch {
      return false
    }
  }

  async function handleWatchAll(eventsToWatch = []) {
    if (sampleMode) { notifySampleReadOnly(); return }
    for (const ev of eventsToWatch) {
      try { await postV2(`/v2/events/${ev.id}/state`, { state: 'watching' }) } catch { /* continue */ }
    }
    if (prefs?.browserNotifications !== false) askNotificationPermission()
    await reloadAll()
  }

  function notifyScheduled(event, current, fallbackSymbol = null, watching = false) {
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
      title: `${watching ? 'WATCHING' : 'SCHEDULED'} · ${sym}`,
      body: watching ? `Alerts armed for ${winText}.` : `Added to your schedule (${winText}).`,
      actions: event.kind === 'rule'
        ? []
        : [{ label: 'Undo', kind: 'undo_schedule', eventId: event.id, primary: true }],
    })
  }

  async function quickSchedulePrediction(p) {
    if (sampleMode) {
      setSampleDay((prev) => applySampleAction(prev, { type: 'plan', predictionId: p.id }))
      setHoveredIdea(null)
      notifyScheduled({ id: `sample-ev-${p.id}`, symbol: p.symbol, kind: 'trade' }, p, p.symbol, true)
      return null
    }
    const r = await postV2('/v2/events', { predictionId: p.id })
    await reloadAll()
    const watching = await tryAutoWatch(r?.event, r?.current, p.session ?? session)
    setHoveredIdea(null)
    notifyScheduled(r?.event, r?.current, p.symbol, watching)
    return r
  }

  async function quickPromoteCard(c) {
    if (sampleMode) { notifySampleReadOnly(); return null }
    const r = await actions.promote(c.id, {
      windowStartAt: c.suggestedWindow?.startAt,
      windowEndAt: c.suggestedWindow?.endAt,
    })
    const watching = await tryAutoWatch(r?.event, r?.current, c.session ?? session)
    setHoveredIdea(null)
    notifyScheduled(r?.event, r?.current, c.symbol ?? 'Sit out', watching)
    return r
  }

  async function quickScheduleDraft(e, winBody) {
    if (sampleMode) { notifySampleReadOnly(); return null }
    const r = await actions.schedule(e.id, winBody)
    const watching = await tryAutoWatch(r?.event, r?.current, r?.event?.session ?? session)
    setHoveredIdea(null)
    notifyScheduled(r?.event, r?.current, e.symbol, watching)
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
    if (sampleMode) { notifySampleReadOnly(); return }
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
      if (r?.event?.id) {
        const watching = await tryAutoWatch(r.event, r.current, r.event.session ?? session)
        notifyScheduled(r.event, r.current, payload.symbol, watching)
      }
    } catch (err) {
      notifyDragError(payload.symbol, err)
    }
  }

  async function handleRescheduleBlock(event, { windowStartAt, windowEndAt, startMin, endMin, action }) {
    if (!event?.id) return
    const prevStart = event.current?.windowStartAt ?? null
    const prevEnd = event.current?.windowEndAt ?? null
    try {
      await actions.edit(event.id, { windowStartAt, windowEndAt })
      triggerPulse(event.id)
      const winText = `${ctTime(windowStartAt)}–${ctTime(windowEndAt)}`
      const isResize = action === 'resize'
      const durMin = Number.isFinite(startMin) && Number.isFinite(endMin)
        ? endMin - startMin
        : (Date.parse(windowEndAt) - Date.parse(windowStartAt)) / 60_000
      const durText = isResize && durMin > 0 ? formatDurationShort(durMin) : null
      pushToast({
        id: `rescheduled:${event.id}`,
        eventType: isResize ? 'trade_resized' : 'trade_rescheduled',
        severity: 'info',
        accent: 'green',
        sticky: false,
        autoDismissMs: 6000,
        symbol: event.symbol,
        eventId: event.id,
        title: `${isResize ? 'RESIZED' : 'RESCHEDULED'} · ${event.symbol}`,
        body: isResize ? `Window set to ${winText}${durText ? ` (${durText})` : ''}.` : `Moved to ${winText}.`,
        actions: prevStart && prevEnd
          ? [{ label: 'Undo', kind: 'undo_reschedule', eventId: event.id, prevStart, prevEnd, primary: true }]
          : [],
      })
    } catch (err) {
      notifyDragError(event.symbol, err)
    }
  }

  // A button in the Partner feed (deskTemplates.js). Only these handlers and in-app pages; none places or changes a trade.
  function handleDeskAction(action) {
    if (!action) return undefined
    // "I'm watching it myself" records the choice (the same call as the banner's button) and stays in the feed.
    if (action.type === 'client' && action.handler === 'acknowledge_mental_stop') return actions.mentalStop(action.positionId)
    // "Keep these limits" saves the current risk limits unchanged (the checklist counts a save as "set").
    if (action.type === 'client' && action.handler === 'keep_risk_limits') return putV2('/v2/settings/risk', {})
    if (useSlideOverAi) setAiOpen(false)
    if (action.type === 'route') { navigate(action.to); return undefined }
    if (action.type !== 'client') return undefined
    if (action.handler === 'start_sample_day') {
      setView('schedule')
      if (!sampleMode && todaySession) enterSampleMode()
    } else if (action.handler === 'open_composer') {
      setView('schedule')
      openComposer(null)
    } else if (action.handler === 'open_ideas') {
      setView('schedule')
      switchRailTab('ideas')
    } else if (action.handler === 'open_evening_review') {
      setView('schedule')
      setRitual('evening')
    }
    return undefined
  }

  // A palette row: the same handlers as the Partner feed's buttons. Questions, prompts and free text go to Partner.
  function runPaletteCommand(row) {
    if (!row) return
    const toPartner = (req) => { if (useSlideOverAi) setAiOpen(true); setAiRequest({ id: Date.now(), ...req }) }
    if (row.qaKey) { toPartner({ qaKey: row.qaKey }); return }
    if (row.ask) { toPartner({ message: row.ask, action: 'chat' }); return }
    if (row.action?.type === 'prompt') {
      const p = PROMPTS[row.action.prompt]
      if (p) toPartner({ message: p.message, action: p.action, ...(p.days != null ? { days: p.days } : {}) })
      return
    }
    Promise.resolve(handleDeskAction(row.action)).catch(() => {})
  }

  function handleReviewWeek(days = 7) {
    if (useSlideOverAi) setAiOpen(true)
    const msg = days === 30
      ? 'Review my past 30 days: compare my results when I followed the plan vs. broke rules, and name one habit to focus on next.'
      : 'Review my week: compare my results when I followed the plan vs. broke rules, and name one habit to focus on next.'
    setAiRequest({ id: Date.now(), action: 'weekly_review', days, message: msg })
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
    <div className={`app view-${view}${view === 'portfolio' && portfolioHasSelection ? ' has-detail' : ''}${aiExpanded ? ' ai-wide' : ''}${useSlideOverAi ? ' left-collapsed' : ''}`} data-theme="dark">
      <a href="#main-content" className="cd-skip-link">Skip to content</a>
      <div className="topbar-wrap">
        <TopBar
          today={sampleDay ?? today.data}
          error={sampleMode ? null : today.error}
          view={view}
          onView={setView}
          alertsError={alertsError}
          alertHistory={alertHistory}
          unreadAlerts={unreadAlerts}
          onOpenAlerts={clearUnread}
          onSelectAlert={openAlert}
          onBrokerRefresh={() => actions.brokerRefresh().catch(() => {})}
          aiOpen={useSlideOverAi ? aiOpen : false}
          onToggleAi={useSlideOverAi ? () => setAiOpen((o) => !o) : null}
          aiAttention={partnerAttention}
          onExpandRail={leftRailCollapsed && !isMobile && view !== 'schedule' && view !== 'portfolio' && view !== 'explore' ? () => toggleLeftRail(false) : null}
        />
        {sampleMode && (
          <div className="sample-mode-banner" role="status">
            <span><strong>Sample data</strong> · Exploring example Watching, In trade &amp; Closed trades</span>
            <span className="sample-mode-actions">
              <button type="button" className="btn ghost small" onClick={() => simulateSampleAlert(sampleDay, true)}>Simulate alert</button>
              <button type="button" className="btn outline small" onClick={exitSampleMode}>Exit sample</button>
            </span>
          </div>
        )}
        {!sampleMode && view === 'schedule' && today.data?.broker?.schwab?.needsAccountSelection && (
          <div className="schwab-reconnect-banner" role="status">
            <span><strong>Schwab</strong> · Finish setup — pick which account to sync.</span>
            <span className="schwab-reconnect-actions">
              <Link to="/settings/connections" className="btn outline small">Choose account</Link>
            </span>
          </div>
        )}
        {/* The Schwab sign-in warning is the Partner feed's card (deskEvents.js), not a second banner here. */}
        <LiveActivityPill items={liveActivities} onSelect={handleLiveActivitySelect} />
      </div>
      <div className="columns">
        {!useSlideOverAi && (
          <aside className="left" aria-label="Calendar and Partner">
            {view === 'schedule' && aiExpanded && (
              // Partner focus: the month becomes a one-line strip in the same spot, so the way back is where the calendar was.
              <button type="button" className="panel month-strip" onClick={() => setAiExpanded(false)} aria-label="Show calendar" title="Show calendar (Esc)">
                <span className="muted small">Calendar</span>
                <strong className="month-strip-day">{session ? new Date(`${session}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }) : ''}</strong>
                <span className="month-strip-action small">Show calendar</span>
              </button>
            )}
            {view === 'schedule' && !aiExpanded && (
              <MonthCalendar
                month={shownMonth}
                data={monthState.data?.month === shownMonth ? monthState.data : null}
                error={monthState.error}
                selected={session}
                onPick={pickDay}
                onMonth={setMonth}
                defaultMode={prefs?.defaultCalendarDots ?? 'process'}
                headerAction={(
                  <button type="button" className="rail-toggle-btn" aria-label="Collapse sidebar" title="Collapse sidebar" onClick={() => toggleLeftRail(true)}>«</button>
                )}
              />
            )}
            <PartnerPanel
              onAttention={setPartnerAttention}
              signal={partnerSignal}
              onAction={handleDeskAction}
              selected={selected}
              activeTicker={filter !== 'ALL' ? filter : ticker}
              day={activeDay}
              session={session}
              expanded={aiExpanded}
              onToggleExpand={() => setAiExpanded((x) => !x)}
              collapsed={false}
              preview={preview}
              onPreview={onPreview}
              onChanged={reloadAll}
              request={aiRequest}
            />
            {/* A quiet divider on the rail's edge: one click gives Partner the room, another gives it back. */}
            <button
              type="button"
              className={`rail-divider${aiExpanded ? ' on' : ''}`}
              aria-label={aiExpanded ? 'Make Partner smaller and show the calendar' : 'Make Partner larger'}
              title={aiExpanded ? 'Make Partner smaller (Esc)' : 'Make Partner larger (Ctrl/⌘ + Shift + A)'}
              aria-pressed={aiExpanded}
              onClick={() => setAiExpanded((x) => !x)}
            />
          </aside>
        )}
        {view === 'schedule' && (() => {
          const todayFillsCount = (activeDay?.events ?? []).reduce((n, ev) => n + (ev.fills?.length ?? 0), 0)
          const monthHasTrades = (monthState.data?.days ?? []).some((d) => (d.trades ?? 0) > 0 || d.realizedPnlCents != null)
          const canTrySample = Boolean(!sampleMode && dayData && todayFillsCount === 0 && !monthHasTrades)
          const nextStrip = (
            <DayNextStrip
              day={activeDay}
              ideasCount={ideasCount}
              canTrySample={canTrySample}
              onOpenIdeas={() => switchRailTab('ideas')}
              onScheduleNew={() => openComposer(null)}
              onWatchAll={handleWatchAll}
              onOpenLive={openLive}
              onReviewDay={() => setRitual('evening')}
              onPlanTomorrow={() => session && pickDay(nextTradingDay(session))}
              onTrySample={enterSampleMode}
            />
          )
          const monthCalendarPopover = (
            <MonthCalendar
              month={shownMonth}
              data={monthState.data?.month === shownMonth ? monthState.data : null}
              error={monthState.error}
              selected={session}
              onPick={pickDay}
              onMonth={setMonth}
              defaultMode={prefs?.defaultCalendarDots ?? 'process'}
            />
          )
          return (
            <main id="main-content" className="center" tabIndex={-1}>
              <DayGrid
                session={sampleDay?.session ?? session}
                day={activeDay}
                loading={!activeDay && (today.loading || day.loading)}
                error={!sampleMode && (viewingToday ? today.error : day.error)}
                zoom={zoom}
                onZoom={setZoom}
                symbol={filter}
                symbols={symbols}
                onSymbol={onFilter}
                selectedId={selected?.id ?? null}
                onSelect={(b, focus) => setSelected({ ...b, focus: focus ?? null, at: Date.now() })}
                onShift={(d) => { if (sampleMode) exitSampleMode(); pickDay(d) }}
                onPickHour={activeDay?.calendar && (sampleMode || session >= (activeDay?.today ?? '')) ? (m) => openComposer(m) : null}
                preview={preview}
                ghostBlock={hoveredIdea}
                pulseEventId={pulseEventId}
                dragItem={dragItem}
                onDragItem={setDragItem}
                onDropIdea={handleDropIdea}
                onRescheduleBlock={handleRescheduleBlock}
                leftAction={leftRailCollapsed && !isMobile ? (
                  <button type="button" className="nav-arrow rail-toggle-btn" aria-label="Expand sidebar" title="Show sidebar" onClick={() => toggleLeftRail(false)}>»</button>
                ) : null}
                calendarPopover={useSlideOverAi ? monthCalendarPopover : null}
                ideasCount={ideasCount}
                onScheduleNew={() => openComposer(null)}
                onOpenIdeas={() => switchRailTab('ideas')}
                onTrySample={enterSampleMode}
                canTrySample={canTrySample}
                banner={nextStrip}
                headAction={activeDay?.calendar && (sampleMode || session >= (activeDay?.today ?? '')) && (
                  <span className="head-actions">
                    <button type="button" className="btn primary small new-idea" aria-expanded={composing} onClick={() => openComposer(null)}>+ Schedule trade</button>
                  </span>
                )}
                budget={<BudgetBar day={activeDay} onWrapUp={() => setRitual('evening')} />}
                ritual={activeDay?.calendar && ritual === 'morning' ? <MorningCheckIn key={`m${session}`} day={activeDay} onClose={closeRitual} onChanged={reloadAll} />
                  : activeDay?.calendar && ritual === 'evening' ? <CloseOutRitual key={`e${session}`} day={activeDay} onClose={closeRitual} onChanged={reloadAll} onSelect={setSelected} />
                    : null}
              />
            </main>
          )
        })()}
        {view === 'live' && (
          <main id="main-content" className="center" tabIndex={-1}>
            <LiveView
              day={activeDay}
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
        {view === 'portfolio' && (
          <main id="main-content" className="center" tabIndex={-1}>
            <PortfolioView
              selectedTradeId={portfolioSelection?.id ?? null}
              selectedPositionId={selectedBrokerPosition?.id ?? null}
              onSelectTrade={(item) => {
                setSelectedBrokerPosition(null)
                setPortfolioSelection(item)
                if (item?.symbol) setUrl({ ticker: item.symbol })
              }}
              onSelectPosition={(pos) => {
                setPortfolioSelection(null)
                setSelectedBrokerPosition(pos)
                if (pos?.symbol) setUrl({ ticker: pos.symbol })
              }}
              onOpenLive={openLive}
              onBrokerRefresh={() => actions.brokerRefresh()}
              onClearSelection={closeDetails}
              revision={portfolioRevision}
            />
          </main>
        )}
        {view === 'explore' && (
          <main id="main-content" className="center" tabIndex={-1}>
            <ExploreView
              selectedDatasetId={url.dataset ?? null}
              onSelectDataset={(datasetId) => setUrl({ dataset: datasetId || null })}
            />
          </main>
        )}
        {view === 'news' && (
          <main id="main-content" className="center wide" tabIndex={-1}>
            <NewsView day={activeDay} ticker={ticker} symbols={symbols} onTicker={setTicker} onOpenLive={openLive}
              onTriage={({ symbol, eventId, headline }) => { if (useSlideOverAi) setAiOpen(true); setAiRequest({ id: Date.now(), message: `Triage this headline for ${symbol}: “${headline}”`, action: 'news', selectedId: eventId }) }} />
          </main>
        )}
        {view !== 'news' && view !== 'explore' && (view !== 'portfolio' || portfolioHasSelection) && (
          <aside ref={view === 'portfolio' ? portfolioAsideRef : undefined} className="right" aria-label="Trade details">
            <DetailsPanel
              selected={view === 'portfolio'
                ? (portfolioSelection
                  ? { id: `event:${portfolioSelection.id}`, kind: portfolioSelection.kind === 'closed' ? 'done' : 'in_trade', focus: portfolioSelection.kind === 'closed' ? 'review' : null }
                  : null)
                : selected}
              day={activeDay}
              today={sampleDay ?? today.data}
              ideas={activeIdeas}
              railTab={effectiveRailTab}
              onRailTab={switchRailTab}
              onClose={closeDetails}
              onSelect={setSelected}
              actions={actions}
              showChart={view !== 'live'}
              showReview={view !== 'live'}
              onOpenLive={view === 'schedule' || view === 'portfolio' ? openLive : null}
              onOpenSchedule={openScheduleTrade}
              portfolioMode={view === 'portfolio'}
              selectedBrokerPosition={view === 'portfolio' ? selectedBrokerPosition : null}
              tradeDetail={tradeDetailState.id === portfolioSelection?.id ? tradeDetailState.data : null}
              tradeDetailLoading={tradeDetailState.id === portfolioSelection?.id && tradeDetailState.loading}
              tradeDetailError={tradeDetailState.id === portfolioSelection?.id ? tradeDetailState.error : null}
              onHoverIdea={setHoveredIdea}
              draggingId={dragItem?.id ?? null}
              onDragItem={setDragItem}
              onAddIdea={() => openComposer({ mode: 'idea' })}
              onEditIdea={(opts) => openComposer(opts)}
              onQuickSchedulePrediction={quickSchedulePrediction}
              onQuickPromoteCard={quickPromoteCard}
              onQuickScheduleDraft={quickScheduleDraft}
              onDuplicate={handleDuplicate}
              onReviewWeek={handleReviewWeek}
              onPickSession={(targetSession, eventId) => {
                if (sampleMode) exitSampleMode()
                if (targetSession && targetSession !== session) pickDay(targetSession)
                if (eventId) setSelectedRaw({ id: `event:${eventId}`, kind: 'planned', at: Date.now() })
              }}
            />
          </aside>
        )}
      </div>
      {useSlideOverAi && (
        <div className={`ai-drawer-shell${aiOpen ? ' open' : ''}${aiExpanded ? ' wide' : ''}`} aria-hidden={!aiOpen && !aiExpanded}>
          <PartnerPanel
            onAttention={setPartnerAttention}
            onAction={handleDeskAction}
            selected={selected}
            activeTicker={filter !== 'ALL' ? filter : ticker}
            day={activeDay}
            session={session}
            expanded={aiExpanded}
            onToggleExpand={() => { setAiOpen(true); setAiExpanded((x) => !x) }}
            collapsed={false}
            onToggleCollapse={(c) => { if (c) setAiOpen(false) }}
            preview={preview}
            onPreview={onPreview}
            onChanged={reloadAll}
            request={aiRequest}
          />
        </div>
      )}
      {paletteOpen && <CommandPalette session={session} onClose={() => setPaletteOpen(false)} onRun={runPaletteCommand} />}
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
            if (sampleMode) { notifySampleReadOnly(); return }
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
              const watching = meta?.watchOnSchedule !== false
                ? await tryAutoWatch(r.event, r.current, body.session ?? session)
                : false
              setRailTabTouched(true)
              setRailTab('schedule')
              setSelected({ id: `event:${r.event.id}`, kind: watching ? 'watching' : 'planned', at: Date.now() })
              notifyScheduled(r.event, r.current, body.symbol, watching)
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
