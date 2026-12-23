import { describe, it, expect, vi } from 'vitest'
import { classifyFeed, overallFeedState, UNIVERSE } from '../../src/v2/feedState.js'
import { createIexStream, isEnabled } from '../../../worker/src/v2/iexStream.js'

const T = Date.parse('2026-12-21T15:00:00Z')

describe('classifyFeed', () => {
  it('maps observation age and connection to the four states', () => {
    const at = (s) => new Date(T - s * 1000)
    expect(classifyFeed(null, T).state).toBe('NO_FEED')
    expect(classifyFeed({ lastObservedAt: null, streamConnected: true }, T).state).toBe('NO_FEED')
    expect(classifyFeed({ lastObservedAt: at(5), streamConnected: true }, T)).toEqual({ state: 'LIVE', ageMs: 5000 })
    expect(classifyFeed({ lastObservedAt: at(6), streamConnected: true }, T).state).toBe('DELAYED')
    expect(classifyFeed({ lastObservedAt: at(60), streamConnected: true }, T).state).toBe('DELAYED')
    expect(classifyFeed({ lastObservedAt: at(61), streamConnected: true }, T).state).toBe('STALE')
    expect(classifyFeed({ lastObservedAt: at(1), streamConnected: false, disconnectedAt: at(119) }, T).state).toBe('STALE')
    expect(classifyFeed({ lastObservedAt: at(1), streamConnected: false, disconnectedAt: at(120) }, T).state).toBe('NO_FEED')
    expect(classifyFeed({ lastObservedAt: at(1), streamConnected: false, disconnectedAt: null }, T).state).toBe('NO_FEED')
  })

  it('reports the worst state overall', () => {
    expect(overallFeedState(['LIVE', 'DELAYED', 'LIVE'])).toBe('DELAYED')
    expect(overallFeedState(['LIVE', 'NO_FEED'])).toBe('NO_FEED')
    expect(overallFeedState([])).toBe('NO_FEED')
  })
})

class FakeSocket {
  static last = null
  constructor(url) { this.url = url; this.sent = []; FakeSocket.last = this }
  send(m) { this.sent.push(JSON.parse(m)) }
  close() { this.onclose?.() }
}

function fakePrisma() {
  return {
    marketFeedState: { upsert: vi.fn(async () => ({})), updateMany: vi.fn(async () => ({ count: 10 })) },
    intradayBar: { upsert: vi.fn(async () => ({})) },
  }
}

function makeStream(prisma, clock) {
  const timers = []
  const stream = createIexStream({
    prisma, credentials: { apiKey: 'k', apiSecret: 's' }, WebSocketImpl: FakeSocket,
    log: { info() {}, warn() {}, error() {} }, now: () => new Date(clock.t),
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length }, clearTimer: () => {},
  })
  return { stream, timers }
}

