import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { buildReconciliationReport } from '../../../../server/src/v2/reconciliationReport.js'
import { ReconciliationSummaryCard } from './ReconciliationSummaryCard.jsx'

const empty = () => buildReconciliationReport({})
const fill = (side, qty, priceCents, minute, extra = {}) => ({
  eventId: 'e1', symbol: 'NVDA', side, qty, priceCents, source: 'broker', supersededById: null,
  filledAt: `2026-12-22T15:0${minute}:00Z`, ...extra,
})
afterEach(cleanup)

describe('ReconciliationSummaryCard', () => {
  it('renders the actual report output with an exact match and desk P&L', () => {
    const report = buildReconciliationReport({
      fills: [fill('buy', 2, 10000, 1), fill('sell', 1, 10125, 2)], brokerRealizedPnlCents: 125,
    })
    render(<ReconciliationSummaryCard report={report} />)
    expect(screen.getByRole('region', { name: 'Broker reconciliation' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Exact match')
    expect(screen.getByText('$1.25')).toBeInTheDocument()
    expect(screen.queryByText(/daily loss lock/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Untracked broker positions:/)).not.toBeInTheDocument()
  })

  it.each([[3, '+3¢', 'higher'], [-2, '−2¢', 'lower']])('shows signed %i-cent drift and direction', (drift, label, direction) => {
    render(<ReconciliationSummaryCard report={buildReconciliationReport({ brokerRealizedPnlCents: drift })} />)
    expect(screen.getByRole('status')).toHaveTextContent(`P&L drift · ${label}`)
    expect(screen.getByText(`Broker realized P&L is ${Math.abs(drift)}¢ ${direction} than the desk.`)).toBeInTheDocument()
    expect(screen.queryByText('Exact match')).not.toBeInTheDocument()
  })

  it('uses the numeric drift as the source of truth for the pill', () => {
    const { rerender } = render(<ReconciliationSummaryCard report={{ ...empty(), isExactMatch: false }} />)
    expect(screen.getByRole('status')).toHaveTextContent('Exact match')
    rerender(<ReconciliationSummaryCard report={{ ...empty(), pnlDriftCents: 1, isExactMatch: true }} />)
    expect(screen.getByRole('status')).toHaveTextContent('P&L drift · +1¢')
  })

  it('shows unplanned broker fill counts and symbols without treating fills as trade counts', () => {
    const report = buildReconciliationReport({
      plannedEvents: [{ id: 'u', origin: 'unplanned_broker' }],
      fills: [fill('buy', 2, 10000, 1, { eventId: 'u' }), fill('sell', 1, 10100, 2, { eventId: 'u' })],
    })
    render(<ReconciliationSummaryCard report={report} />)
    expect(screen.getByText('Unplanned broker fills')).toBeInTheDocument()
    expect(screen.getByText('2 · NVDA')).toBeInTheDocument()
  })

  it('lists broker positions without a matching open desk quantity, even on exact P&L', () => {
    render(<ReconciliationSummaryCard report={buildReconciliationReport({ brokerOpenSymbols: ['AMD', 'TSLA'] })} />)
    expect(screen.getByRole('status')).toHaveTextContent('Exact match')
    expect(screen.getByText(/Untracked broker positions:/).parentElement)
      .toHaveTextContent('AMD, TSLA. Open at the broker with no matching open desk quantity.')
  })

  it('shows the explicit short P&L caveat even when realized P&L matches', () => {
    render(<ReconciliationSummaryCard report={buildReconciliationReport({ fills: [fill('sell', 1, 10000, 1)] })} />)
    expect(screen.getByText('Shorts not tracked: 1.')).toBeInTheDocument()
    expect(screen.getByText(/daily loss lock cannot see a short's P&L/)).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Exact match')
  })

  it('renders event-keyed weighted slippage with prices, cents and bps', () => {
    const report = buildReconciliationReport({
      plannedEvents: [{ id: 'e1', entryPriceCents: 10000 }],
      fills: [fill('buy', 1, 10010, 1), fill('buy', 3, 10030, 2)],
    })
    render(<ReconciliationSummaryCard report={report} />)
    expect(screen.getByRole('heading', { name: 'Entry slippage' })).toBeInTheDocument()
    expect(screen.getByText('Event e1')).toBeInTheDocument()
    expect(screen.getByText('Planned $100.00 → filled $100.25')).toBeInTheDocument()
    expect(screen.getByText('+25¢ · +25 bps')).toBeInTheDocument()
  })

  it('preserves fractional bps, zero slippage cents and negative P&L', () => {
    const report = buildReconciliationReport({
      plannedEvents: [{ id: 'e1', entryPriceCents: 10000 }],
      fills: [fill('buy', 2, 10000, 1), fill('buy', 1, 9999, 2), fill('sell', 3, 9990, 3)],
      brokerRealizedPnlCents: -29,
    })
    render(<ReconciliationSummaryCard report={report} />)
    expect(screen.getByText('−$0.29')).toBeInTheDocument()
    expect(screen.getByText('0¢ · −0.33 bps')).toBeInTheDocument()
  })

  it('renders an empty session without inventing slippage or warnings', () => {
    render(<ReconciliationSummaryCard report={Object.freeze(empty())} />)
    expect(screen.getByRole('status')).toHaveTextContent('Exact match')
    expect(screen.getByText('$0.00')).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Entry slippage' })).not.toBeInTheDocument()
  })

  it('does not imply a match before a report is supplied', () => {
    const { container } = render(<ReconciliationSummaryCard report={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})
