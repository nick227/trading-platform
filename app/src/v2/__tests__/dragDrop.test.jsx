import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react'
import { snapMinutes, clampDragWindow, clampResizeWindow, formatDurationShort, yToCtMinutes, ctMinutesToSessionIso } from '../dragMath.js'
import { DayGrid } from '../DayGrid.jsx'
import { resetSessionCache } from '../../api/profileClient.js'
import App from '../../App.jsx'

const USER = { id: 'u1', email: 'owner@example.test', fullName: 'Owner' }
const SYMBOLS = ['SPY', 'NVDA']

function dayPayload(session = '2026-12-21', overrides = {}) {
  return {
    session,
    today: '2026-12-21',
    previousSession: '2026-12-18',
    now: '2026-12-21T15:15:00.000Z',
    marketOpen: true,
    calendar: { openAt: `${session}T14:30:00.000Z`, closeAt: `${session}T21:00:00.000Z`, earlyClose: false },
    feed: { overall: 'NO_FEED', symbols: SYMBOLS.map((symbol) => ({ symbol, state: 'NO_FEED', ageMs: null, lastPrice: null, lastObservedAt: null })) },
    plan: { published: false, predictions: [] },
    events: [],
    unscheduled: [],
    risk: {
      riskPerTradeCents: 10_000,
      dailyLossLimitCents: 25_000,
      maxTradesPerDay: 3,
      maxConsecutiveLosses: 2,
      autoFlattenAtCt: '14:55',
      closeOutMinutesBeforeClose: 5,
      realizedPnlCents: 0,
      lossBudgetLeftCents: 25_000,
      tradesTaken: 0,
      tradesLeft: 3,
      consecutiveLosses: 0,
      locked: false,
      lockReason: null,
      usingDefaults: true,
    },
    ...overrides,
  }
}

function monthPayload(month) {
  const days = Array.from({ length: 31 }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay()
    return { date, isSession: dow > 0 && dow < 6, earlyClose: false, isToday: date === '2026-12-21', isPast: date < '2026-12-21', ideas: 0, trades: 0, realizedPnlCents: null, locked: false }
  })
  return { month, today: '2026-12-21', days }
}

function mockApi({ day = {}, routes = {} } = {}) {
  globalThis.fetch = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input), 'http://localhost')
    const key = `${init.method ?? 'GET'} ${url.pathname}`
    const route = routes[key]
    if (route) {
      const [body, status = 200] = route(init.body ? JSON.parse(init.body) : null)
      return { ok: status < 400, status, statusText: '', json: async () => body }
    }
    const json = (body, status = 200) => ({ ok: status < 400, status, statusText: '', json: async () => body })
    if (url.pathname === '/api/auth/me') return json(USER)
    if (url.pathname === '/api/v2/day') return json({ data: dayPayload(url.searchParams.get('session') ?? '2026-12-21', day) })
    if (url.pathname === '/api/v2/month') return json({ data: monthPayload(url.searchParams.get('month')) })
    if (url.pathname === '/api/v2/alerts') return json({ data: { alerts: [], now: '2026-12-21T15:15:00.000Z' } })
    if (url.pathname === '/api/v2/ai/usage') return json({ data: { enabled: false, model: 'gpt-5.4-mini', budgetCents: 2500, spentCents: 0 } })
    if (url.pathname === '/api/v2/settings') return json({ data: { preferences: { displayTimezone: 'America/Chicago', soundEnabled: false, browserNotifications: false } } })
    return json({ data: {} })
  })
}

