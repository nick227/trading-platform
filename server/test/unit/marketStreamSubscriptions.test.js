import { it, expect, vi } from 'vitest'
import { initDataStream, subscribe, unsubscribe, disconnect, ensureConnected } from '../../../worker/src/market/dataStream.js'
it('deduplicates owners and resubscribes once without accumulating reconnect listeners', () => {
  const callbacks = {}
  const socket = { connect: vi.fn(), disconnect: vi.fn(), subscribeForQuotes: vi.fn(), subscribeForTrades: vi.fn(), unsubscribeFromQuotes: vi.fn(), unsubscribeFromTrades: vi.fn() }
  for (const event of ['Connect', 'StockQuote', 'StockTrade', 'StockBar', 'Error', 'Disconnect']) socket[`on${event}`] = vi.fn(fn => { callbacks[event] = fn })
  initDataStream({ data_stream_v2: socket })
  subscribe(['AAPL'], 'universe'); subscribe(['AAPL'], 'bots'); callbacks.Connect()
  expect(socket.subscribeForTrades).toHaveBeenCalledTimes(1)
  unsubscribe(['AAPL'], 'bots')
  expect(socket.unsubscribeFromTrades).not.toHaveBeenCalled()
  disconnect(); ensureConnected(); callbacks.Connect()
  expect(socket.onStockTrade).toHaveBeenCalledTimes(1)
  expect(socket.subscribeForTrades).toHaveBeenCalledTimes(2)
  unsubscribe(['AAPL'], 'universe')
  expect(socket.unsubscribeFromTrades).toHaveBeenCalledWith(['AAPL'])
})
