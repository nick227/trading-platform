import { describe, it, expect, vi, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

const calls = vi.hoisted(() => ({ n: 0, resolvers: [] }))
vi.mock('../../api/client.js', () => ({
  get: vi.fn(() => { calls.n += 1; return new Promise((r) => calls.resolvers.push(r)) }),
  post: vi.fn(), put: vi.fn(), del: vi.fn(),
}))
const { useAlerts } = await import('../alerts.jsx')
const reply = async (i) => { await act(async () => { calls.resolvers[i]({ alerts: [], now: '2026-12-28T15:00:00Z' }); await Promise.resolve() }) }

afterEach(() => { vi.useRealTimers(); calls.n = 0; calls.resolvers.length = 0 })

describe('worker alert polling costs', () => {
  it('a closed market reads once and stops', async () => {
    vi.useFakeTimers()
    renderHook(() => useAlerts({ live: false, sound: false, notifications: false }))
    await reply(0)
    await act(async () => { vi.advanceTimersByTime(10 * 60_000) })
    expect(calls.n).toBe(1)
  })

  it('an open market polls every 5 seconds, never stacking requests', async () => {
    vi.useFakeTimers()
    renderHook(() => useAlerts({ live: true, sound: false, notifications: false }))
    await act(async () => { vi.advanceTimersByTime(20_000) })
    expect(calls.n).toBe(1) // first reply still pending
    await reply(0)
    await act(async () => { vi.advanceTimersByTime(5_000) })
    expect(calls.n).toBe(2)
  })

  it('starts polling when the market opens', async () => {
    vi.useFakeTimers()
    const { rerender } = renderHook(({ live }) => useAlerts({ live, sound: false, notifications: false }), { initialProps: { live: false } })
    await reply(0)
    rerender({ live: true })
    expect(calls.n).toBe(2)
  })

  it('reads once at load when the optimistic "open" turns out closed (no second immediate read)', async () => {
    vi.useFakeTimers()
    const { rerender } = renderHook(({ live }) => useAlerts({ live, sound: false, notifications: false }), { initialProps: { live: true } })
    rerender({ live: false })
    await reply(0)
    expect(calls.n).toBe(1)
  })
})
