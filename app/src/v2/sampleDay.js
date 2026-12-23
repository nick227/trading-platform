// Client-side interactive Sample Day sandbox so new users (especially evenings/weekends)
// can explore Watching, In trade, Closed + Review, and an unscheduled Idea without touching real data.
export function buildSampleDay(sessionInput = null) {
  const session = sessionInput && /^\d{4}-\d{2}-\d{2}$/.test(sessionInput) ? sessionInput : '2026-12-22'
  const openAt = `${session}T14:30:00.000Z`
  const closeAt = `${session}T21:00:00.000Z`
  const now = `${session}T16:15:00.000Z` // 10:15 AM CT (mid-morning sample)

  return {
    isSample: true,
    session,
    today: session,
    previousSession: '2026-12-21',
    now,
    marketOpen: true,
    calendar: { openAt, closeAt, earlyClose: false },
    feed: {
      overall: 'LIVE',
      symbols: [
        { symbol: 'NVDA', state: 'LIVE', ageMs: 250, lastPrice: 141.3, lastObservedAt: now },
        { symbol: 'SPY', state: 'LIVE', ageMs: 250, lastPrice: 600.85, lastObservedAt: now },
        { symbol: 'AAPL', state: 'LIVE', ageMs: 250, lastPrice: 230.1, lastObservedAt: now },
        { symbol: 'QQQ', state: 'LIVE', ageMs: 250, lastPrice: 515.4, lastObservedAt: now },
      ],
    },
    macro: { covered: true, items: [] },
    earnings: { items: [] },
    broker: { connected: false, positions: [] },
    plan: {
      published: true,
      predictions: [
        {
          id: 'sample-qqq',
          session,
          symbol: 'QQQ',
          setupId: 'pd_reclaim',
          setupVersion: 'v1',
          source: 'backfill',
          windowStartAt: `${session}T17:00:00.000Z`, // 11:00 AM CT
          windowEndAt: `${session}T18:30:00.000Z`, // 12:30 PM CT
          publishedAt: `${session}T13:55:00.000Z`,
          frozenAt: `${session}T13:55:00.000Z`,
          rules: { entry: 516.0, stop: 514.0, goal: 520.0 },
          evidence: { n: 24, validated: false },
        },
      ],
    },
    events: [
      {
        id: 'sample-aapl',
        session,
        symbol: 'AAPL',
        kind: 'trade',
        state: 'done',
        checkIn: 'followed',
        title: 'Opening range break',
        current: {
          id: 'sample-v-aapl',
          version: 1,
          author: 'user',
          mode: 'watching',
          triggerMode: 'cross',
          entryPrice: '227.00',
          stopPrice: '225.50',
          goalPrice: '230.00',
          sizedQty: 60,
          windowStartAt: `${session}T14:35:00.000Z`,
          windowEndAt: `${session}T15:30:00.000Z`,
          sizingInputs: { riskCents: 9000, riskStop: 225.5 },
        },
        fills: [
          { id: 'sf1', side: 'buy', price: 227.0, qty: 60, filledAt: `${session}T14:42:00.000Z` },
          { id: 'sf2', side: 'sell', price: 230.0, qty: 60, filledAt: `${session}T15:18:00.000Z` },
        ],
        alerts: [],
      },
      {
        id: 'sample-nvda',
        session,
        symbol: 'NVDA',
        kind: 'trade',
        state: 'watching',
        title: 'Prior-day high reclaim',
        current: {
          id: 'sample-v-nvda',
          version: 1,
          author: 'user',
          mode: 'watching',
          triggerMode: 'cross',
          entryPrice: '141.72',
          stopPrice: '139.00',
          goalPrice: '144.45',
          sizedQty: 36,
          windowStartAt: `${session}T15:30:00.000Z`,
          windowEndAt: `${session}T16:30:00.000Z`,
          sizingInputs: { riskCents: 9792, riskStop: 139.0 },
        },
        fills: [],
        alerts: [],
      },
      {
        id: 'sample-spy',
        session,
        symbol: 'SPY',
        kind: 'trade',
        state: 'in_trade',
        title: 'Mid-morning breakout',
        current: {
          id: 'sample-v-spy',
          version: 1,
          author: 'user',
          mode: 'watching',
          triggerMode: 'cross',
          entryPrice: '600.00',
          stopPrice: '598.50',
          goalPrice: '603.00',
          sizedQty: 50,
          windowStartAt: `${session}T16:00:00.000Z`,
          windowEndAt: `${session}T17:30:00.000Z`,
          sizingInputs: { riskCents: 7500, riskStop: 598.5 },
        },
        fills: [
          { id: 'sf3', side: 'buy', price: 600.0, qty: 50, filledAt: `${session}T16:04:00.000Z` },
        ],
        alerts: [],
      },
    ],
    unscheduled: [],
    archivedCount: 0,
    risk: {
      riskPerTradeCents: 10_000,
      dailyLossLimitCents: 25_000,
      maxTradesPerDay: 3,
      maxConsecutiveLosses: 2,
      closeOutMinutesBeforeClose: 5,
      autoFlattenAtCt: '14:55',
      realizedPnlCents: 18_000,
      lossBudgetLeftCents: 25_000,
      tradesTaken: 2,
      tradesLeft: 1,
      consecutiveLosses: 0,
      locked: false,
      lockReason: null,
      usingDefaults: true,
    },
  }
}

