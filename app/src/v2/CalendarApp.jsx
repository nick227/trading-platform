import { useEffect, useMemo, useState } from 'react'
import { usePolling, postV2 } from './api.js'
import { useAlerts, AlertToasts, askNotificationPermission } from './alerts.jsx'
import { TopBar } from './TopBar.jsx'
import { MonthCalendar } from './MonthCalendar.jsx'
import { AskAiPanel } from './AskAiPanel.jsx'
import { DayGrid } from './DayGrid.jsx'
import { DetailsPanel } from './DetailsPanel.jsx'

const FEED_POLL_MS = 5_000
const DAY_POLL_MS = 30_000

export function CalendarApp() {
  const today = usePolling('/v2/day', {}, FEED_POLL_MS)
  const todaySession = today.data?.today ?? null
  const [picked, setPicked] = useState(null)
  const session = picked ?? todaySession
  const viewingToday = session != null && session === todaySession
  const day = usePolling(session && !viewingToday ? '/v2/day' : null, { session }, DAY_POLL_MS)
  const dayData = viewingToday ? today.data : (session ? day.data : null)
  const [month, setMonth] = useState(null)
  const shownMonth = month ?? session?.slice(0, 7) ?? null
  const monthState = usePolling(shownMonth ? '/v2/month' : null, { month: shownMonth }, 60_000)
  const [zoom, setZoom] = useState('hour')
  const [symbol, setSymbol] = useState('ALL')
  const [selected, setSelected] = useState(null)
  // Ask AI: docked by default; only the user widens it (button, Ctrl/Cmd+Shift+A). Alerts never expand it.
  const [aiExpanded, setAiExpanded] = useState(false)
  const [preview, setPreview] = useState(null)
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'A' || e.key === 'a')) { e.preventDefault(); setAiExpanded((x) => !x) }
      else if (e.key === 'Escape') setAiExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const reloadAll = () => Promise.all([today.reload(), day.reload(), monthState.reload()])
  const { toasts, dismiss } = useAlerts({ onAlert: () => { today.reload() } })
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
      if (state === 'watching') askNotificationPermission()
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
    async checkIn(eventId, answer) {
      await postV2(`/v2/events/${eventId}/check-in`, { answer })
      await reloadAll()
    },
  }

  const symbols = useMemo(() => today.data?.feed.symbols.map((s) => s.symbol) ?? [], [today.data])

  function pickDay(date) {
    setPicked(date === todaySession ? null : date)
    setSelected(null)
    setMonth(date.slice(0, 7))
  }

  return (
    <div className={`app${aiExpanded ? ' ai-wide' : ''}`}>
      <TopBar today={today.data} error={today.error} zoom={zoom} onZoom={setZoom} symbol={symbol} symbols={symbols} onSymbol={setSymbol} />
      <div className="columns">
        <aside className="left">
          <MonthCalendar month={shownMonth} data={monthState.data?.month === shownMonth ? monthState.data : null}
            error={monthState.error} selected={session} onPick={pickDay} onMonth={setMonth} />
          <AskAiPanel selected={selected} day={dayData} session={session} expanded={aiExpanded} onToggleExpand={() => setAiExpanded((x) => !x)}
            preview={preview} onPreview={setPreview} onChanged={reloadAll} />
        </aside>
        <main className="center">
          <DayGrid session={session} day={dayData} loading={!dayData && (today.loading || day.loading)}
            error={viewingToday ? today.error : day.error} zoom={zoom} symbol={symbol}
            selectedId={selected?.id ?? null} onSelect={(b, focus) => setSelected({ ...b, focus: focus ?? null, at: Date.now() })}
            onShift={(d) => pickDay(d)} preview={preview} />
        </main>
        <aside className="right">
          <DetailsPanel selected={selected} day={dayData} today={today.data} onClose={() => setSelected(null)} onSelect={setSelected} actions={actions} />
        </aside>
      </div>
      <AlertToasts toasts={toasts} onDismiss={dismiss} />
    </div>
  )
}
