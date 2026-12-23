import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { TradeSection } from '../TradeSection.jsx'

const BASE_EVENT = {
  id: 'e1',
  kind: 'trade',
  state: 'watching',
  fills: [],
  current: { id: 'v1', version: 1, sizedQty: 35 },
}
const BASE_INPUT = {
  symbol: 'NVDA',
  kind: 'trade',
  entry: 141.72,
  stop: 139.0,
  goal: 146.0,
  riskCents: 10_000,
  live: { state: 'LIVE', price: 141.7 },
}
const BASE_DAY = {
  session: '2026-12-22',
  today: '2026-12-22',
  now: '2026-12-22T15:00:00Z',
  risk: {},
}

describe('TradeSection Alpaca Paper execution UI', () => {
  it('keeps Send to broker · Soon disabled when paper execution is off', () => {
    render(<TradeSection event={BASE_EVENT} input={BASE_INPUT} day={BASE_DAY} actions={{}} />)
    expect(screen.getByRole('button', { name: 'Send to broker · Soon' })).toBeDisabled()
  })

  it('requires two-step confirmation before calling submitPaperOrder when paper is enabled', async () => {
    const submitPaperOrder = vi.fn(async () => ({ ok: true }))
    const day = {
      ...BASE_DAY,
      broker: { connected: true, environment: 'alpaca_paper', paperExecutionEnabled: true, paperOrders: [] },
    }
    render(<TradeSection event={BASE_EVENT} input={BASE_INPUT} day={day} actions={{ submitPaperOrder }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Send to Alpaca Paper' }))
    const confirm = screen.getByRole('group', { name: 'Confirm Alpaca Paper order' })
    expect(confirm).toHaveTextContent('Paper bracket: BUY 35 NVDA · Stop $139.00 · Target $146.00')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Confirm Paper order' }))
    await waitFor(() => expect(submitPaperOrder).toHaveBeenCalledWith('e1', 1))
  })

  it('displays active paper order status and allows cancelling', async () => {
    const cancelPaperOrder = vi.fn(async () => ({ ok: true }))
    const day = {
      ...BASE_DAY,
      broker: {
        connected: true,
        environment: 'alpaca_paper',
        paperExecutionEnabled: true,
        paperOrders: [{ id: 'bo1', planId: 'e1', planVersion: 1, status: 'ACCEPTED', brokerOrderId: 'ord_1' }],
      },
    }
    render(<TradeSection event={BASE_EVENT} input={BASE_INPUT} day={day} actions={{ cancelPaperOrder }} />)
    expect(screen.getByText(/Paper order · ACCEPTED/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel paper order' }))
    await waitFor(() => expect(cancelPaperOrder).toHaveBeenCalledWith('ord_1'))
  })
})