const SAMPLE_ANCHORS = {
  NVDA: { prevClose: 139.8, prevHigh: 141.4, prevLow: 138.2, open: 140.1, end: 141.3, volBase: 42_000 },
  SPY: { prevClose: 598.4, prevHigh: 600.2, prevLow: 596.9, open: 599.1, end: 600.85, volBase: 95_000 },
  AAPL: { prevClose: 226.5, prevHigh: 228.0, prevLow: 225.2, open: 226.8, end: 230.1, volBase: 54_000 },
  QQQ: { prevClose: 513.8, prevHigh: 516.1, prevLow: 512.4, open: 514.2, end: 515.4, volBase: 61_000 },
}

const round2 = (n) => Math.round(n * 100) / 100

/**
 * Deterministic synthetic /v2/chart payload so Sample Day renders real intraday candles
 * and measured levels on /live and DecisionSheet with zero network requests.
 */
export function buildSampleChart(symbol = 'NVDA', sessionInput = null) {
  const sym = String(symbol ?? 'NVDA').toUpperCase()
  const session = sessionInput && /^\d{4}-\d{2}-\d{2}$/.test(sessionInput) ? sessionInput : '2026-12-22'
  const a = SAMPLE_ANCHORS[sym] ?? { prevClose: 100, prevHigh: 101.2, prevLow: 98.8, open: 100.2, end: 101.1, volBase: 25_000 }
  const openMs = Date.parse(`${session}T14:30:00.000Z`)
  const closeAt = `${session}T21:00:00.000Z`
  const steps = 36 // 3-minute spacing from 8:30 AM CT (14:30Z) to 10:15 AM CT (16:15Z)
  const bars = []
  let prev = a.open
  for (let i = 0; i < steps; i += 1) {
    const progress = steps > 1 ? i / (steps - 1) : 1
    const drift = a.open + (a.end - a.open) * progress
    const wave = Math.sin(i * 0.65) * Math.max(0.08, Math.abs(a.end - a.open) * 0.14)
    const c = i === steps - 1 ? a.end : round2(drift + wave)
    const o = round2(prev)
    const spread = Math.max(0.06, Math.abs(c - o) * 0.6)
    const h = round2(Math.max(o, c) + spread * (0.6 + ((i % 3) * 0.25)))
    const l = round2(Math.min(o, c) - spread * (0.5 + (((i + 1) % 3) * 0.2)))
    bars.push({
      t: new Date(openMs + i * 3 * 60_000).toISOString(),
      o,
      h,
      l,
      c,
      v: a.volBase + (i % 5) * 3_500,
    })
    prev = c
  }

  const priorOpenMs = openMs - 3 * 86_400_000
  const prior = Array.from({ length: 10 }, (_, i) => {
    const o = round2(a.prevLow + ((a.prevClose - a.prevLow) * i) / 10)
    const c = round2(i === 9 ? a.prevClose : o + (i % 2 === 0 ? 0.22 : -0.11))
    return {
      t: new Date(priorOpenMs + i * 30 * 60_000).toISOString(),
      o,
      h: round2(Math.max(o, c) + 0.18),
      l: round2(Math.min(o, c) - 0.16),
      c,
      v: a.volBase,
    }
  })

  const orBars = bars.slice(0, 5)
  const orHigh = round2(Math.max(...orBars.map((b) => b.h)))
  const orLow = round2(Math.min(...orBars.map((b) => b.l)))
  const vwapNow = round2(bars.reduce((s, b) => s + b.c, 0) / bars.length)

  return {
    symbol: sym,
    calendar: { openAt: `${session}T14:30:00.000Z`, closeAt, earlyClose: false },
    bars,
    prior,
    levels: {
      previousClose: a.prevClose,
      previousHigh: a.prevHigh,
      previousLow: a.prevLow,
      openingRange: { high: orHigh, low: orLow },
      vwapNow,
      typicalRange: round2(Math.max(1.2, (a.prevHigh - a.prevLow) * 1.15)),
      typicalSessions: 20,
    },
    feed: { state: 'LIVE' },
  }
}

