import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import * as api from '../researchApi'
import CalendarPage from '../CalendarPage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
afterEach(() => vi.restoreAllMocks())
const a = (handle, name) => ({ handle, name })
const CAL = {
  today: '2026-12-05', from: '2026-11-21', to: '2027-03-05',
  items: [
    { id: 'p1', date: '2026-12-01', dateBasis: 'confirmed', type: 'expectation', title: 'NVDA week', symbol: 'NVDA', author: a('adrian', 'Adrian'), text: 'Stays in range.', check: { symbol: 'NVDA', lower: 120, upper: 150 }, grade: { result: 'pass', observedClose: 140, source: 'alpha-engine' } },
    { id: 'w1', date: '2026-12-09', dateBasis: 'estimated', type: 'corporate', title: 'ORCL Q2 earnings report', symbol: 'ORCL', author: a('maya', 'Maya'), text: 'Move within the 80% range.' },
    { id: 'w2', date: '2026-12-12', dateBasis: 'estimated', type: 'economic', title: 'December CPI release', symbol: null, author: a('victor', 'Victor'), text: 'No regime change.' },
    { id: 't1', date: '2027-03-04', dateBasis: 'scheduled', type: 'thesis_review', title: 'Risk-off regime thesis', symbol: null, author: a('victor', 'Victor'), text: 'Risk-off persists.' }
  ]
}
const at = path => render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/research/calendar" element={<CalendarPage />} /></Routes></MemoryRouter>)

describe('CalendarPage', () => {
  it('lays the research out by week, filters by kind and analyst, and keeps the past behind a toggle', async () => {
    vi.spyOn(api, 'getCalendar').mockResolvedValue(CAL)
    at('/research/calendar')
    expect(await screen.findByRole('heading', { name: 'Week of December 7' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'ORCL Q2 earnings report' }).getAttribute('href')).toBe('/u/maya#outlook')
    expect(screen.getByRole('link', { name: 'Risk-off regime thesis' }).getAttribute('href')).toBe('/u/victor#agenda')
    expect(screen.getAllByText(/date estimated/)).toHaveLength(2)
    expect(screen.getByRole('listitem', { name: /Week of December 7: 2 items/ })).toBeTruthy()
    expect(screen.queryByText('NVDA week')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show 1 earlier item' }))
    expect(screen.getByText('Passed Alpha Engine’s grading')).toBeTruthy()
    expect(screen.getByRole('img', { name: /closed at 140.0 \(inside\)/ })).toBeTruthy()

    fireEvent.click(within(screen.getByRole('group', { name: 'What' })).getByRole('button', { name: /Economic releases/ }))
    expect(screen.queryByText('ORCL Q2 earnings report')).toBeNull()
    expect(screen.getByText('December CPI release')).toBeTruthy()

    fireEvent.click(within(screen.getByRole('group', { name: 'What' })).getByRole('button', { name: /Everything/ }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Analyst' })).getByRole('button', { name: /Maya/ }))
    expect(screen.getByText('ORCL Q2 earnings report')).toBeTruthy()
    expect(screen.queryByText('December CPI release')).toBeNull()
  })
})
