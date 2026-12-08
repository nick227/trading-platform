import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AlphaEnginePage from '../AlphaEnginePage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))

import { get } from '../../../api/client'

const SESSIONS = {
  service: { state: 'ready', ready_at: '2026-12-07T20:10:00Z', initialization_seconds: 65, last_failed_start: null },
  latest_session: '2026-12-07', count: 1, next_before: '2026-12-04',
  sessions: [{ session: '2026-12-07', status: 'complete', reasons: [], duration_seconds: 180.6, run_days: 1, rechecks: 0,
    stages: { market_data: 'succeeded', discovery: 'succeeded', predictions: 'succeeded', ranges: 'succeeded', evaluation: 'succeeded' },
    headline: { range_forecasts: 278, outcomes_scored: 16 } }],
}
const DETAIL = {
  session: '2026-12-07', status: 'complete',
  stages: [{ stage: 'ranges', state: 'succeeded', duration_seconds: 3.2, attempts: 1, reason: null, failures: [] }],
  calculations: [{ output_id: 'price_range', title: 'Price ranges', status: 'production', stage: 'ranges', method: 'price_range/v2', processed_securities: 139, counts: { forecasts: 278 } }],
  run_days: [{ utc_day: '2026-12-07', kind: 'weekday', weekend: false, new_session: true }],
  freshness: { latest_market_session: '2026-12-07', is_latest: true, sessions_behind_market: 0 },
}
const SCHEDULE = {
  expectedSession: '2026-12-07',
  jobs: { research_workflows: { title: 'Platform analysts', cron: '30 19 * * 1-5', enabled: true, requires: { alphaEngine: ['price_range'], sources: [] },
    recentRuns: [{ session: '2026-12-07', status: 'completed' }] } },
  readiness: { research_workflows: { ready: true, missing: [] } },
  freshness: { alphaEngine: { latestSession: '2026-12-07', expectedSession: '2026-12-07', current: true },
    regimeSnapshot: { asOf: '2026-12-04', behindExpected: true }, originalSource: { status: 'completed', lastRun: '2026-12-08T00:30:00Z' } },
  regimeTiming: { note: 'observational', comparisons: [{ session: '2026-12-07', clockSnapshot: { regime: 'risk_off', asOf: '2026-12-04' }, afterEngine: { regime: 'risk_off', asOf: '2026-12-07' }, sameRegime: true }] },
}
const USAGE = {
  definitions: { offered: 'Evidence offered to an analyst run.' },
  outputs: { price_range: { status: 'production', offered: 0, cited: 6, declared: 0, observed: 0, lastCited: '2026-12-04' } },
  observed: { days: [{ day: '2026-12-08', reads: 9297, errors: 281, byMethod: { getSessionClose: { reads: 8402, notFound: 0, errors: 1 } } }] },
}

function reply(path) {
  if (path === '/alpha-engine/public/sessions') return Promise.resolve(SESSIONS)
  if (path === '/alpha-engine/public/sessions/2026-12-07') return Promise.resolve(DETAIL)
  if (path === '/alpha-engine/public/schedule') return Promise.resolve(SCHEDULE)
  if (path === '/alpha-engine/public/usage') return Promise.resolve(USAGE)
  return Promise.reject(new Error('unexpected ' + path))
}

const renderPage = () => render(<MemoryRouter><AlphaEnginePage /></MemoryRouter>)

describe('admin Alpha Engine', () => {
  beforeEach(() => { get.mockReset() })

  it('puts every operations section on one page, in order, with jump links', async () => {
    get.mockImplementation(reply)
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Alpha Engine' })).toBeInTheDocument()
    const jump = screen.getByRole('navigation', { name: 'Alpha Engine sections' })
    expect(within(jump).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Sessions', '#sessions'], ['Schedule', '#schedule'], ['Evidence usage', '#usage'], ['Jobs', '#engine-jobs'], ['Forward picks', '#forward-picks']])
    for (const id of ['sessions', 'schedule', 'usage', 'engine-jobs', 'forward-picks']) expect(document.getElementById(id)).not.toBeNull()
  })

  it('lists sessions from the session record and shows the latest session in detail', async () => {
    get.mockImplementation(reply)
    renderPage()
    const sessions = document.getElementById('sessions')
    expect(await within(sessions).findByText('5 of 5')).toBeInTheDocument()
    expect(within(sessions).getByText('278')).toBeInTheDocument()
    expect(screen.getByText('Older sessions')).toBeInTheDocument()
    fireEvent.click(within(sessions).getByRole('button', { name: 'Dec 7' }))
    expect(await screen.findByText('Price ranges')).toBeInTheDocument()
    expect(screen.getByText('price_range/v2')).toBeInTheDocument()
    expect(screen.getByText(/2026-12-07: new market data/)).toBeInTheDocument()
  })

  it('shows the schedule with readiness and the regime timing comparison, and evidence usage', async () => {
    get.mockImplementation(reply)
    renderPage()
    expect(await screen.findByText('Platform analysts')).toBeInTheDocument()
    expect(screen.getByText(/read by the trend_filter rule/)).toBeInTheDocument()
    expect(screen.getByText(/Regime timing/)).toBeInTheDocument()
    const usage = document.getElementById('usage')
    expect(await within(usage).findByText('price range')).toBeInTheDocument()
    expect(within(usage).getByText('6')).toBeInTheDocument()
    expect(screen.getByText(/9,297 reads/)).toBeInTheDocument()
  })

  it('keeps each section independent when a read fails', async () => {
    get.mockImplementation((path) => (path === '/alpha-engine/public/schedule' ? Promise.reject(new Error('down')) : reply(path)))
    renderPage()
    expect(await screen.findByText('5 of 5')).toBeInTheDocument()
    expect(await screen.findByText('Not available right now.')).toBeInTheDocument()
  })
})