/** Simulated entry trigger alert toast for Sample Day exploration. */
export function buildSampleTriggerAlert(sessionInput = null, idSuffix = '') {
  const session = sessionInput && /^\d{4}-\d{2}-\d{2}$/.test(sessionInput) ? sessionInput : '2026-12-22'
  return {
    id: idSuffix ? `sample_trigger:NVDA:${idSuffix}` : 'sample_trigger:NVDA',
    kind: 'trigger',
    symbol: 'NVDA',
    eventId: 'sample-nvda',
    price: 141.75,
    firedAt: `${session}T16:15:00.000Z`,
    feed: 'iex',
    sentence: 'NVDA hit $141.75 — your planned entry',
    ticket: 'BUY 36 NVDA LIMIT $141.72',
  }
}

function summarizeEventFills(fills = []) {
  let buyQty = 0
  let buyCost = 0
  let sellQty = 0
  let sellProceeds = 0
  for (const f of fills) {
    const q = Number(f.qty ?? 0)
    const p = Number(f.price ?? 0)
    if (f.side === 'buy') {
      buyQty += q
      buyCost += q * p
    } else if (f.side === 'sell') {
      sellQty += q
      sellProceeds += q * p
    }
  }
  const openQty = Math.max(0, buyQty - sellQty)
  const realizedPnlCents = sellQty > 0 && buyQty > 0
    ? Math.round((sellProceeds - (buyCost / buyQty) * sellQty) * 100)
    : 0
  return { buyQty, sellQty, openQty, realizedPnlCents }
}

function recomputeSampleRisk(day, events) {
  let realizedPnlCents = 0
  let tradesTaken = 0
  for (const ev of events) {
    const fills = ev.fills ?? []
    if (fills.length > 0) {
      tradesTaken += 1
      realizedPnlCents += summarizeEventFills(fills).realizedPnlCents
    }
  }
  const maxTrades = day.risk?.maxTradesPerDay ?? 3
  const dailyLoss = day.risk?.dailyLossLimitCents ?? 25_000
  const lossUsed = Math.max(0, -realizedPnlCents)
  return {
    ...day.risk,
    realizedPnlCents,
    tradesTaken,
    tradesLeft: Math.max(0, maxTrades - tradesTaken),
    lossBudgetLeftCents: Math.max(0, dailyLoss - lossUsed),
  }
}

