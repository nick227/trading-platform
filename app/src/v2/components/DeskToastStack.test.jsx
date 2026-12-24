import { useEffect } from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DeskToastStack } from './DeskToastStack.jsx'
import { LiveActivityPill } from './LiveActivityPill.jsx'
import { TopBar } from '../TopBar.jsx'
import {
  SOUND_MUTED_KEY,
  __resetDeskAudioForTests,
} from '../utils/deskAudio.js'
import {
  buildAlertId,
  buildFillSyncedToast,
  deriveDeskConditions,
  useDeskToasts,
} from '../utils/deskNotifications.js'
import { ShellAuthCtx } from '../../shell/shellAuthContext.js'

const MOCK_OSC_SPY = vi.fn()

function installMockAudio() {
  class MockAudioContext {
    constructor() {
      this.state = 'running'
      this.currentTime = 0
      this.destination = {}
    }

    resume() {
      return Promise.resolve()
    }

    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: {
          value: 0,
          setValueAtTime: (hz) => {
            osc.frequency.value = hz
          },
        },
        connect: vi.fn(),
        start: () => MOCK_OSC_SPY(osc.frequency.value),
        stop: vi.fn(),
      }
      return osc
    }

    createGain() {
      return {
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      }
    }
  }
  window.AudioContext = MockAudioContext
}

function ToastHarness({ dayData, soundEnabled = true, isMobile = false }) {
  const { toasts, reconcileConditions, dismissToast } = useDeskToasts({ soundEnabled })
  const { conditionToasts, liveActivities } = deriveDeskConditions(dayData)

  // Reconcile on every render driven by test prop updates.
  const key = JSON.stringify(conditionToasts.map((t) => `${t.id}|${t.body}`))
  return (
    <div>
      <ReconcileEffect depKey={key} items={conditionToasts} reconcile={reconcileConditions} />
      <LiveActivityPill items={liveActivities} onSelect={() => {}} />
      <DeskToastStack toasts={toasts} onDismiss={dismissToast} isMobile={isMobile} />
    </div>
  )
}

function ReconcileEffect({ depKey, items, reconcile }) {
  useEffect(() => {
    reconcile(items)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depKey])
  return null
}

