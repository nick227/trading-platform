import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const calls = vi.hoisted(() => ({ n: 0, resolvers: [] }))
vi.mock('../../api/client.js', () => ({
  get: vi.fn(() => { calls.n += 1; return new Promise((r) => calls.resolvers.push(r)) }),
  post: vi.fn(), put: vi.fn(), del: vi.fn(),
}))
const { usePolling } = await import('../api.js')

const setHidden = (h) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') })
  document.dispatchEvent(new Event('visibilitychange'))
}

afterEach(() => { vi.useRealTimers(); setHidden(false); calls.n = 0; calls.resolvers.length = 0 })

describe('usePolling costs', () => {
  it('never starts a second request while one is in flight', async () => {
    vi.useFakeTimers()
    renderHook(() => usePolling('/v2/day', {}, 5_000))
    expect(calls.n).toBe(1)
    await act(async () => { vi.advanceTimersByTime(15_000) })
    expect(calls.n).toBe(1) // the first request is still pending
    await act(async () => { calls.resolvers[0]({}); await Promise.resolve() })
    await act(async () => { vi.advanceTimersByTime(5_000) })
    expect(calls.n).toBe(2)
  })

  it('skips ticks while the tab is hidden and refreshes once when it comes back', async () => {
    vi.useFakeTimers()
    renderHook(() => usePolling('/v2/day', {}, 5_000))
    await act(async () => { calls.resolvers[0]({}); await Promise.resolve() })
    act(() => setHidden(true))
    await act(async () => { vi.advanceTimersByTime(60_000) })
    expect(calls.n).toBe(1)
    act(() => setHidden(false))
    expect(calls.n).toBe(2)
  })
})
