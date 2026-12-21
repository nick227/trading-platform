import { useMemo, useState } from 'react'
import { usePolling } from './api.js'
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

  const symbols = useMemo(() => today.data?.feed.symbols.map((s) => s.symbol) ?? [], [today.data])

  function pickDay(date) {
    setPicked(date === todaySession ? null : date)
    setSelected(null)
    setMonth(date.slice(0, 7))
  }

  return (
    <div className="app">
      <TopBar today={today.data} error={today.error} zoom={zoom} onZoom={setZoom} symbol={symbol} symbols={symbols} onSymbol={setSymbol} />
      <div className="columns">
        <aside className="left">
          <MonthCalendar month={shownMonth} data={monthState.data?.month === shownMonth ? monthState.data : null}
            error={monthState.error} selected={session} onPick={pickDay} onMonth={setMonth} />
          <AskAiPanel day={today.data} />
        </aside>
        <main className="center">
          <DayGrid session={session} day={dayData} loading={!dayData && (today.loading || day.loading)}
            error={viewingToday ? today.error : day.error} zoom={zoom} symbol={symbol}
            selectedId={selected?.id ?? null} onSelect={setSelected}
            onShift={(d) => pickDay(d)} />
        </main>
        <aside className="right">
          <DetailsPanel selected={selected} day={dayData} today={today.data} onClose={() => setSelected(null)} />
        </aside>
      </div>
    </div>
  )
}
