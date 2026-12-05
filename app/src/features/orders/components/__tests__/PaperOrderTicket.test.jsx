import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import PaperOrderTicket from '../PaperOrderTicket.jsx'
import { get, post } from '../../../../api/client.js'
vi.mock('../../../../api/client.js', () => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('../../../../app/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'alice' } }) }))
const context = { portfolio: { id: 'paper-a', name: 'My paper account', environment: 'internal_sim', status: 'active' }, cash: 1000, availableCash: 800, sellableShares: 2, supportedModes: ['immediate'], observation: { price: 100, session: '2026-11-30' } }
const receipt = { id: 'exec-1', portfolioId: 'paper-a', ticker: 'AAPL', direction: 'buy', quantity: 2, price: 100, status: 'queued' }
beforeEach(() => { vi.clearAllMocks(); sessionStorage.clear(); get.mockResolvedValue(context); post.mockResolvedValue(receipt) })
afterEach(() => cleanup())
async function preview() {
  fireEvent.change(await screen.findByLabelText('Number of shares'), { target: { value: '2' } })
  fireEvent.click(screen.getByRole('button', { name: 'Review buy order' }))
}
describe('shared paper ticket', () => {
  it('previews scoped cash and records once without confusing queued with filled', async () => {
    const onRecorded = vi.fn()
    render(<PaperOrderTicket symbol="aapl" onRecorded={onRecorded} />)
    await preview()
    expect(screen.getByLabelText('Order preview')).toHaveTextContent('$200.00')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm simulated transaction' }))
    expect(await screen.findByText('Recorded: queued')).toBeInTheDocument()
    expect(screen.getByText('Pending for an eligible session and verified daily data. No fill has been recorded.')).toBeInTheDocument()
    expect(onRecorded).toHaveBeenCalledExactlyOnceWith(receipt)
    expect(post).toHaveBeenCalledWith('/executions', expect.objectContaining({ portfolioId: 'paper-a', price: 100, quantity: 2, requestId: expect.any(String) }))
  })
  it('retries an unknown outcome with the same identity, including after remount', async () => {
    post.mockRejectedValueOnce(new Error('Lost response'))
    const view = render(<PaperOrderTicket symbol="AAPL" />)
    await preview()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm simulated transaction' }))
    await screen.findByRole('button', { name: 'Recover recorded order' })
    const sent = post.mock.calls[0][1]
    view.unmount()
    render(<PaperOrderTicket symbol="AAPL" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Recover recorded order' }))
    await screen.findByText('Recorded: queued')
    expect(post.mock.calls[1][1]).toEqual(sent)
  })
  it('rejects oversells and unsupported modes without sending an order', async () => {
    render(<PaperOrderTicket symbol="AAPL" initialSide="sell" initialMode="target_price" />)
    fireEvent.change(await screen.findByLabelText('Number of shares'), { target: { value: '3' } })
    expect(screen.getByText(/mode is not supported/)).toBeInTheDocument()
    expect(screen.getByText('Insufficient manually owned shares.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Review sell order' })).toBeDisabled()
    expect(post).not.toHaveBeenCalled()
  })
  it('discards a late account response after portfolio changes', async () => {
    let finish
    get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const view = render(<PaperOrderTicket symbol="AAPL" portfolioId="paper-a" />)
    get.mockResolvedValue({ ...context, portfolio: { ...context.portfolio, id: 'paper-b', name: 'Second account' } })
    view.rerender(<PaperOrderTicket symbol="AAPL" portfolioId="paper-b" />)
    await screen.findByText(/Second account/)
    finish(context)
    await waitFor(() => expect(screen.queryByText(/My paper account/)).not.toBeInTheDocument())
  })
  it('reports a persisted fill through the status callback', async () => {
    const onStatusChange = vi.fn()
    const filled = { ...receipt, status: 'filled', filledQuantity: 2, filledPrice: 100 }
    get.mockImplementation(async path => path.startsWith('/executions/') ? filled : context)
    render(<PaperOrderTicket symbol="AAPL" onStatusChange={onStatusChange} />)
    await preview()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm simulated transaction' }))
    expect(await screen.findByText('Recorded: filled', {}, { timeout: 2500 })).toBeInTheDocument()
    expect(onStatusChange).toHaveBeenCalledExactlyOnceWith(filled)
  })
})
