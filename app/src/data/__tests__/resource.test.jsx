import { act, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateResources, prefetchResource, resetResourcesForTest, setResourceAccount } from '../resource'
import { useResource } from '../useResource'

// A fetcher whose answers the test releases by hand, so ordering is explicit.
function deferredFetcher() {
  const calls = []
  const fetcher = vi.fn(({ signal }) => new Promise((resolve, reject) => {
    calls.push({ resolve, reject, signal })
  }))
  return { fetcher, calls }
}
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
const advance = ms => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
function setVisibility(state) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  resetResourcesForTest()
  setResourceAccount('acct_a')
})
afterEach(() => {
  setVisibility('visible')
  resetResourcesForTest()
  vi.useRealTimers()
})

describe('shared resource store', () => {
  it('serves every consumer of a key from one request', async () => {
    const { fetcher, calls } = deferredFetcher()
    function Reader({ id }) {
      const { data, loading } = useResource('quotes', fetcher)
      return <p data-testid={id}>{loading ? 'loading' : data}</p>
    }
    const view = render(<><Reader id="a" /><Reader id="b" /><Reader id="c" /></>)
    await flush()
    expect(fetcher).toHaveBeenCalledTimes(1)
    await act(async () => calls[0].resolve('ready'))
    expect(view.getByTestId('a').textContent).toBe('ready')
    expect(view.getByTestId('c').textContent).toBe('ready')
  })

  it('renders nothing extra while the first request runs, and shows later requests as refreshing', async () => {
    const { fetcher, calls } = deferredFetcher()
    let renders = 0
    const { result } = renderHook(() => { renders++; return useResource('quotes', fetcher) })
    await flush()
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(renders).toBe(1)
    expect(result.current.loading).toBe(true)
    await act(async () => calls[0].resolve('first'))
    expect(result.current.data).toBe('first')
    await act(async () => { result.current.refresh() })
    expect(result.current.refreshing).toBe(true)
    await act(async () => calls[1].resolve('second'))
    expect(result.current.refreshing).toBe(false)
    expect(result.current.data).toBe('second')
  })

  it('follows a request in flight with one fresh request, shared by concurrent refreshes', async () => {
    const { fetcher, calls } = deferredFetcher()
    const { result } = renderHook(() => useResource('quotes', fetcher))
    await flush()
    await act(async () => { result.current.refresh(); result.current.refresh() })
    expect(fetcher).toHaveBeenCalledTimes(1)
    await act(async () => calls[0].resolve('before the change'))
    await flush()
    expect(fetcher).toHaveBeenCalledTimes(2)
    await act(async () => calls[1].resolve('after the change'))
    expect(result.current.data).toBe('after the change')
  })

  it('reuses fresh data on remount and refetches stale data', async () => {
    const fetcher = vi.fn(async () => 'v')
    const first = renderHook(() => useResource('quotes', fetcher, { staleMs: 10_000 }))
    await flush()
    first.unmount()
    await advance(5_000)
    const second = renderHook(() => useResource('quotes', fetcher, { staleMs: 10_000 }))
    await flush()
    expect(second.result.current.data).toBe('v')
    expect(fetcher).toHaveBeenCalledTimes(1)
    second.unmount()
    await advance(6_000)
    renderHook(() => useResource('quotes', fetcher, { staleMs: 10_000 }))
    await flush()
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('keeps the last good data beside a failed refresh', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce('good').mockRejectedValueOnce(new Error('down'))
    const { result } = renderHook(() => useResource('quotes', fetcher))
    await flush()
    await act(async () => { await result.current.refresh() })
    expect(result.current.data).toBe('good')
    expect(result.current.error?.message).toBe('down')
    expect(result.current.loading).toBe(false)
  })

  it('polls once per key at the shortest interval any reader asked for', async () => {
    const fetcher = vi.fn(async () => 'v')
    const slow = renderHook(() => useResource('fleet', fetcher, { refreshMs: 30_000 }))
    const fast = renderHook(() => useResource('fleet', fetcher, { refreshMs: 10_000 }))
    await flush()
    expect(fetcher).toHaveBeenCalledTimes(1)
    await advance(30_000)
    expect(fetcher).toHaveBeenCalledTimes(4)
    fast.unmount()
    await advance(30_000)
    expect(fetcher).toHaveBeenCalledTimes(5)
    slow.unmount()
    await advance(120_000)
    expect(fetcher).toHaveBeenCalledTimes(5)
  })

  it('does not retry a failing endpoint faster than its interval', async () => {
    const fetcher = vi.fn(async () => { throw new Error('down') })
    renderHook(() => useResource('fleet', fetcher, { refreshMs: 30_000 }))
    await flush()
    await advance(60_000)
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it('pauses polling while hidden and catches up when visible again', async () => {
    const fetcher = vi.fn(async () => 'v')
    renderHook(() => useResource('fleet', fetcher, { refreshMs: 30_000 }))
    await flush()
    setVisibility('hidden')
    await advance(10 * 60_000)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await act(async () => setVisibility('visible'))
    await advance(1)
    expect(fetcher).toHaveBeenCalledTimes(2)
    await advance(30_000)
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it('aborts the request when the last reader leaves and never applies a late answer', async () => {
    const { fetcher, calls } = deferredFetcher()
    const listener = vi.fn()
    const view = renderHook(() => { const r = useResource('bot', fetcher); listener(r.data); return r })
    await flush()
    view.unmount()
    await advance(1)
    expect(calls[0].signal.aborted).toBe(true)
    await act(async () => calls[0].resolve('late'))
    const again = renderHook(() => useResource('bot', fetcher))
    expect(again.result.current.data).toBeUndefined()
  })

  it('keeps a request alive across an immediate remount', async () => {
    const { fetcher, calls } = deferredFetcher()
    const first = renderHook(() => useResource('bot', fetcher))
    await flush()
    first.unmount()
    renderHook(() => useResource('bot', fetcher))
    await advance(1)
    expect(calls[0].signal.aborted).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('isolates account data: a switch drops it and a late answer from the old account never lands', async () => {
    const { fetcher, calls } = deferredFetcher()
    const { result } = renderHook(() => useResource('portfolio', fetcher, { scope: 'account' }))
    await flush()
    await act(async () => calls[0].resolve('A holdings'))
    expect(result.current.data).toBe('A holdings')

    await act(async () => { result.current.refresh() })
    await act(async () => setResourceAccount('acct_b'))
    expect(calls[1].signal.aborted).toBe(true)
    expect(result.current.data).toBeUndefined()
    expect(result.current.loading).toBe(true)
    await act(async () => calls[1].resolve('A again'))
    expect(result.current.data).toBeUndefined()

    await flush()
    await act(async () => calls[2].resolve('B holdings'))
    expect(result.current.data).toBe('B holdings')
  })

  it('reads no account data until the session is known', async () => {
    resetResourcesForTest()
    const fetcher = vi.fn(async () => 'v')
    const { result } = renderHook(() => useResource('portfolio', fetcher, { scope: 'account' }))
    await flush()
    expect(fetcher).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(false)
    await act(async () => setResourceAccount(null))
    await flush()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('shows the new key at once when a reader switches keys', async () => {
    const { result, rerender } = renderHook(({ id }) => useResource(`bots/${id}`, async () => `bot ${id}`), { initialProps: { id: 1 } })
    await flush()
    expect(result.current.data).toBe('bot 1')
    rerender({ id: 2 })
    expect(result.current.data).toBeUndefined()
    await flush()
    expect(result.current.data).toBe('bot 2')
  })

  it('prefetches for a later reader and refetches invalidated keys', async () => {
    const fetcher = vi.fn(async () => 'v')
    await act(async () => { await prefetchResource('assets', fetcher) })
    const { result } = renderHook(() => useResource('assets', fetcher))
    expect(result.current.data).toBe('v')
    expect(fetcher).toHaveBeenCalledTimes(1)
    await act(async () => invalidateResources('assets'))
    await flush()
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(result.current.loading).toBe(false)
  })
})
