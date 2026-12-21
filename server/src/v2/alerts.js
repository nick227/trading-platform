// Price-cross checker for Watching blocks (blueprint §7.2). Pure and deterministic: the same observations
// always produce the same events. Long-only: "Buy if it hits" is a cross up; then stop below / goal above.
//
// block: { id, versionId, symbol, entry, stop, goal, triggerMode: 'cross'|'bar_close', windowStartAt, windowEndAt, startBufferAt }
// state: { side: 'below'|'above'|null, phase: 'armed'|'triggered'|'done', opened, staleNotified }
// obs:   { kind: 'trade'|'bar'|'tick', price?, close?, at: Date|string|number, live: boolean }
// events: [{ kind: 'window_open'|'trigger'|'stop'|'goal'|'window_close'|'stale_feed', price, at }]
import { TICK } from './risk.js'

const t = (v) => (v == null ? null : v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v))
const num = (v) => (v == null || v === '' ? null : Number(v))

export function initialState({ triggered = false, done = false } = {}) {
  return { side: null, phase: done ? 'done' : triggered ? 'triggered' : 'armed', opened: false, staleNotified: false }
}

/** Phase from the alerts already recorded for a version, so a worker restart never fires twice. */
export function stateFromHistory(kinds) {
  const k = new Set(kinds)
  return initialState({ triggered: k.has('trigger'), done: k.has('stop') || k.has('goal') || k.has('window_close') })
}

export function step(block, state, obs) {
  const s = { ...state }
  const events = []
  if (s.phase === 'done') return { state: s, events }
  const at = t(obs.at)
  const start = t(block.windowStartAt)
  const end = t(block.windowEndAt)
  const buffer = t(block.startBufferAt)
  const entry = num(block.entry)
  const stop = num(block.stop)
  const goal = num(block.goal)
  const emit = (kind, price = null) => events.push({ kind, price, at: new Date(at) })

  if (s.phase === 'armed' && at >= end) {
    emit('window_close')
    s.phase = 'done'
    return { state: s, events }
  }
  if (obs.kind === 'tick') return { state: s, events }
  if (!obs.live) {
    if (!s.staleNotified && at >= start && at < end) { emit('stale_feed'); s.staleNotified = true }
    return { state: s, events }
  }
  s.staleNotified = false
  const price = num(obs.kind === 'bar' ? obs.close : obs.price)
  if (price == null || entry == null) return { state: s, events }

  if (!s.opened && at >= start) { s.opened = true; if (s.phase === 'armed') emit('window_open') }

  if (s.phase === 'armed') {
    const prevSide = s.side
    const countsForSide = block.triggerMode === 'bar_close' ? obs.kind === 'bar' : true
    if (countsForSide) {
      const crossed = prevSide === 'below' && price >= entry
      const inWindow = at >= start && at < end && (buffer == null || at >= buffer)
      if (crossed && inWindow) {
        emit('trigger', price)
        s.phase = 'triggered'
        s.side = 'above'
        return { state: s, events }
      }
      // One tick of hysteresis: only clearly below counts as below.
      if (price <= entry - TICK + 1e-9) s.side = 'below'
      else if (price >= entry) s.side = 'above'
    }
    return { state: s, events }
  }

  // triggered: the trade would be on; report the get-out or the goal (alert-only in Slice A).
  if (obs.kind === 'trade' || obs.kind === 'bar') {
    if (stop != null && price <= stop) { emit('stop', price); s.phase = 'done' }
    else if (goal != null && price >= goal) { emit('goal', price); s.phase = 'done' }
  }
  return { state: s, events }
}

const money = (v) => `$${Number(v).toFixed(2)}`

/** Plain-English line for an alert (§4.6). */
export function alertSentence(kind, { symbol, price, entry, stop, goal }) {
  switch (kind) {
    case 'trigger': return `${symbol} hit ${money(price ?? entry)} — your buy price`
    case 'stop': return `${symbol} dropped to ${money(price ?? stop)} — time to get out`
    case 'goal': return `${symbol} reached your goal ${money(price ?? goal)}`
    case 'window_open': return `${symbol} idea window is open — watching`
    case 'window_close': return `${symbol} window closed without hitting the buy price`
    case 'stale_feed': return `${symbol} prices are delayed — not watching`
    case 'armed': return `Started watching ${symbol}`
    case 'paused': return `Paused watching ${symbol}`
    case 'skipped': return `Skipped ${symbol}`
    default: return `${symbol}: ${kind}`
  }
}