describe('DeskToastStack & LiveActivityPill', () => {
  let originalAudioContext

  beforeEach(() => {
    originalAudioContext = window.AudioContext
    MOCK_OSC_SPY.mockClear()
    window.localStorage.clear()
    __resetDeskAudioForTests()
    installMockAudio()
    vi.useFakeTimers()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    __resetDeskAudioForTests()
    window.AudioContext = originalAudioContext
    vi.restoreAllMocks()
  })

  it('auto-dismisses info toasts after 6s, pauses on hover, and keeps urgent/warning sticky', () => {
    const onDismiss = vi.fn()
    const toasts = [
      {
        id: buildAlertId('missing_stop', 'NVDA', 'pos1'),
        eventType: 'missing_stop',
        severity: 'urgent',
        accent: 'danger',
        sticky: true,
        title: 'MISSING STOP · NVDA',
        body: '100 sh LONG has no protective stop (94s).',
      },
      {
        id: buildAlertId('short_not_tracked', 'AMD', 'ev1'),
        eventType: 'short_not_tracked',
        severity: 'warning',
        accent: 'amber',
        sticky: true,
        title: 'SHORT · NOT TRACKED',
        body: 'AMD sell with no open position. Daily loss lock cannot see short P&L.',
      },
      {
        id: buildAlertId('fill_synced', 'NVDA', 'f1'),
        eventType: 'fill_synced',
        severity: 'info',
        accent: 'green',
        sticky: false,
        title: 'FILL SYNCED · NVDA',
        body: 'BUY 50 @ $138.42 imported from Alpaca Paper.',
      },
    ]

    render(<DeskToastStack toasts={toasts} onDismiss={onDismiss} isMobile={false} />)

    const infoCard = screen.getByText('FILL SYNCED · NVDA').closest('[data-toast-id]')
    expect(infoCard).toBeInTheDocument()

    // Advance 3s, then hover to pause.
    act(() => { vi.advanceTimersByTime(3000) })
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.mouseEnter(infoCard)

    // Advance 10s while hovered — must remain paused.
    act(() => { vi.advanceTimersByTime(10000) })
    expect(onDismiss).not.toHaveBeenCalled()

    // Leave hover — remaining ~3s elapses and dismisses ONLY the info toast.
    fireEvent.mouseLeave(infoCard)
    act(() => { vi.advanceTimersByTime(2999) })
    expect(onDismiss).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenCalledWith('fill_synced:NVDA:f1')
  })

  it('deduplicates active toasts by id so polling never re-chimes, keeps the pill after dismiss, and clears on resolution', () => {
    const staleDay = {
      session: '2026-12-22',
      now: '2026-12-22T15:01:34Z',
      marketOpen: true,
      feed: { overall: 'STALE', hardFault: true, symbols: [{ symbol: 'SPY', state: 'STALE', ageMs: 14_000 }] },
      events: [],
      broker: { connected: true, positions: [] },
    }

    const { rerender } = render(<ToastHarness dayData={staleDay} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Prices are delayed')
    expect(screen.getByRole('alert')).toHaveTextContent('Live prices have not updated for 14 sec, so the desk has paused watching your trades until they return.')
    expect(screen.getByRole('region', { name: 'Live activity' })).toHaveTextContent('Prices delayed · 14 sec')
    // Urgent double-beep played ONCE (880 Hz + 660 Hz).
    expect(MOCK_OSC_SPY).toHaveBeenCalledTimes(2)

    // Subsequent poll ticks with updated age — updates text, MUST NOT re-chime.
    const nextPoll = { ...staleDay, now: '2026-12-22T15:01:49Z', feed: { ...staleDay.feed, symbols: [{ symbol: 'SPY', state: 'STALE', ageMs: 29_000 }] } }
    rerender(<ToastHarness dayData={nextPoll} />)
    expect(screen.getByRole('alert')).toHaveTextContent('29 sec')
    expect(screen.getByRole('region', { name: 'Live activity' })).toHaveTextContent('Prices delayed · 29 sec')
    expect(MOCK_OSC_SPY).toHaveBeenCalledTimes(2)

    // Dismissing banner removes toast but Live Activity pill MUST persist.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Live activity' })).toHaveTextContent('Prices delayed · 29 sec')

    // Next poll resolves it — pill disappears cleanly.
    rerender(<ToastHarness dayData={{ ...nextPoll, feed: { overall: 'LIVE', symbols: [] } }} />)
    expect(screen.queryByRole('region', { name: 'Live activity' })).not.toBeInTheDocument()
  })

  it('a missing stop and the daily loss lock show a pill but no toast: the warning is the Partner feed card', () => {
    const unprotectedDay = {
      session: '2026-12-22',
      now: '2026-12-22T15:01:34Z',
      marketOpen: true,
      feed: { overall: 'LIVE', symbols: [] },
      events: [],
      risk: { locked: true, lockReason: 'daily_loss', dailyLossLimitCents: 25000 },
      broker: {
        connected: true,
        positions: [{
          id: 'pos_nvda_2',
          symbol: 'NVDA',
          qty: -50,
          short: true,
          protection: 'none',
          bannerDue: true,
          unprotectedSince: '2026-12-22T15:00:00Z',
          mentalStopAt: null,
        }],
      },
    }

    const { conditionToasts } = deriveDeskConditions(unprotectedDay)
    expect(conditionToasts.map((t) => t.eventType)).not.toContain('missing_stop')
    expect(conditionToasts.map((t) => t.eventType)).not.toContain('loss_lock_trip')
    const { rerender } = render(<ToastHarness dayData={unprotectedDay} />)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(MOCK_OSC_SPY).not.toHaveBeenCalled()
    expect(screen.getByRole('region', { name: 'Live activity' })).toHaveTextContent('NVDA has no stop · 1 min')

    const coveredDay = {
      ...unprotectedDay,
      risk: { locked: false },
      broker: { connected: true, positions: [{ ...unprotectedDay.broker.positions[0], protection: 'protected', bannerDue: false }] },
    }
    rerender(<ToastHarness dayData={coveredDay} />)
    expect(screen.queryByRole('region', { name: 'Live activity' })).not.toBeInTheDocument()
  })

  it('supports mobile swipe-to-dismiss on info/warning and resists swipe on urgent with snap-back', () => {
    const onDismiss = vi.fn()
    const toasts = [
      {
        id: 'missing_stop:NVDA:p1',
        eventType: 'missing_stop',
        severity: 'urgent',
        accent: 'danger',
        sticky: true,
        title: 'MISSING STOP · NVDA',
        body: '100 sh LONG has no protective stop (94s).',
        actions: [{ label: 'Open NVDA', kind: 'open_symbol', symbol: 'NVDA', primary: true }],
      },
      {
        id: 'short_not_tracked:AMD:e1',
        eventType: 'short_not_tracked',
        severity: 'warning',
        accent: 'amber',
        sticky: true,
        title: 'SHORT · NOT TRACKED',
        body: 'AMD sell with no open position.',
        actions: [{ label: 'Open AMD', kind: 'open_symbol', symbol: 'AMD', primary: true }],
      },
      {
        id: 'fill_synced:SPY:f1',
        eventType: 'fill_synced',
        severity: 'info',
        accent: 'green',
        sticky: false,
        title: 'FILL SYNCED · SPY',
        body: 'BUY 10 @ $600.10 imported from Alpaca Paper.',
      },
      {
        id: 'shadow_intent:TSLA:s1',
        eventType: 'shadow_intent',
        severity: 'info',
        accent: 'steel',
        sticky: false,
        title: 'SHADOW · NOT SENT',
        body: 'TSLA BUY 5 @ $240.00 logged.',
      },
    ]

    const { container } = render(<DeskToastStack toasts={toasts} onDismiss={onDismiss} isMobile />)
    expect(container.querySelector('.desk-toast-stack')).toHaveAttribute('data-mobile', 'true')

    // Mobile stack shows top 2 expanded, 3rd peeking, and "+2 more" pill.
    expect(container.querySelector('[data-peek="true"]')).toBeInTheDocument()
    const morePill = screen.getByRole('button', { name: '+2 more' })
    expect(morePill).toBeInTheDocument()

    // Tap-to-expand reveals quick actions on mobile.
    const urgentCard = screen.getByRole('alert')
    expect(within(urgentCard).queryByRole('button', { name: 'Open NVDA' })).not.toBeInTheDocument()
    fireEvent.click(within(urgentCard).getByText('MISSING STOP · NVDA').closest('button'))
    expect(within(urgentCard).getByRole('button', { name: 'Open NVDA' })).toBeInTheDocument()

    // Swipe right on URGENT — must resist and NEVER dismiss.
    fireEvent.touchStart(urgentCard, { touches: [{ clientX: 0 }] })
    fireEvent.touchMove(urgentCard, { touches: [{ clientX: 160 }] })
    fireEvent.touchEnd(urgentCard, { changedTouches: [{ clientX: 160 }] })
    expect(onDismiss).not.toHaveBeenCalled()
    expect(urgentCard).toHaveAttribute('data-swipe-resisted', 'true')

    // Swipe right on WARNING — must dismiss.
    const warnCard = screen.getByText('SHORT · NOT TRACKED').closest('[data-toast-id]')
    fireEvent.touchStart(warnCard, { touches: [{ clientX: 0 }] })
    fireEvent.touchMove(warnCard, { touches: [{ clientX: 140 }] })
    fireEvent.touchEnd(warnCard, { changedTouches: [{ clientX: 140 }] })
    expect(onDismiss).toHaveBeenCalledWith('short_not_tracked:AMD:e1')

    // Clicking "+2 more" expands the full stack.
    fireEvent.click(morePill)
    expect(screen.getByRole('button', { name: 'Show less' })).toBeInTheDocument()
  })

  it('collapses multiple partial fills in the same poll into one fill toast with weighted average', () => {
    const toast = buildFillSyncedToast([
      { id: 'f3', symbol: 'NVDA', side: 'buy', qty: 20, price: 138.30, eventId: 'e1' },
      { id: 'f1', symbol: 'NVDA', side: 'buy', qty: 10, price: 138.50, eventId: 'e1' },
      { id: 'f2', symbol: 'NVDA', side: 'buy', qty: 20, price: 138.50, eventId: 'e1' },
    ])
    expect(toast).toMatchObject({
      id: 'fill_synced:NVDA:f1+f2+f3',
      severity: 'info',
      accent: 'green',
      sticky: false,
      title: 'NVDA fills recorded',
      body: '3 fills for 50 shares of NVDA at an average price of $138.42 were recorded from Alpaca Paper.',
    })
  })

  it('renders delayed-price and not-sent LiveActivityPill states and fires onSelect', () => {
    const { liveActivities } = deriveDeskConditions({
      session: '2026-12-22',
      marketOpen: true,
      feed: { overall: 'STALE', symbols: [{ symbol: 'SPY', state: 'STALE', ageMs: 14_000 }] },
      broker: { connected: true, positions: [], shadowOrders: [{ id: 's1', symbol: 'NVDA', side: 'buy', qty: 10, limitPrice: 138 }] },
      events: [],
    })
    const onSelect = vi.fn()
    render(<LiveActivityPill items={liveActivities} onSelect={onSelect} />)

    const feedPill = screen.getByRole('button', { name: /Prices delayed.*14 sec/ })
    const shadowPill = screen.getByRole('button', { name: /1 order not sent/ })
    expect(feedPill).toHaveAttribute('data-accent', 'amber')
    expect(shadowPill).toHaveAttribute('data-accent', 'steel')

    fireEvent.click(feedPill)
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ eventType: 'feed_degraded' }))
  })

  it('persists TopBar sound toggle to localStorage (cadencedesk:soundMuted)', () => {
    const authValue = { user: { id: 'u1', email: 'desk@example.test' }, logout: vi.fn() }
    render(
      <MemoryRouter>
        <ShellAuthCtx.Provider value={authValue}>
          <TopBar today={null} symbols={['SPY']} onSymbol={() => {}} />
        </ShellAuthCtx.Provider>
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: /Alerts/ }))
    const toggle = screen.getByRole('button', { name: 'Mute desk alert sounds' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(toggle)
    expect(window.localStorage.getItem(SOUND_MUTED_KEY)).toBe('true')
    expect(screen.getByRole('button', { name: 'Unmute desk alert sounds' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'Unmute desk alert sounds' }))
    expect(window.localStorage.getItem(SOUND_MUTED_KEY)).toBe('false')
  })
})

describe('Partner toggle attention dot', () => {
  it('shows a quiet dot with a spoken count only while Partner is closed', () => {
    const authValue = { user: { id: 'u1', email: 'desk@example.test' }, logout: vi.fn() }
    const ui = (props) => (
      <MemoryRouter>
        <ShellAuthCtx.Provider value={authValue}>
          <TopBar today={null} symbols={['SPY']} onSymbol={() => {}} onToggleAi={() => {}} {...props} />
        </ShellAuthCtx.Provider>
      </MemoryRouter>
    )
    const { rerender, container } = render(ui({ aiOpen: false, aiAttention: 2 }))
    expect(screen.getByRole('button', { name: 'Partner, 2 items need your attention' })).toBeInTheDocument()
    expect(container.querySelector('.ai-toggle-dot')).not.toBeNull()
    rerender(ui({ aiOpen: true, aiAttention: 2 }))
    expect(screen.getByRole('button', { name: 'Partner' })).toBeInTheDocument()
    expect(container.querySelector('.ai-toggle-dot')).toBeNull()
    rerender(ui({ aiOpen: false, aiAttention: 0 }))
    expect(screen.getByRole('button', { name: 'Partner' })).toBeInTheDocument()
  })
})
