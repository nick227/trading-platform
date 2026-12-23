import { describe, it, expect } from 'vitest'
import { step, initialState, stateFromHistory, alertSentence } from '../../src/v2/alerts.js'

const block = { id: 'e1', versionId: 'v1', symbol: 'NVDA', entry: 138.4, stop: 136.9, goal: 141.4, triggerMode: 'cross',
  windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z', startBufferAt: null }
const at = (hhmmss) => `2026-12-21T${hhmmss}Z`

function run(b, obsList, st = initialState()) {
  const out = []
  for (const o of obsList) { const r = step(b, st, o); st = r.state; out.push(...r.events.map((e) => `${e.kind}${e.price != null ? '@' + e.price : ''}`)) }
  return { events: out, state: st }
}
const trade = (time, price, live = true) => ({ kind: 'trade', price, at: at(time), live })

describe('price-cross checker', () => {
  it('fires once on a cross up inside the window, then reports the goal', () => {
    const { events, state } = run(block, [
      trade('14:36:00', 138.0), trade('14:40:00', 138.5), trade('14:40:01', 138.3), trade('14:41:00', 139.0), trade('14:50:00', 141.5),
    ])
    expect(events).toEqual(['window_open', 'trigger@138.5', 'goal@141.5'])
    expect(state.phase).toBe('done')
  })

  it('needs to see the price below first (no fire when the window opens above)', () => {
    expect(run(block, [trade('14:36:00', 139.0), trade('14:37:00', 139.2)]).events).toEqual(['window_open'])
  })

  it('applies one tick of hysteresis', () => {
    // 138.395 is not a full tick below 138.40, so the later 138.40 is not a cross
    expect(run(block, [trade('14:36:00', 138.395), trade('14:36:01', 138.4)]).events).toEqual(['window_open'])
    expect(run(block, [trade('14:36:00', 138.39), trade('14:36:01', 138.4)]).events).toEqual(['window_open', 'trigger@138.4'])
  })

  it('reports the get-out after a trigger', () => {
    expect(run(block, [trade('14:36:00', 138.0), trade('14:37:00', 138.6), trade('14:38:00', 136.8)]).events)
      .toEqual(['window_open', 'trigger@138.6', 'stop@136.8'])
  })

  it('never fires outside the window or before the start buffer', () => {
    expect(run(block, [trade('14:30:00', 138.0), trade('14:34:00', 139.0)]).events).toEqual([])
    const buffered = { ...block, startBufferAt: at('14:45:00') }
    expect(run(buffered, [trade('14:36:00', 138.0), trade('14:40:00', 138.6), trade('14:44:00', 138.0), trade('14:46:00', 138.7)]).events)
      .toEqual(['window_open', 'trigger@138.7'])
  })

  it('does not trigger on stale prices and says so once', () => {
    expect(run(block, [trade('14:36:00', 138.0, false), trade('14:37:00', 139.0, false), trade('14:38:00', 138.0, false)]).events)
      .toEqual(['stale_feed'])
  })

  it('closes the window on a timer tick when nothing triggered', () => {
    expect(run(block, [trade('14:36:00', 138.0), { kind: 'tick', at: at('15:30:00'), live: true }]).events)
      .toEqual(['window_open', 'window_close'])
  })

  it('bar-close mode ignores trades and waits for a 1-minute close above', () => {
    const b = { ...block, triggerMode: 'bar_close' }
    const bar = (time, close) => ({ kind: 'bar', close, at: at(time), live: true })
    expect(run(b, [bar('14:36:00', 138.0), trade('14:36:30', 139.0), bar('14:37:00', 138.5)]).events)
      .toEqual(['window_open', 'trigger@138.5'])
  })

  it('is deterministic and resumes from history', () => {
    const obs = [trade('14:36:00', 138.0), trade('14:40:00', 138.5), trade('14:41:00', 136.0)]
    expect(JSON.stringify(run(block, obs))).toBe(JSON.stringify(run(block, obs)))
    expect(run(block, [trade('14:36:00', 138.0), trade('14:40:00', 138.5)], stateFromHistory(['window_open', 'trigger'])).events).toEqual([])
    expect(stateFromHistory(['trigger', 'goal']).phase).toBe('done')
  })

  it('writes alerts as plain sentences', () => {
    expect(alertSentence('trigger', { symbol: 'NVDA', price: 138.5 })).toBe('NVDA hit $138.50 — your entry price')
    expect(alertSentence('stale_feed', { symbol: 'NVDA' })).toBe('NVDA prices are delayed — not watching')
  })
})