describe('dragMath helpers', () => {
  it('snaps minutes to 15-minute increments', () => {
    expect(snapMinutes(607)).toBe(600)
    expect(snapMinutes(608)).toBe(615)
    expect(snapMinutes(630)).toBe(630)
  })

  it('clamps windows inside session open, close-out, and today minEndMin', () => {
    expect(clampDragWindow({ startMin: 480, durationMin: 60, sessionStartMin: 510, closeOutMin: 895 })).toEqual({ start: 510, end: 570 })
    expect(clampDragWindow({ startMin: 870, durationMin: 60, sessionStartMin: 510, closeOutMin: 895 })).toEqual({ start: 835, end: 895 })
    expect(clampDragWindow({ startMin: 510, durationMin: 60, sessionStartMin: 510, closeOutMin: 895, minEndMin: 580 })).toEqual({ start: 525, end: 585 })
    expect(clampDragWindow({ startMin: 600, durationMin: 5, sessionStartMin: 510, closeOutMin: 895 })).toEqual({ start: 600, end: 615 })
  })

  it('converts Y coordinates and handles EST/EDT session timestamps', () => {
    expect(yToCtMinutes({ clientY: 180, containerTop: 0, ppm: 2, gridStartMin: 420 })).toBe(510)
    expect(ctMinutesToSessionIso('2026-12-21', 600)).toBe('2026-12-21T16:00:00.000Z') // EST: 10 AM CT
    expect(ctMinutesToSessionIso('2026-07-15', 600)).toBe('2026-07-15T15:00:00.000Z') // EDT: 10 AM CT
  })

  it('formats durations and clamps top/bottom resize handles inside session bounds', () => {
    expect(formatDurationShort(15)).toBe('15m')
    expect(formatDurationShort(45)).toBe('45m')
    expect(formatDurationShort(60)).toBe('1h')
    expect(formatDurationShort(90)).toBe('1h 30m')
    expect(formatDurationShort(135)).toBe('2h 15m')

    // Bottom edge extends/shortens and respects minDuration, closeOutMin, minEndMin
    expect(clampResizeWindow({ edge: 'end', targetMin: 697, origStart: 600, origEnd: 660 })).toEqual({ start: 600, end: 690 })
    expect(clampResizeWindow({ edge: 'end', targetMin: 605, origStart: 600, origEnd: 660 })).toEqual({ start: 600, end: 615 })
    expect(clampResizeWindow({ edge: 'end', targetMin: 950, origStart: 600, origEnd: 660, closeOutMin: 895 })).toEqual({ start: 600, end: 895 })
    expect(clampResizeWindow({ edge: 'end', targetMin: 615, origStart: 600, origEnd: 660, minEndMin: 635 })).toEqual({ start: 600, end: 645 })

    // Top edge moves earlier/later and respects sessionStartMin & minDuration
    expect(clampResizeWindow({ edge: 'start', targetMin: 562, origStart: 600, origEnd: 660 })).toEqual({ start: 555, end: 660 })
    expect(clampResizeWindow({ edge: 'start', targetMin: 480, origStart: 600, origEnd: 660, sessionStartMin: 510 })).toEqual({ start: 510, end: 660 })
    expect(clampResizeWindow({ edge: 'start', targetMin: 655, origStart: 600, origEnd: 660 })).toEqual({ start: 645, end: 660 })
  })
})

