import { beforeEach, it, expect, vi } from 'vitest'
vi.mock('../../api/client', () => ({ get: vi.fn(), put: vi.fn() }))
import { get, put } from '../../api/client'
import { loadWatchlist, saveWatchlist, setWatchlistAccount } from '../watchlist'
beforeEach(async () => { localStorage.clear(); vi.clearAllMocks(); get.mockResolvedValue({ symbols: [] }); put.mockResolvedValue({}); await setWatchlistAccount(null) })
it('keeps guest data separate and persists authenticated changes', async () => {
  await saveWatchlist(['GUEST'])
  get.mockResolvedValue({ symbols: ['AAPL'] })
  await setWatchlistAccount('alice')
  expect(loadWatchlist()).toEqual(['AAPL'])
  await saveWatchlist(['MSFT'])
  expect(put).toHaveBeenCalledWith('/market/watchlist', { accountId: 'alice', symbols: ['MSFT'] })
  await setWatchlistAccount(null)
  expect(loadWatchlist()).toEqual(['GUEST'])
})
it('does not apply an earlier account response after switching accounts', async () => {
  let resolve
  get.mockReturnValueOnce(new Promise(r => { resolve = r }))
  const first = setWatchlistAccount('alice')
  get.mockResolvedValueOnce({ symbols: ['MSFT'] })
  await setWatchlistAccount('bob')
  resolve({ symbols: ['AAPL'] }); await first
  expect(loadWatchlist()).toEqual(['MSFT'])
})
it('retains failed account changes and retries them on reload', async () => {
  await setWatchlistAccount('alice')
  put.mockRejectedValueOnce(new Error('offline'))
  await saveWatchlist(['AAPL'])
  await setWatchlistAccount(null)
  await setWatchlistAccount('alice')
  expect(loadWatchlist()).toEqual(['AAPL'])
  expect(put).toHaveBeenCalledTimes(2)
  expect(localStorage.getItem('watchlist_account_alice_pending')).toBeNull()
})
