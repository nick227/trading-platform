import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import SchedulePage, { shiftMonth, monthTitle } from '../SchedulePage'
import * as api from '../communityApi'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const blank = { fills: 0, decisions: 0, riskHolds: 0, research: 0 }
const day = (date, extra = {}) => ({ date, isToday: false, isFuture: false, tradingDay: true, earlyClose: false, activity: blank, items: [], scheduled: [], ...extra })
const calendar = (over = {}) => ({
  month: '2026-11', today: '2026-11-24', timezone: 'America/New_York', schedulerOn: true,
  programs: { aiBots: 1, ruleBots: 1, pausedBots: 0, researchAgents: 1, importedSchedules: 0, activeMonitors: 0, pendingProposals: 0 },
  gates: { scheduleImport: { available: false }, publicConversation: { available: false } },
  days: [
    day('2026-11-01', { tradingDay: false }),
    day('2026-11-23', { activity: { fills: 1, decisions: 0, riskHolds: 0, research: 0 }, items: [{ kind: 'fill', at: '2026-11-23T15:00:00Z', label: 'Bought 2 SPY', botName: 'My Rule' }] }),
    day('2026-11-24', { isToday: true, scheduled: [{ kind: 'research', time: '18:30', label: 'Post-close research cycle', botName: 'My AI' }] })
  ],
  ...over
})
const renderPage = () => render(<MemoryRouter><SchedulePage /></MemoryRouter>)

describe('SchedulePage', () => {
  beforeEach(() => {
    vi.spyOn(api, 'loadOwnedSchedules').mockResolvedValue({ installations: [] })
  })
  afterEach(() => cleanup())

  it('shows recorded and scheduled activity for the selected day and keeps imports gated', async () => {
    vi.spyOn(api, 'loadCommunityCalendar').mockResolvedValue(calendar())
    renderPage()
    await waitFor(() => expect(screen.getByTestId('schedule-page')).toBeInTheDocument())
    expect(await screen.findByText('November 2026')).toBeInTheDocument()
    // Today is selected by default and lists its scheduled run
    expect(screen.getByTestId('cal-detail')).toHaveTextContent('18:30 ET')
    expect(screen.getByTestId('cal-detail')).toHaveTextContent('Post-close research cycle')
    fireEvent.click(screen.getByTestId('cal-day-2026-11-23'))
    expect(screen.getByTestId('cal-detail')).toHaveTextContent('Bought 2 SPY')
    expect(screen.getByTestId('cal-gate-note')).toHaveTextContent('does not ask the model again')
  })

  it('navigates months through the API', async () => {
    const spy = vi.spyOn(api, 'loadCommunityCalendar').mockResolvedValue(calendar())
    renderPage()
    await screen.findByText('November 2026')
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }))
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith('2026-12'))
  })

  it('shows the month when nothing is scheduled', async () => {
    vi.spyOn(api, 'loadCommunityCalendar').mockResolvedValue(calendar({ programs: { aiBots: 0, ruleBots: 0, pausedBots: 0, researchAgents: 0, importedSchedules: 0, activeMonitors: 0, pendingProposals: 0 } }))
    renderPage()
    expect(await screen.findByTestId('section-calendar')).toBeInTheDocument()
    expect(screen.getByText('November 2026')).toBeInTheDocument()
  })

  it('pauses an imported schedule and opens completed research', async () => {
    vi.spyOn(api, 'loadCommunityCalendar').mockResolvedValue(calendar({
      days: [day('2026-11-24', {
        isToday: true,
        activity: { fills: 0, decisions: 0, riskHolds: 0, research: 1 },
        items: [{ kind: 'research', at: '2026-11-24T23:30:00Z', label: 'Research completed: Review margins', sessionId: 'sess_1', agentName: 'Ada' }]
      })]
    }))
    vi.spyOn(api, 'loadOwnedSchedules').mockResolvedValue({
      installations: [{ id: 'inst_1', title: 'Weekly review', status: 'active', revision: 2, customized: false }]
    })
    const update = vi.spyOn(api, 'updateOwnedSchedule').mockResolvedValue({ id: 'inst_1', status: 'paused', revision: 3 })
    vi.spyOn(api, 'loadCompletedResearch').mockResolvedValue({
      summary: 'Margins held.',
      conclusions: [{ claim: 'Diesel costs fell', assessment: 'supported' }],
      hypothesisRevisions: [],
      outcomes: []
    })
    renderPage()
    await screen.findByTestId('imported-schedules')
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith('inst_1', { expectedRevision: 2, status: 'paused' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open research' }))
    expect(await screen.findByTestId('completed-research')).toHaveTextContent('Diesel costs fell')
  })

  it('month helpers', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(monthTitle('2026-11')).toBe('November 2026')
  })
})