describe('DayGrid drag-and-drop', () => {
  beforeEach(() => {
    setDisplayZone('America/Chicago')
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-21T15:15:00.000Z') })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('makes planned blocks draggable, keeps watching blocks non-draggable, and previews/drops onto hour slots', () => {
    const plannedEv = {
      id: 'e-plan',
      symbol: 'NVDA',
      kind: 'trade',
      state: 'planned',
      current: { entryPrice: '140', stopPrice: '138', goalPrice: '144', sizedQty: 50, windowStartAt: '2026-12-21T15:30:00.000Z', windowEndAt: '2026-12-21T16:30:00.000Z' },
    }
    const watchEv = {
      id: 'e-watch',
      symbol: 'SPY',
      kind: 'trade',
      state: 'watching',
      current: { entryPrice: '600', stopPrice: '599', goalPrice: '602', sizedQty: 100, windowStartAt: '2026-12-21T16:00:00.000Z', windowEndAt: '2026-12-21T17:00:00.000Z' },
    }
    const onRescheduleBlock = vi.fn()
    const onDragItem = vi.fn()
    const day = dayPayload('2026-12-21', { events: [plannedEv, watchEv] })
    const { rerender } = render(
      <DayGrid
        session="2026-12-21"
        day={day}
        loading={false}
        error={null}
        zoom="hour"
        symbol="ALL"
        selectedId={null}
        onSelect={() => {}}
        onShift={() => {}}
        onPickHour={() => {}}
        dragItem={null}
        onDragItem={onDragItem}
        onRescheduleBlock={onRescheduleBlock}
      />,
    )
    const nvdaBtn = screen.getByRole('button', { name: /NVDA · Buy @ \$140\.00/ })
    const spyBtn = screen.getByRole('button', { name: /SPY · Buy @ \$600\.00/ })
    expect(nvdaBtn).toHaveAttribute('draggable', 'true')
    expect(spyBtn).toHaveAttribute('draggable', 'false')

    fireEvent.dragStart(nvdaBtn)
    expect(onDragItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'event:e-plan', kind: 'reschedule_event', symbol: 'NVDA' }))

    rerender(
      <DayGrid
        session="2026-12-21"
        day={day}
        loading={false}
        error={null}
        zoom="hour"
        symbol="ALL"
        selectedId={null}
        onSelect={() => {}}
        onShift={() => {}}
        onPickHour={() => {}}
        dragItem={{ id: 'event:e-plan', kind: 'reschedule_event', event: plannedEv, symbol: 'NVDA', durationMin: 60, origStart: 570, origEnd: 630 }}
        onDragItem={onDragItem}
        onRescheduleBlock={onRescheduleBlock}
      />,
    )
    const slot11 = screen.getByRole('button', { name: 'Schedule trade at 11 AM' })
    fireEvent.dragOver(slot11)
    expect(screen.getByText('Drop · NVDA')).toBeInTheDocument()
    fireEvent.drop(slot11)
    expect(onRescheduleBlock).toHaveBeenCalledWith(plannedEv, {
      startMin: 660,
      endMin: 720,
      windowStartAt: '2026-12-21T17:00:00.000Z',
      windowEndAt: '2026-12-21T18:00:00.000Z',
    })
  })
})

