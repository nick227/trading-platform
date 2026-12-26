import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Outlet, useNavigate } from 'react-router-dom'
import { usePolling, getV2, postV2, delV2, putV2 } from './api.js'
import { PlanTradeModal } from './PlanTradeModal.jsx'
import { ctTime, longDate, nextTradingDay } from './format.js'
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
import { PortfolioDetail } from './PortfolioDetail.jsx'
import { LiveView } from './LiveView.jsx'
import { NewsView } from './NewsView.jsx'
import { PortfolioView } from './PortfolioView.jsx'
// Explore (research datasets, charts, imports) is its own screen: loaded when first opened, not with the desk.
const ExploreView = lazy(() => import('./ExploreView.jsx').then((m) => ({ default: m.ExploreView })))
import { useUrlState } from './urlState.js'
import { activeTradeSymbols, focusBlockFor, symbolOf } from './live.js'
import { DayReview } from './DayReview.jsx'
import { TradeScreen } from './TradeScreen.jsx'
import { AddItemModal, ItemScreen } from './PersonalItems.jsx'
import { TodayBrief } from './TodayBrief.jsx'
import { DayList, DaySummary } from './DayList.jsx'
import { pickSuggestions } from '../../../server/src/v2/suggestions.js'

/** Keyboard shortcuts never fire while the user is typing in a field. */

const FEED_POLL_MS = 5_000 // while the market is open: live prices and alerts
const IDLE_POLL_MS = 60_000 // closed market, weekends and holidays
// Another day than today: a past day only changes through the person's own actions (which reload it); a later day
// changes when its plan arrives, the evening before.
const LATER_DAY_POLL_MS = 5 * 60_000
const MONTH_POLL_MS = 5 * 60_000
const LEFT_RAIL_STORAGE_KEY = 'cadencedesk:leftRailCollapsed'
const RIGHT_RAIL_STORAGE_KEY = 'cadencedesk:rightRailCollapsed'

