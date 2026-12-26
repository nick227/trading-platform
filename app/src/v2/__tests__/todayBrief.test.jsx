// Today's brief: at most a few lines, each labelled and sourced; nothing it can't source; no forecasts.
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { todayBrief } from '../dayPlan.js'
import { TodayBrief } from '../TodayBrief.jsx'

const CAL = { openAt: '2026-12-28T14:30:00Z', closeAt: '2026-12-28T21:00:00Z' }
const base = { session: '2026-12-28', today: '2026-12-28', now: '2026-12-28T13:00:00Z', calendar: CAL, macro: { covered: true, items: [] }, events: [], earnings: null }
const pred = (symbol, setupId, frozenAt = '2026-12-24T21:20:00Z', evidence = { verdict: 'no_edge' }) => ({ id: `${symbol}-${setupId}`, symbol, setupId, frozenAt, evidence })

describe('todayBrief', () => {
  it('a quiet day with a published plan: events line and plan line, each sourced', () => {
    const lines = todayBrief({ ...base, plan: { published: true, predictions: [pred('SPY', 'orb'), pred('QQQ', 'orb'), pred('SPY', 'pd_reclaim')] } })
    expect(lines.map((l) => l.key)).toEqual(['events', 'plan'])
    expect(lines[0]).toMatchObject({ label: 'Scheduled', text: 'No scheduled releases or earnings for your stocks today.' })
    expect(lines[1]).toMatchObject({ label: 'Practice · no proven edge', source: 'Alpha Engine day plan' })
    // Published on an earlier day: the date is stated, never implied to be this morning.
    expect(lines[1].text).toBe('Alpha Engine published 3 conditional setups for SPY and QQQ on Thu Dec 24 at 3:20 PM CT. Each waits for its condition.')
    for (const l of lines) expect(l.source).toBeTruthy()
  })

  it('a release day names the release, its time and its source', () => {
    const lines = todayBrief({ ...base, macro: { covered: true, items: [{ id: 'cpi', date: '2026-12-28', label: 'Inflation report (CPI)', at: '2026-12-28T13:30:00Z', source: 'BLS' }] }, plan: { published: false, predictions: [] } })
    expect(lines[0]).toMatchObject({ text: 'Inflation report (CPI) at 7:30 AM CT.', source: 'BLS' })
    expect(lines[1]).toMatchObject({ label: 'Not published' })
    expect(lines[1].text).toMatch(/Your own plans, alerts and reminders work as usual/)
  })

  it('a half day says so; a closed today says what is shown; supported evidence is labelled only when it is', () => {
    const half = todayBrief({ ...base, calendar: { ...CAL, closeAt: '2026-12-28T18:00:00Z' }, plan: { published: true, predictions: [pred('SPY', 'orb', '2026-12-28T11:45:00Z', { verdict: 'validated' })] } }, { closedToday: true })
    expect(half.map((l) => l.key)).toEqual(['closed', 'session', 'events', 'plan'])
    expect(half[1].text).toBe('The market closes early, at 12:00 PM CT.')
    expect(half[3].label).toBe('Tested · supported')
    expect(half[3].text).toMatch(/at 5:45 AM CT\./) // same day: no date
  })

  it('never states a forecast or a price that is not on the schedule', () => {
    const text = todayBrief({ ...base, plan: { published: true, predictions: [pred('NVDA', 'orb')] } }).map((l) => l.text).join(' ')
    expect(text).not.toMatch(/\$\d|range|expect|will (rise|fall)/i)
  })
})

describe('<TodayBrief>', () => {
  it('a first-time user is told once what CadenceDesk does', () => {
    window.localStorage.removeItem('cd.briefIntroSeen')
    const { rerender } = render(<TodayBrief day={{ ...base, plan: { published: false, predictions: [] } }} />)
    expect(screen.getByText(/CadenceDesk plans your trading day and watches the market for you/)).toBeInTheDocument()
    rerender(<TodayBrief day={{ ...base, events: [{ id: 'e1', kind: 'trade' }], plan: { published: false, predictions: [] } }} />)
    expect(screen.queryByText(/CadenceDesk plans your trading day/)).toBeNull()
  })

  it('the intro shows on the first visit only, not on every empty day', () => {
    window.localStorage.removeItem('cd.briefIntroSeen')
    const empty = { ...base, plan: { published: false, predictions: [] } }
    const first = render(<TodayBrief day={empty} />)
    expect(screen.getByText(/CadenceDesk plans your trading day/)).toBeInTheDocument()
    first.unmount()
    render(<TodayBrief day={{ ...empty, session: '2026-12-22' }} />)
    expect(screen.queryByText(/CadenceDesk plans your trading day/)).toBeNull()
  })

  it('a past day is described in the past tense', () => {
    const past = { ...base, session: '2026-12-24', today: '2026-12-28', calendar: { ...CAL, openAt: '2026-12-24T14:30:00Z', closeAt: '2026-12-24T18:00:00Z' }, plan: { published: false, predictions: [] } }
    const texts = todayBrief(past).map((l) => l.text)
    expect(texts).toEqual(['The market closed early, at 12:00 PM CT.', 'No scheduled releases or earnings for your stocks that day.', 'Alpha Engine didn’t publish setups for this day.'])
  })
})
