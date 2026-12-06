import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { alphaFetch } from '../../../api/services/alphaEngineService.js'
import { useStockDetail } from '../useStockDetail'

vi.mock('../../../api/services/alphaEngineService.js', () => ({ alphaFetch: vi.fn() }))
vi.mock('../../alphaEnginePublic/data', () => ({ loadStockDossier: vi.fn(async () => null) }))

const points = (n, base) => ({ points: Array.from({ length: n }, (_, i) => ({ t: `2026-11-${String(i + 10).padStart(2, '0')}`, c: base + i })) })
const historyCalls = () => alphaFetch.mock.calls.filter(([url]) => url.includes('/api/history/'))

beforeEach(() => {
  vi.clearAllMocks()
})

describe('useStockDetail', () => {
  it('keeps the drawn line while another range loads, and reuses a range already loaded', async () => {
    const answers = {}
    alphaFetch.mockImplementation(url => {
      if (!url.includes('/api/history/')) return Promise.resolve({ quote: { price: 100 } })
      const range = new URL(url, 'http://x').searchParams.get('range')
      return new Promise(resolve => { answers[range] = resolve })
    })
    const { result } = renderHook(() => useStockDetail('NVDA'))
    await act(async () => answers['1Y'](points(5, 100)))
    expect(result.current.history).toHaveLength(5)

    act(() => result.current.setRange('1M'))
    expect(result.current.range).toBe('1M')
    expect(result.current.history).toHaveLength(5)
    expect(result.current.chartLoading).toBe(false)
    await waitFor(() => expect(answers['1M']).toBeDefined())
    await act(async () => answers['1M'](points(3, 200)))
    expect(result.current.history).toHaveLength(3)

    act(() => result.current.setRange('1Y'))
    expect(result.current.history).toHaveLength(5)
    expect(historyCalls()).toHaveLength(2)
  })

  it('starts a new symbol at 1Y without the previous symbol’s line', async () => {
    alphaFetch.mockImplementation(url => Promise.resolve(url.includes('/api/history/') ? points(4, 50) : { quote: { price: 10 } }))
    const { result, rerender } = renderHook(({ symbol }) => useStockDetail(symbol), { initialProps: { symbol: 'NVDA' } })
    await waitFor(() => expect(result.current.history).toHaveLength(4))
    act(() => result.current.setRange('5Y'))
    rerender({ symbol: 'AAPL' })
    expect(result.current.range).toBe('1Y')
    expect(result.current.history).toHaveLength(0)
    expect(result.current.chartLoading).toBe(true)
  })
})