// The desk shell: Schedule · Live · News share one day, one selection, one active ticker (all in the URL) and one
// Partner panel that stays docked — and mounted — whichever view is showing.
export function CalendarApp() {
  const navigate = useNavigate()
  const [url, setUrl] = useUrlState()
  const view = url.view
  const [marketOpen, setMarketOpen] = useState(true)
  const today = usePolling('/v2/day', {}, marketOpen ? FEED_POLL_MS : IDLE_POLL_MS)
  useEffect(() => { if (today.data) setMarketOpen(Boolean(today.data.marketOpen)) }, [today.data])
  const settings = usePolling('/v2/settings', {}, 0)
  const prefs = settings.data?.preferences
  // Display only: every clock label reads the zone at render time; session math never does.
  setDisplayZone(prefs?.displayTimezone ?? 'America/Chicago')
  const todaySession = today.data?.today ?? null
  // On a weekend or holiday the desk opens on the next trading day, with one line saying so.
  const todayClosed = Boolean(today.data && !today.data.calendar)
  // The selected day survives a trip through Settings (its links carry no ?day): remember the desk's last one.
  const [stickyDay, setStickyDay] = useState(url.day)
  useEffect(() => { if (view !== 'settings') setStickyDay(url.day) }, [view, url.day])
  const shownDay = view === 'settings' ? stickyDay : url.day
  const picked = shownDay && shownDay !== todaySession ? shownDay : null
  const session = picked ?? (todayClosed ? nextTradingDay(todaySession) : todaySession)
  const viewingToday = session != null && session === todaySession
  const day = usePolling(session && !viewingToday ? '/v2/day' : null, { session }, session && todaySession && session > todaySession ? LATER_DAY_POLL_MS : 0)
  const dayData = viewingToday ? today.data : (session ? day.data : null)
  const activeDay = dayData
  const [month, setMonth] = useState(null)
  const shownMonth = month ?? session?.slice(0, 7) ?? null
  const monthState = usePolling(shownMonth ? '/v2/month' : null, { month: shownMonth }, MONTH_POLL_MS)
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
  // Partner is always a slide-over (Morning Plan, 2026-12-26): the left rail is the month, the right rail is the day.
  const useSlideOverAi = true
  // One workspace (Morning Plan): the month and the day's summary on the left, the contextual rail on the right, on
  // every view. Each rail collapses only when the user asks, and the choice is remembered.
  const showLeft = !leftRailCollapsed && !isMobile
  const [rightRailCollapsed, setRightRailCollapsed] = useState(() => {
    try { return window.localStorage?.getItem(RIGHT_RAIL_STORAGE_KEY) === '1' } catch { return false }
  })
  // Phones stack the columns: the rail follows the centre only where it holds the day or a selection.
  const showRight = isMobile ? ['schedule', 'live', 'portfolio'].includes(view) : !rightRailCollapsed
  const toggleRightRail = useCallback((nextCollapsed) => {
    setRightRailCollapsed(nextCollapsed)
    try { window.localStorage?.setItem(RIGHT_RAIL_STORAGE_KEY, nextCollapsed ? '1' : '0') } catch { /* ignore */ }
  }, [])
  const [aiExpanded, setAiExpanded] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const toggleLeftRail = useCallback((nextCollapsed) => {
    setLeftRailCollapsed(nextCollapsed)
    try { window.localStorage?.setItem(LEFT_RAIL_STORAGE_KEY, nextCollapsed ? '1' : '0') } catch { /* ignore */ }
  }, [])
  const [preview, setPreview] = useState(null)
  // A message another view hands to Ask AI (News "Triage in Ask AI"). The panel sends it; it never expands.
  const [aiRequest, setAiRequest] = useState(null)
  const [paletteOpen, setPaletteOpen] = useState(false) // Ctrl/Cmd + K
  const [partnerAttention, setPartnerAttention] = useState(0) // open action items in the Partner feed
  const [composer, setComposer] = useState(null) // null | { mode?, startMin?, kind?, prediction?, card?, event?, targetSession?, focusLevels? }
  const composing = composer != null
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
  const [addMenuOpen, setAddMenuOpen] = useState(false)
  const [itemModal, setItemModal] = useState(null) // 'alert' | 'reminder'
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
  const reloadAll = () => {
    setPortfolioRevision((n) => n + 1)
    return Promise.all([today.reload(), day.reload(), monthState.reload()])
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
    live: marketOpen,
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
    async practice(eventId, on) {
      await postV2(`/v2/events/${eventId}/practice`, { on })
      await reloadAll()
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
    async submitPaperOrder(eventId, planVersion) {
      const r = await postV2('/v2/execution/one-click', { planId: eventId, planVersion })
      await reloadAll()
      return r
    },
    async cancelPaperOrder(brokerOrderId) {
      const r = await postV2('/v2/execution/paper/cancel', { brokerOrderId })
      await reloadAll()
      return r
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
  const defaultActiveTicker = activeTradeSymbols(activeDay)[0]?.symbol ?? symbols[0] ?? null
  const ticker = url.ticker ?? symbolOf(selected, activeDay) ?? defaultActiveTicker
  // Today's suggestions (cockpit lift): the user's "trades suggested per day", picked from the published plan.
  const suggestionCount = activeDay?.risk?.maxTradesPerDay ?? 3
  const { picks: suggestions, more: moreSetups } = useMemo(() => (
    activeDay?.calendar && activeDay.session >= activeDay.today
      ? pickSuggestions(activeDay, { count: suggestionCount, now: activeDay.now, hours: activeDay.hours ?? 'all' })
      : { picks: [], more: [] }
  ), [activeDay, suggestionCount])
  // The Trade screen's subject: a suggestion or one of the user's trades.
  const tradeItem = useMemo(() => {
    const id = selected?.id ?? ''
    if (id.startsWith('suggestion:')) {
      const p = (activeDay?.plan?.predictions ?? []).find((x) => `suggestion:${x.id}` === id)
      return p ? { kind: 'suggestion', prediction: p } : null
    }
    if (id.startsWith('event:')) {
      const e = (activeDay?.events ?? []).find((x) => `event:${x.id}` === id)
      if (e && (e.kind === 'reminder' || e.kind === 'alert')) return { kind: 'item', event: e }
      return e && e.kind === 'trade' ? { kind: 'event', event: e } : null
    }
    return null
  }, [selected?.id, activeDay])
  async function setSuggestionCount(n) {
    await putV2('/v2/settings/risk', { maxTradesPerDay: n })
    await Promise.all([reloadAll(), settings.reload()])
  }
  async function addSuggestion(p, { riskCents, practice = false } = {}) {
    const r = await postV2('/v2/events', { predictionId: p.id, ...(riskCents ? { riskCents } : {}), ...(practice ? { practice: true } : {}) })
    await reloadAll()
    if (practice) { if (r?.event?.id) setSelectedRaw({ id: `event:${r.event.id}`, kind: 'watching', at: Date.now() }); return }
    const watching = await tryAutoWatch(r?.event, r?.current)
    if (r?.event?.id) setSelectedRaw({ id: `event:${r.event.id}`, kind: watching ? 'watching' : 'planned', at: Date.now() })
    notifyScheduled(r?.event, r?.current, p.symbol, watching)
  }

  // Selecting a card about one stock makes that stock the active ticker everywhere.
  function setSelected(next) {
    if (next && typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
      lastSelectedTriggerRef.current = document.activeElement
    }
    setSelectedRaw(next)
    const sym = typeof next === 'function' ? null : (symbolOf(next, activeDay) ?? next?.prediction?.symbol ?? null)
    if (sym) setUrl({ ticker: sym })
  }
  function setView(v) {
    setUrl({ view: v, day: shownDay ?? null }, { push: true })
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
    // From Settings, picking a day opens it on the schedule; every other view keeps its centre and follows the day.
    setUrl({ day: date === todaySession ? null : date, ...(view === 'settings' ? { view: 'schedule' } : {}) }, { push: view === 'settings' })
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
      actions.setState(action.eventId, 'skipped', 'other').then(() => {
        dismissAnyToast(`scheduled:${action.eventId}`)
        setSelectedRaw(null)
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

  // "Add to schedule" promises to watch and alert. That holds for a later day (planning Monday from the weekend)
  // and for a Morning Breakout before its levels exist: the server decides (it refuses moving prices, a closed
  // window or a plan without prices), and the alert loop only fires inside the window, on live prices.
  async function tryAutoWatch(event, current) {
    if (!event?.id || event.kind !== 'trade') return false
    if (!current?.windowEndAt) return false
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
      } else if (payload.kind === 'idea_draft' && payload.event?.id) {
        r = await actions.schedule(payload.event.id, { windowStartAt, windowEndAt })
      }
      if (r?.event?.id) {
        const watching = await tryAutoWatch(r.event, r.current)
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
    if (useSlideOverAi) setAiOpen(false)
    if (action.type === 'route') { navigate(action.to); return undefined }
    if (action.type !== 'client') return undefined
    if (action.handler === 'open_composer') {
      setView('schedule')
      openComposer(null)
    } else if (action.handler === 'open_ideas') {
      setView('schedule')
      setSelectedRaw(null)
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

  return (
    <div className={`app view-${view}${view === 'portfolio' && portfolioHasSelection ? ' has-detail' : ''}${aiExpanded ? ' ai-wide' : ''}${showLeft ? '' : ' left-collapsed'}${showRight ? '' : ' right-collapsed'}${view === 'schedule' && tradeItem ? ' has-trade' : ''}`} data-theme="dark">
      <a href="#main-content" className="cd-skip-link">Skip to content</a>
      <div className="topbar-wrap">
        <TopBar
          today={today.data}
          error={today.error}
          view={view}
          onView={setView}
          alertsError={alertsError}
          alertHistory={alertHistory}
          unreadAlerts={unreadAlerts}
          onOpenAlerts={clearUnread}
          onSelectAlert={openAlert}
          onBrokerRefresh={() => actions.brokerRefresh().catch(() => {})}
          aiOpen={false}
          onToggleAi={null}
          aiAttention={partnerAttention}
          onExpandRail={null}
        />
        {view === 'schedule' && today.data?.broker?.schwab?.needsAccountSelection && (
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
        {!isMobile && (showLeft ? (
          <aside className="left" aria-label="Calendar">
            <MonthCalendar
              month={shownMonth}
              data={monthState.data?.month === shownMonth ? monthState.data : null}
              error={monthState.error}
              selected={session}
              onPick={pickDay}
              onMonth={setMonth}
              defaultMode={prefs?.defaultCalendarDots ?? 'process'}
              headerAction={(
                <button type="button" className="rail-toggle-btn" aria-label="Collapse calendar" title="Collapse calendar" onClick={() => toggleLeftRail(true)}>«</button>
              )}
            />
            <DaySummary
              day={activeDay}
              picks={suggestions}
              suggestionCount={suggestionCount}
              onSuggestionCount={(n) => { setSuggestionCount(n).catch(() => {}) }}
              onReviewDay={() => { setSelectedRaw(null); setView('schedule'); setRitual('evening') }}
            />
          </aside>
        ) : (
          <div className="rail-edge rail-edge-left">
            <button type="button" className="rail-toggle-btn" aria-label="Show calendar" title="Show calendar" onClick={() => toggleLeftRail(false)}>»</button>
          </div>
        ))}
        {view === 'schedule' && (() => {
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
          const canPlan = Boolean(activeDay?.calendar && session >= (activeDay?.today ?? ''))
          const closedNote = !picked && todayClosed && session
            ? <div className="notice day-note" role="status">The market is closed today. Showing {longDate(session)}.</div>
            : null
          return (
            <main id="main-content" className="center" tabIndex={-1}>
              {ritual === 'evening' && activeDay ? (
                <DayReview key={`review:${session}`} day={activeDay} onClose={closeRitual} onChanged={reloadAll}
                  onOpenTrade={(id) => { setRitual(null); setSelected({ id: `event:${id}`, kind: 'done', at: Date.now() }) }} />
              ) : (
              <DayGrid
                session={session}
                day={activeDay}
                loading={!activeDay && (today.loading || day.loading)}
                error={viewingToday ? today.error : day.error}
                zoom={zoom}
                onZoom={setZoom}
                symbol={filter}
                symbols={symbols}
                onSymbol={onFilter}
                selectedId={selected?.id ?? null}
                onSelect={(b, focus) => setSelected({ ...b, focus: focus ?? null, at: Date.now() })}
                onShift={(d) => pickDay(d)}
                onPickHour={canPlan ? (m) => openComposer(m) : null}
                preview={preview}
                ghostBlock={hoveredIdea}
                pulseEventId={pulseEventId}
                dragItem={dragItem}
                onDragItem={setDragItem}
                onDropIdea={handleDropIdea}
                onRescheduleBlock={handleRescheduleBlock}
                suggestions={suggestions}
                calendarPopover={showLeft ? null : monthCalendarPopover}
                banner={activeDay ? <TodayBrief day={activeDay} closedToday={Boolean(closedNote)} /> : closedNote}
                headAction={canPlan && (
                  <span className="head-actions">
                    <span className="add-menu-wrap" onBlur={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) setAddMenuOpen(false) }}>
                      <button type="button" className="btn outline small new-idea" aria-haspopup="menu" aria-expanded={addMenuOpen} onClick={() => setAddMenuOpen((o) => !o)}>+ Add</button>
                      {addMenuOpen && (
                        <span className="add-menu" role="menu" onKeyDown={(ev) => { if (ev.key === 'Escape') setAddMenuOpen(false) }}>
                          <button type="button" role="menuitem" onClick={() => { setAddMenuOpen(false); openComposer(null) }}>Trade plan<small>Your own buy price, stop and target</small></button>
                          <button type="button" role="menuitem" onClick={() => { setAddMenuOpen(false); setItemModal('alert') }}>Price alert<small>Tell me when a stock reaches a price</small></button>
                          <button type="button" role="menuitem" onClick={() => { setAddMenuOpen(false); setItemModal('reminder') }}>Reminder<small>Remind me at a time</small></button>
                        </span>
                      )}
                    </span>
                  </span>
                )}
              />
              )}
            </main>
          )
        })()}
        {view === 'live' && (
          <main id="main-content" className="center" tabIndex={-1}>
            <div className="center-back"><button type="button" className="btn ghost small" onClick={() => setView('schedule')}>← Schedule</button><span className="muted small">Chart</span></div>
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
            <Suspense fallback={<p className="muted pad">Loading…</p>}>
              <ExploreView
                selectedDatasetId={url.dataset ?? null}
                onSelectDataset={(datasetId) => setUrl({ dataset: datasetId || null })}
              />
            </Suspense>
          </main>
        )}
        {view === 'news' && (
          <main id="main-content" className="center" tabIndex={-1}>
            <div className="center-back"><button type="button" className="btn ghost small" onClick={() => setView('schedule')}>← Schedule</button><span className="muted small">Headlines</span></div>
            <NewsView day={activeDay} ticker={ticker} symbols={symbols} onTicker={setTicker} onOpenLive={openLive}
              onTriage={({ symbol, eventId, headline }) => { if (useSlideOverAi) setAiOpen(true); setAiRequest({ id: Date.now(), message: `Triage this headline for ${symbol}: “${headline}”`, action: 'news', selectedId: eventId }) }} />
          </main>
        )}
        {view === 'settings' ? (
          <main id="main-content" className="center" tabIndex={-1}>
            <Outlet />
          </main>
        ) : <Outlet /> /* the desk routes' guards; they render nothing once onboarded */}
        {showRight ? (() => {
          // One right rail on every view: the same place and width, its content following the selection.
          const tradeHere = tradeItem && (view === 'schedule' || view === 'live')
          const portfolioHere = view === 'portfolio' && portfolioHasSelection
          const label = tradeHere ? (tradeItem.kind === 'item' ? 'Selected item' : 'Selected trade') : portfolioHere ? 'Trade details' : 'Daily planning'
          return (
            <aside ref={portfolioHere ? portfolioAsideRef : undefined} className="right" aria-label={label}>
              {!isMobile && (
                <button type="button" className="rail-toggle-btn rail-collapse-right" aria-label="Collapse side panel" title="Collapse side panel" onClick={() => toggleRightRail(true)}>»</button>
              )}
              {tradeHere && tradeItem.kind === 'item' ? (
                <ItemScreen key={selected?.id} event={tradeItem.event} day={activeDay} symbols={symbols} onClose={closeDetails} onChanged={reloadAll} />
              ) : tradeHere ? (
                <TradeScreen
                  key={`${selected?.id}:${selected?.at ?? ''}`}
                  onOpenLive={view === 'schedule' ? openLive : null}
                  onOpenNews={(s) => { setTicker(s); setView('news') }}
                  focus={selected?.focus ?? null}
                  item={tradeItem}
                  day={activeDay}
                  actions={actions}
                  compact
                  onClose={closeDetails}
                  onAdded={addSuggestion}
                  onAsk={() => { setAiOpen(true); setAiRequest({ id: Date.now(), message: `Tell me about this ${tradeItem.prediction?.symbol ?? tradeItem.event?.symbol} trade.`, action: 'chat', selectedId: selected?.id }) }}
                />
              ) : portfolioHere ? (
                <PortfolioDetail
                  position={selectedBrokerPosition}
                  detail={tradeDetailState.id === portfolioSelection?.id ? tradeDetailState.data : null}
                  loading={tradeDetailState.id === portfolioSelection?.id && tradeDetailState.loading}
                  error={tradeDetailState.id === portfolioSelection?.id ? tradeDetailState.error : null}
                  day={activeDay}
                  actions={actions}
                  onClose={closeDetails}
                  onOpenLive={openLive}
                />
              ) : (
                <DayList
                  day={activeDay}
                  agenda={isMobile && view === 'schedule'}
                  summary={isMobile}
                  onReviewDay={() => { setSelectedRaw(null); setView('schedule'); setRitual('evening') }}
                  picks={suggestions}
                  more={moreSetups}
                  suggestionCount={suggestionCount}
                  onSuggestionCount={(n) => { setSuggestionCount(n).catch(() => {}) }}
                  selectedId={selected?.id ?? null}
                  onOpenDraft={(e) => openComposer({ kind: 'draft', event: e, focusLevels: true })}
                  onSelect={(r) => {
                    if (view !== 'schedule' && view !== 'live') setView('schedule')
                    setSelected(r.prediction
                      ? { id: r.id, kind: 'suggestion', symbol: r.symbol, prediction: r.prediction, at: Date.now() }
                      : { id: r.id, kind: r.event.state, symbol: r.symbol, at: Date.now() })
                  }}
                />
              )}
            </aside>
          )
        })() : !isMobile && (
          <div className="rail-edge rail-edge-right">
            <button type="button" className="rail-toggle-btn" aria-label="Show side panel" title="Show side panel" onClick={() => toggleRightRail(false)}>«</button>
          </div>
        )}
      </div>
      {/* Partner floats over the workspace on every view: one instance, so the conversation survives navigation. */}
      {!aiOpen && (
        <button type="button" className="partner-launcher" aria-label={partnerAttention ? `Open Partner, ${partnerAttention} to look at` : 'Open Partner'}
          aria-expanded={false} onClick={() => setAiOpen(true)}>
          <span aria-hidden="true">Partner</span>
          {partnerAttention > 0 && <span className="partner-launcher-badge tabular-nums" aria-hidden="true">{partnerAttention}</span>}
        </button>
      )}
      {useSlideOverAi && (
        <div className={`ai-drawer-shell${aiOpen ? ' open' : ''}${aiExpanded ? ' wide' : ''}`} aria-hidden={!aiOpen && !aiExpanded}>
          <PartnerPanel
            signal={partnerSignal}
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
      {itemModal && dayData && (
        <AddItemModal mode={itemModal} day={dayData} symbols={symbols} defaultSymbol={filter !== 'ALL' ? filter : ticker}
          onClose={() => setItemModal(null)} onCreated={reloadAll} />
      )}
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
                ? await tryAutoWatch(r.event, r.current)
                : false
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
          }}
        />
      )}
      <DeskToastStack toasts={combinedToasts} onDismiss={dismissAnyToast} onAction={handleToastAction} />
    </div>
  )
}