describe('CalendarApp drag-and-drop scheduling', () => {
  beforeEach(() => {
    resetSessionCache()
    setDisplayZone('America/Chicago')
    window.history.replaceState(null, '', '/')
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-21T15:15:00.000Z') })
  })
  afterEach(() => {
    resetSessionCache()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('drags a morning setup onto 10 AM, calls POST /v2/events with dropped window, and shows Undo toast', async () => {
    const IDEA = {
      id: 'p1',
      symbol: 'SPY',
      setupId: 'pd_reclaim',
      setupVersion: 'v1',
      source: 'backfill',
      windowStartAt: '2026-12-21T15:20:00.000Z',
      windowEndAt: '2026-12-21T16:20:00.000Z',
      rules: { entry: 600, stop: 599, goal: 602 },
    }
    const postBodies = []
    let event = null
    mockApi({
      routes: {
        'GET /api/v2/day': () => [{ data: dayPayload('2026-12-21', { plan: { published: true, predictions: [IDEA] }, events: event ? [event] : [] }) }],
        'POST /api/v2/events': (b) => {
          postBodies.push(b)
          const v = { id: 'v1', version: 1, author: 'user', entryPrice: '600', stopPrice: '599', goalPrice: '602', sizedQty: 100, windowStartAt: b.windowStartAt, windowEndAt: b.windowEndAt }
          event = { id: 'e1', kind: 'trade', symbol: 'SPY', state: 'planned', predictionId: 'p1', current: v }
          return [{ data: { event, current: v } }]
        },
      },
    })
    render(<App />)
    const details = await screen.findByRole('region', { name: 'Details' })
    fireEvent.click(await within(details).findByRole('tab', { name: /Ideas \(1\)/ }))
    const card = within(details).getByText('Entry $600.00 · Stop $599.00 · Target $602.00').closest('li')
    expect(card).toHaveAttribute('draggable', 'true')
    fireEvent.dragStart(card)
    const slot10 = screen.getByRole('button', { name: 'Schedule trade at 10 AM' })
    fireEvent.drop(slot10)
    await waitFor(() => expect(postBodies).toEqual([{
      predictionId: 'p1',
      session: '2026-12-21',
      windowStartAt: '2026-12-21T16:00:00.000Z',
      windowEndAt: '2026-12-21T17:00:00.000Z',
    }]))
    expect(await screen.findByText('WATCHING · SPY')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
  })

  it('drags an incomplete personal idea onto 10 AM and opens composer pre-filled with 10:00–11:00', async () => {
    const draft = { id: 'd1', session: '2026-12-21', symbol: 'NVDA', kind: 'trade', state: 'unscheduled', title: 'Watch pullback', thesis: null, current: { entryPrice: null, stopPrice: null, goalPrice: null } }
    mockApi({ day: { unscheduled: [draft] } })
    render(<App />)
    const details = await screen.findByRole('region', { name: 'Details' })
    fireEvent.click(await within(details).findByRole('tab', { name: /Ideas \(1\)/ }))
    const card = within(details).getByText('Levels not set yet').closest('li')
    fireEvent.dragStart(card)
    fireEvent.drop(screen.getByRole('button', { name: 'Schedule trade at 10 AM' }))
    const dialog = await screen.findByRole('dialog', { name: /Edit & schedule · NVDA/ })
    expect(within(dialog).getByLabelText('From')).toHaveValue('10:00')
    expect(within(dialog).getByLabelText('To')).toHaveValue('11:00')
  })

  it('drags a planned block onto 11 AM, reschedules it, and Undo restores the original window', async () => {
    let ver = { id: 'v1', version: 1, author: 'user', entryPrice: '140', stopPrice: '138', goalPrice: '144', sizedQty: 50, windowStartAt: '2026-12-21T15:30:00.000Z', windowEndAt: '2026-12-21T16:30:00.000Z' }
    const edits = []
    mockApi({
      routes: {
        'GET /api/v2/day': () => [{ data: dayPayload('2026-12-21', { events: [{ id: 'e9', kind: 'trade', symbol: 'NVDA', state: 'planned', current: ver }] }) }],
        'POST /api/v2/events/e9/versions': (b) => {
          edits.push(b)
          ver = { ...ver, version: ver.version + 1, windowStartAt: b.windowStartAt, windowEndAt: b.windowEndAt }
          return [{ data: { event: { id: 'e9', symbol: 'NVDA', state: 'planned' }, current: ver } }]
        },
      },
    })
    render(<App />)
    const block = await screen.findByRole('button', { name: /NVDA · Buy @ \$140\.00/ })
    fireEvent.dragStart(block)
    fireEvent.drop(screen.getByRole('button', { name: 'Schedule trade at 11 AM' }))
    await waitFor(() => expect(edits[0]).toEqual({
      windowStartAt: '2026-12-21T17:00:00.000Z',
      windowEndAt: '2026-12-21T18:00:00.000Z',
    }))
    expect(await screen.findByText('RESCHEDULED · NVDA')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(edits[1]).toEqual({
      windowStartAt: '2026-12-21T15:30:00.000Z',
      windowEndAt: '2026-12-21T16:30:00.000Z',
    }))
  })

  it('supports drag-to-resize preview, Escape cancel, and keyboard Arrow resize on planned blocks', () => {
    const plannedEv = {
      id: 'e-rz',
      symbol: 'NVDA',
      kind: 'trade',
      state: 'planned',
      current: { entryPrice: '140', stopPrice: '138', goalPrice: '144', sizedQty: 50, windowStartAt: '2026-12-21T15:30:00.000Z', windowEndAt: '2026-12-21T16:30:00.000Z' },
    }
    const watchEv = {
      id: 'e-watch-rz',
      symbol: 'SPY',
      kind: 'trade',
      state: 'watching',
      current: { entryPrice: '600', stopPrice: '599', goalPrice: '602', sizedQty: 100, windowStartAt: '2026-12-21T16:00:00.000Z', windowEndAt: '2026-12-21T17:00:00.000Z' },
    }
    const onRescheduleBlock = vi.fn()
    const day = dayPayload('2026-12-21', { events: [plannedEv, watchEv] })
    const { container } = render(
      <DayGrid
        session="2026-12-21"
        day={day}
        loading={false}
        error={null}
        zoom="hour"
        symbol="ALL"
        selectedId={null}
        onSelect={() => {}}
        onShift={() => {}}
        onPickHour={() => {}}
        onRescheduleBlock={onRescheduleBlock}
      />,
    )

    const startHandle = screen.getByRole('button', { name: 'Resize start time for NVDA' })
    const endHandle = screen.getByRole('button', { name: 'Resize end time for NVDA' })
    expect(screen.queryByRole('button', { name: 'Resize end time for SPY' })).toBeNull()
    expect(screen.getByRole('button', { name: /SPY · Buy @ \$600\.00/ })).toHaveAttribute('title', 'Watching — pause in Inspector to move or resize')

    // Keyboard ±15m resize
    fireEvent.keyDown(endHandle, { key: 'ArrowDown' })
    expect(onRescheduleBlock).toHaveBeenLastCalledWith(plannedEv, expect.objectContaining({
      windowStartAt: '2026-12-21T15:30:00.000Z',
      windowEndAt: '2026-12-21T16:45:00.000Z',
      action: 'resize',
    }))
    fireEvent.keyDown(startHandle, { key: 'ArrowUp' })
    expect(onRescheduleBlock).toHaveBeenLastCalledWith(plannedEv, expect.objectContaining({
      windowStartAt: '2026-12-21T15:15:00.000Z',
      windowEndAt: '2026-12-21T16:30:00.000Z',
      action: 'resize',
    }))

    // Mock lane geometry for pointer drag (hour zoom ppm = 1.8, GRID_START_MIN = 420)
    const lane = container.querySelector('.lane-area')
    vi.spyOn(lane, 'getBoundingClientRect').mockReturnValue({ top: 0, left: 0, width: 400, height: 972, bottom: 972, right: 400 })
    onRescheduleBlock.mockClear()

    // Drag to 11:00 AM CT (660 min -> y = (660 - 420) * 1.8 = 432) and Escape cancels
    fireEvent.pointerDown(endHandle, { clientY: 378 })
    fireEvent.pointerMove(window, { clientY: 432 })
    expect(screen.getByText('Resize · NVDA')).toBeInTheDocument()
    expect(screen.getByText(/1h 30m/)).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByText('Resize · NVDA')).toBeNull()
    expect(onRescheduleBlock).not.toHaveBeenCalled()

    // Drag to 11:00 AM CT and release commits
    fireEvent.pointerDown(endHandle, { clientY: 378 })
    fireEvent.pointerMove(window, { clientY: 432 })
    fireEvent.pointerUp(window, { clientY: 432 })
    expect(onRescheduleBlock).toHaveBeenCalledWith(plannedEv, expect.objectContaining({
      windowStartAt: '2026-12-21T15:30:00.000Z',
      windowEndAt: '2026-12-21T17:00:00.000Z',
      action: 'resize',
    }))
  })

  it('resizes a planned block in App, shows RESIZED toast with duration, and Undo restores window', async () => {
    let ver = { id: 'v1', version: 1, author: 'user', entryPrice: '140', stopPrice: '138', goalPrice: '144', sizedQty: 50, windowStartAt: '2026-12-21T15:30:00.000Z', windowEndAt: '2026-12-21T16:30:00.000Z' }
    const edits = []
    mockApi({
      routes: {
        'GET /api/v2/day': () => [{ data: dayPayload('2026-12-21', { events: [{ id: 'e9', kind: 'trade', symbol: 'NVDA', state: 'planned', current: ver }] }) }],
        'POST /api/v2/events/e9/versions': (b) => {
          edits.push(b)
          ver = { ...ver, version: ver.version + 1, windowStartAt: b.windowStartAt, windowEndAt: b.windowEndAt }
          return [{ data: { event: { id: 'e9', symbol: 'NVDA', state: 'planned' }, current: ver } }]
        },
      },
    })
    render(<App />)
    const endHandle = await screen.findByRole('button', { name: 'Resize end time for NVDA' })
    fireEvent.keyDown(endHandle, { key: 'ArrowDown' })
    await waitFor(() => expect(edits[0]).toEqual({
      windowStartAt: '2026-12-21T15:30:00.000Z',
      windowEndAt: '2026-12-21T16:45:00.000Z',
    }))
    expect(await screen.findByText('RESIZED · NVDA')).toBeInTheDocument()
    expect(screen.getByText(/1h 15m/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(edits[1]).toEqual({
      windowStartAt: '2026-12-21T15:30:00.000Z',
      windowEndAt: '2026-12-21T16:30:00.000Z',
    }))
  })
})
