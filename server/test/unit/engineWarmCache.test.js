import { afterEach, describe, expect, it, vi } from 'vitest'
import { engineClient, warmCache } from '../../src/clients/engine.js'

afterEach(() => vi.restoreAllMocks())
function setup() {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const health = vi.spyOn(engineClient, 'getHealth').mockResolvedValue({ status: 'ok' })
  const quote = vi.spyOn(engineClient, 'getQuote').mockResolvedValue({ price: 1 })
  return { health, quote, sleep: vi.fn().mockResolvedValue() }
}
describe('startup cache warm-up', () => {
  it('waits for engine readiness and recovers after a refused connection', async () => {
    const mocks = setup()
    mocks.health.mockRejectedValueOnce(new Error('connection refused')).mockResolvedValueOnce({ status: 'starting' })
    expect(await warmCache({ attempts: 3, sleep: mocks.sleep })).toBe(true)
    expect(mocks.sleep.mock.calls).toEqual([[2000], [4000]])
    // P5: only quotes are primed; the retired rankings and movers are no longer read at startup.
    expect(mocks.quote).toHaveBeenCalledTimes(10)
  })
  it('retries failed entries without requesting successful entries again', async () => {
    const mocks = setup()
    mocks.quote.mockRejectedValueOnce(new Error('not ready'))
    expect(await warmCache({ attempts: 2, sleep: mocks.sleep })).toBe(true)
    expect(mocks.quote).toHaveBeenCalledTimes(11)
    expect(mocks.quote.mock.calls.filter(([ticker]) => ticker === 'SPY')).toHaveLength(2)
  })
  it('stops retrying after its budget without claiming success', async () => {
    const mocks = setup()
    mocks.health.mockRejectedValue(new Error('offline'))
    expect(await warmCache({ attempts: 3, sleep: mocks.sleep, retryDelayMs: 20000 })).toBe(false)
    expect(mocks.sleep.mock.calls).toEqual([[20000], [30000]])
    expect(mocks.quote).not.toHaveBeenCalled()
  })
})