describe('IEX stream', () => {
  it('is off unless V2_LIVE_FEED_ENABLED=true', () => {
    expect(isEnabled({})).toBe(false)
    expect(isEnabled({ V2_LIVE_FEED_ENABLED: 'TRUE' })).toBe(true)
  })

  it('authenticates, subscribes the universe, and marks every symbol connected', async () => {
    const prisma = fakePrisma(); const clock = { t: T }
    const { stream } = makeStream(prisma, clock)
    stream.start()
    const ws = FakeSocket.last
    expect(ws.url).toMatch(/\/v2\/iex$/)
    ws.onopen()
    expect(ws.sent[0]).toEqual({ action: 'auth', key: 'k', secret: 's' })
    await stream._handle(JSON.stringify([{ T: 'success', msg: 'authenticated' }]))
    expect(ws.sent[1]).toMatchObject({ action: 'subscribe', trades: [...UNIVERSE], bars: [...UNIVERSE], updatedBars: [...UNIVERSE] })
    await stream._handle(JSON.stringify([{ T: 'subscription', trades: UNIVERSE, bars: UNIVERSE }]))
    expect(prisma.marketFeedState.updateMany).toHaveBeenCalledWith({
      where: { symbol: { in: [...UNIVERSE] } }, data: { streamConnected: true, disconnectedAt: null } })
  })

  it('throttles trade writes to one per second per symbol and keeps the latest', async () => {
    const prisma = fakePrisma(); const clock = { t: T }
    const { stream, timers } = makeStream(prisma, clock)
    await stream._handle(JSON.stringify([{ T: 't', S: 'SPY', p: 600.1, t: '2026-12-21T15:00:00.100Z' }]))
    await stream._handle(JSON.stringify([{ T: 't', S: 'SPY', p: 600.2, t: '2026-12-21T15:00:00.200Z' },
      { T: 't', S: 'SPY', p: 600.3, t: '2026-12-21T15:00:00.300Z' }]))
    expect(prisma.marketFeedState.upsert).toHaveBeenCalledTimes(1)
    expect(timers).toHaveLength(1)
    clock.t += 1000
    await timers[0].fn()
    expect(prisma.marketFeedState.upsert).toHaveBeenCalledTimes(2)
    expect(prisma.marketFeedState.upsert.mock.calls[1][0].update).toMatchObject({
      feed: 'iex', lastPrice: 600.3, lastObservedAt: new Date('2026-12-21T15:00:00.300Z'), streamConnected: true })
  })

  it('subscribes quotes with trades, and resubscribes them together', async () => {
    const prisma = fakePrisma(); const clock = { t: T }
    const { stream } = makeStream(prisma, clock)
    stream.start(); const ws = FakeSocket.last; ws.onopen()
    await stream._handle(JSON.stringify([{ T: 'success', msg: 'authenticated' }]))
    expect(ws.sent[1].quotes).toEqual([...UNIVERSE])
  })

  it('writes bid/ask with their own quote time; the trade clock is untouched by quotes', async () => {
    const prisma = fakePrisma(); const clock = { t: T }
    const { stream } = makeStream(prisma, clock)
    await stream._handle(JSON.stringify([{ T: 'q', S: 'NVDA', bp: 140.0, ap: 140.02, bs: 3, as: 2, t: '2026-12-21T15:00:00.050Z' }]))
    const quoteOnly = prisma.marketFeedState.upsert.mock.calls[0][0]
    expect(quoteOnly.update).toEqual({ feed: 'iex', streamConnected: true, disconnectedAt: null, bid: 140, ask: 140.02, quoteObservedAt: new Date('2026-12-21T15:00:00.050Z') })
    expect(quoteOnly.update).not.toHaveProperty('lastObservedAt')
    expect(quoteOnly.create).toMatchObject({ symbol: 'NVDA', bid: 140 })
  })

  it('a trade and a quote inside the same second share one write, latest of each', async () => {
    const prisma = fakePrisma(); const clock = { t: T }
    const { stream, timers } = makeStream(prisma, clock)
    const onObservation = vi.fn()
    await stream._handle(JSON.stringify([{ T: 't', S: 'SPY', p: 600.1, t: '2026-12-21T15:00:00.100Z' }]))
    await stream._handle(JSON.stringify([
      { T: 'q', S: 'SPY', bp: 600.09, ap: 600.11, t: '2026-12-21T15:00:00.200Z' },
      { T: 't', S: 'SPY', p: 600.2, t: '2026-12-21T15:00:00.300Z' },
      { T: 'q', S: 'SPY', bp: 600.18, ap: 600.21, t: '2026-12-21T15:00:00.400Z' },
    ]))
    expect(prisma.marketFeedState.upsert).toHaveBeenCalledTimes(1)
    clock.t += 1000
    await timers[0].fn()
    expect(prisma.marketFeedState.upsert).toHaveBeenCalledTimes(2)
    expect(prisma.marketFeedState.upsert.mock.calls[1][0].update).toMatchObject({
      lastPrice: 600.2, lastObservedAt: new Date('2026-12-21T15:00:00.300Z'), bid: 600.18, ask: 600.21, quoteObservedAt: new Date('2026-12-21T15:00:00.400Z') })
    expect(stream.health()).toMatchObject({ trades: 2, quotes: 2 })
    expect(onObservation).not.toHaveBeenCalled()
  })

  it('a quote is never an alert observation, an empty side is stored as missing, unsubscribed symbols are ignored', async () => {
    const prisma = fakePrisma(); const clock = { t: T }
    const onObservation = vi.fn()
    const stream = createIexStream({ prisma, credentials: { apiKey: 'k', apiSecret: 's' }, WebSocketImpl: FakeSocket, log: { info() {}, warn() {}, error() {} },
      now: () => new Date(clock.t), setTimer: () => 1, clearTimer: () => {}, onObservation })
    await stream._handle(JSON.stringify([{ T: 'q', S: 'AMD', bp: 0, ap: 120.5, t: '2026-12-21T15:00:00Z' }, { T: 'q', S: 'ZZZZ', bp: 1, ap: 2, t: '2026-12-21T15:00:00Z' }]))
    expect(onObservation).not.toHaveBeenCalled()
    expect(prisma.marketFeedState.upsert).toHaveBeenCalledTimes(1)
    expect(prisma.marketFeedState.upsert.mock.calls[0][0].update).toMatchObject({ bid: null, ask: 120.5 })
  })

  it('upserts minute bars and late corrections with the ET session date', async () => {
    const prisma = fakePrisma(); const clock = { t: T }
    const { stream } = makeStream(prisma, clock)
    const bar = { S: 'NVDA', o: 1, h: 2, l: 0.5, c: 1.5, v: 1234, vw: 1.2, n: 9, t: '2026-12-21T14:31:00Z' }
    await stream._handle(JSON.stringify([{ T: 'b', ...bar }, { T: 'u', ...bar, c: 1.6 }]))
    expect(prisma.intradayBar.upsert).toHaveBeenCalledTimes(2)
    const [first, second] = prisma.intradayBar.upsert.mock.calls.map((c) => c[0])
    expect(first.where).toEqual({ symbol_feed_ts: { symbol: 'NVDA', feed: 'iex', ts: new Date('2026-12-21T14:31:00Z') } })
    expect(first.create).toMatchObject({ session: '2026-12-21', volume: 1234n, vwap: 1.2, tradeCount: 9 })
    expect(second.update.close).toBe(1.6)
  })

  it('records disconnects and reconnects with backoff; stop is final', async () => {
    const prisma = fakePrisma(); const clock = { t: T }
    const { stream, timers } = makeStream(prisma, clock)
    stream.start(); FakeSocket.last.onopen()
    FakeSocket.last.onclose()
    expect(prisma.marketFeedState.updateMany).toHaveBeenLastCalledWith({
      where: { symbol: { in: [...UNIVERSE] } }, data: { streamConnected: false, disconnectedAt: new Date(T) } })
    expect(timers.at(-1).ms).toBe(1000)
    expect(stream.health().reconnects).toBe(1)
    await stream.stop()
    const count = timers.length
    FakeSocket.last.onclose()
    expect(timers.length).toBe(count)
  })

  it('records write failures instead of throwing', async () => {
    const prisma = fakePrisma(); const clock = { t: T }
    prisma.intradayBar.upsert.mockRejectedValueOnce(new Error('db down'))
    const { stream } = makeStream(prisma, clock)
    await stream._handle(JSON.stringify([{ T: 'b', S: 'SPY', o: 1, h: 1, l: 1, c: 1, v: 1, t: '2026-12-21T14:31:00Z' }]))
    expect(stream.health()).toMatchObject({ writeErrors: 1, lastError: 'bar: db down' })
  })
})