/** Pure in-memory transition helper for Sample Day actions (zero network mutations). */
export function applySampleAction(day, action) {
  if (!day?.isSample || !action?.type) return day

  if (action.type === 'fill') {
    const events = (day.events ?? []).map((ev) => {
      if (ev.id !== action.eventId) return ev
      const existing = ev.fills ?? []
      const fill = {
        id: `sf-${Date.now()}-${existing.length}`,
        side: action.side,
        price: Number(action.price),
        qty: Number(action.qty),
        filledAt: day.now,
      }
      const fills = [...existing, fill]
      const { openQty } = summarizeEventFills(fills)
      const state = action.side === 'buy' ? 'in_trade' : (openQty <= 0 ? 'done' : 'in_trade')
      return { ...ev, state, fills }
    })
    return { ...day, events, risk: recomputeSampleRisk(day, events) }
  }

  if (action.type === 'undoFill') {
    const events = (day.events ?? []).map((ev) => {
      if (ev.id !== action.eventId) return ev
      const fills = (ev.fills ?? []).slice(0, -1)
      const { buyQty } = summarizeEventFills(fills)
      const state = fills.length === 0 || buyQty === 0 ? 'watching' : 'in_trade'
      return { ...ev, state, fills }
    })
    return { ...day, events, risk: recomputeSampleRisk(day, events) }
  }

  if (action.type === 'setState') {
    const events = (day.events ?? []).map((ev) => (ev.id === action.eventId ? { ...ev, state: action.state } : ev))
    return { ...day, events }
  }

  if (action.type === 'checkIn') {
    const events = (day.events ?? []).map((ev) => (ev.id === action.eventId ? { ...ev, checkIn: action.answer, checkInNote: action.note ?? null } : ev))
    return { ...day, events }
  }

  if (action.type === 'moveStop') {
    const events = (day.events ?? []).map((ev) => {
      if (ev.id !== action.eventId || !ev.current) return ev
      return { ...ev, current: { ...ev.current, stopPrice: String(action.stopPrice) } }
    })
    return { ...day, events }
  }

  if (action.type === 'plan') {
    const pred = (day.plan?.predictions ?? []).find((p) => p.id === action.predictionId)
    if (!pred) return day
    const existing = (day.events ?? []).find((ev) => ev.predictionId === pred.id)
    if (existing) return day
    const lv = pred.resolved ?? pred.rules ?? {}
    const entry = Number(lv.entry)
    const stop = Number(lv.stop)
    const riskPerShare = Math.abs(entry - stop)
    const riskCents = day.risk?.riskPerTradeCents ?? 10_000
    const sizedQty = Number.isFinite(entry) && Number.isFinite(stop) && riskPerShare > 0
      ? Math.max(1, Math.floor(riskCents / (riskPerShare * 100)))
      : 10
    const newEv = {
      id: `sample-ev-${pred.id}`,
      session: day.session,
      symbol: pred.symbol,
      kind: 'trade',
      state: 'watching',
      predictionId: pred.id,
      title: pred.title ?? 'Scheduled idea',
      current: {
        id: `sample-v-${pred.id}`,
        version: 1,
        author: 'user',
        mode: 'watching',
        triggerMode: 'cross',
        entryPrice: lv.entry != null ? String(lv.entry) : null,
        stopPrice: lv.stop != null ? String(lv.stop) : null,
        goalPrice: lv.goal != null ? String(lv.goal) : null,
        sizedQty,
        windowStartAt: pred.windowStartAt,
        windowEndAt: pred.windowEndAt,
        sizingInputs: { riskCents, riskStop: stop },
      },
      fills: [],
      alerts: [],
    }
    return { ...day, events: [...(day.events ?? []), newEv] }
  }

  return day
}
