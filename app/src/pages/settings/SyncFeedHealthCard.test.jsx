import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { SyncFeedHealthCard } from './SyncFeedHealthCard.jsx'

afterEach(cleanup)

describe('SyncFeedHealthCard', () => {
  it('renders empty/unconnected readouts', () => {
    render(<SyncFeedHealthCard health={{
      feed: { at: null, status: null, result: null, stale: true },
      broker: { connected: false, lastSyncedAt: null, syncStatus: null, lastError: null, stale: false },
      missingStopCount: 0,
      shadow: { on: false, lastSweepAt: null },
    }} />)
    const card = screen.getByRole('region', { name: 'Sync and feed health' })
    expect(card).toHaveTextContent('No feed check yet')
    expect(card).toHaveTextContent('Not connected')
    expect(card).toHaveTextContent('Missing-stop alerts0')
    expect(card).toHaveTextContent('SHADOW executionOff')
  })

  it('renders a healthy snapshot in one glance', () => {
    render(<SyncFeedHealthCard health={{
      feed: { at: '2026-12-22T21:00:00.000Z', status: 'completed', result: 'pass', stale: false },
      broker: { connected: true, lastSyncedAt: '2026-12-22T21:05:00.000Z', syncStatus: 'ok', lastError: null, stale: false },
      missingStopCount: 0,
      shadow: { on: true, lastSweepAt: '2026-12-22T21:09:00.000Z' },
    }} />)
    const card = screen.getByRole('region', { name: 'Sync and feed health' })
    expect(card).toHaveTextContent('completed')
    expect(card).toHaveTextContent('ok · last synced')
    expect(card).toHaveTextContent('On · last sweep')
  })

  it('renders stale feed and broker error states', () => {
    render(<SyncFeedHealthCard health={{
      feed: { at: '2026-12-21T21:00:00.000Z', status: 'failed', result: 'fail', stale: true },
      broker: { connected: true, lastSyncedAt: '2026-12-22T19:00:00.000Z', syncStatus: 'error', lastError: 'HTTP 401', stale: true },
      missingStopCount: 2,
      shadow: { on: true, lastSweepAt: null },
    }} />)
    const card = screen.getByRole('region', { name: 'Sync and feed health' })
    expect(card).toHaveTextContent('Failed')
    expect(card).toHaveTextContent('Error · HTTP 401')
    expect(card).toHaveTextContent('Missing-stop alerts2')
    expect(card).toHaveTextContent('SHADOW executionOn')
  })

  it('does not claim a broker is disconnected when the summary is missing', () => {
    render(<SyncFeedHealthCard health={null} />)
    expect(screen.getByRole('region', { name: 'Sync and feed health' })).toHaveTextContent('Unavailable')
    expect(screen.queryByText('Not connected')).toBeNull()
  })
})
