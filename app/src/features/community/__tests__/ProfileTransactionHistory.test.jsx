import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import ProfilePerformance from '../profile/ProfilePerformance'
import RecordedPerformance from '../../platformBots/RecordedPerformance'

afterEach(() => cleanup())

describe('public paper history', () => {
  it('shows individual fills and pending/refused instructions separately on public profiles', () => {
    render(<ProfilePerformance simulation={{
      historyState: 'limited', startingCapital: 1000, equity: 1000, transactionCount: 1, positions: [], curve: [],
      transactions: [{ id: 'fill', session: '2026-12-04', side: 'buy', symbol: 'SPY', quantity: 1, price: 100, value: 100 }],
      instructions: [
        { id: 'pending', acceptedAt: '2026-12-04T22:00:00Z', eligibleSession: '2026-12-07', side: 'buy', symbol: 'QQQ', quantity: 2, status: 'queued', reason: 'awaiting_observation' },
        { id: 'refused', acceptedAt: '2026-12-04T22:01:00Z', eligibleSession: null, side: 'buy', symbol: 'AAPL', quantity: 1, status: 'refused', reason: 'order_refused' }
      ]
    }} />)
    expect(screen.getByTestId('transactions-table')).toHaveTextContent('SPY')
    const instructions = screen.getByTestId('instructions-table')
    expect(instructions).toHaveTextContent('QQQ')
    expect(instructions).toHaveTextContent('Pending')
    expect(instructions).toHaveTextContent('AAPL')
    expect(instructions).toHaveTextContent('Refused')
    expect(screen.getByTestId('transactions-table')).not.toHaveTextContent('QQQ')
  })

  it('renders clean no-trade state on public profiles when no fills or instructions exist', () => {
    render(<ProfilePerformance simulation={{
      historyState: 'no_trades', startingCapital: 10000, equity: 10000, transactionCount: 0, positions: [], curve: [],
      transactions: [], instructions: []
    }} />)
    expect(screen.getByTestId('transactions-empty')).toBeInTheDocument()
    expect(screen.getByTestId('instructions-empty')).toHaveTextContent('No pending or unfilled instructions.')
  })

  it('shows an untraded analyst portfolio as one card, without empty tables', () => {
    render(<ProfilePerformance compact simulation={{
      historyState: 'no_trades', startingCapital: 5000, equity: 5000, transactionCount: 0, positions: [], curve: [],
      transactions: [], instructions: []
    }} />)
    expect(screen.getByRole('heading', { name: 'Paper portfolio' })).toBeInTheDocument()
    expect(screen.queryByTestId('transactions-empty')).not.toBeInTheDocument()
    expect(screen.queryByTestId('instructions-empty')).not.toBeInTheDocument()
  })

  it('renders fills, instructions, and no_qualified_signal evaluation consistently on published programs', () => {
    render(<RecordedPerformance bot={{
      templateId: 'tmpl_alpha_research', botId: 'bot_platform_alpha_research', name: 'Alpha Research', status: 'running',
      historyState: 'limited', startSession: '2026-12-01', asOf: '2026-12-04', sessionsTracked: 4,
      startingCapital: 10000, equity: 10000, cash: 9900, returnPct: 0, benchmark: { symbol: 'SPY', returnPct: 0.5, curve: [] },
      realizedPnl: 0, unrealizedPnl: 0, maxDrawdownPct: 0, transactionCount: 1, openPositions: 0,
      positions: [], curve: [], activity: [],
      latestEvaluation: { session: '2026-12-04', outcome: 'no_qualified_signal', reasonCode: 'no_qualified_signal', humanSummary: 'Published research has no qualifying signal for SPY' },
      transactions: [{ id: 'fill-1', session: '2026-12-03', side: 'buy', symbol: 'MSFT', quantity: 1, price: 400, value: 400, realizedPnl: null }],
      instructions: [{ id: 'inst-1', acceptedAt: '2026-12-04T22:00:00Z', eligibleSession: '2026-12-07', side: 'buy', symbol: 'NVDA', quantity: 3, status: 'queued', reason: 'awaiting_observation' }]
    }} />)
    expect(within(screen.getByTestId('transactions-table')).getByText(/MSFT/)).toBeInTheDocument()
    expect(within(screen.getByTestId('instructions-table')).getByText(/NVDA/)).toBeInTheDocument()
    expect(screen.getByTestId('recorded-latest-check')).toHaveTextContent('Published research has no qualifying signal for SPY')
  })
})
