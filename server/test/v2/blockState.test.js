import { describe, it, expect } from 'vitest'
import { BLOCK_STATE, canTransition, assertBlockTransition, IllegalBlockTransitionError, stateAfterFills, isFrozen } from '../../src/v2/blockState.js'

const S = BLOCK_STATE
const fill = (side, qty, { matchStatus = null, minute = 0 } = {}) => ({ side, qty, price: 100, filledAt: new Date(Date.UTC(2026, 11, 21, 15, minute)), supersededById: null, matchStatus })

const FILL_SHAPES = {
  none: [],
  open: [fill('buy', 10)],
  partly_sold: [fill('buy', 10), fill('sell', 4, { minute: 1 })],
  closed: [fill('buy', 10), fill('sell', 10, { minute: 1 })],
  untracked_only: [fill('sell', 10, { matchStatus: 'short_untracked' })],
  untracked_and_open: [fill('sell', 10, { matchStatus: 'untracked_exit' }), fill('buy', 5, { minute: 1 })],
  sell_without_buy: [fill('sell', 10)],
}

describe('block state table', () => {
  it('holds the user, worker and draft moves the desk makes', () => {
    for (const [from, to] of [
      [S.PLANNED, S.WATCHING], [S.WATCHING, S.PLANNED], [S.PLANNED, S.UNSCHEDULED], [S.UNSCHEDULED, S.PLANNED],
      [S.PLANNED, S.SKIPPED], [S.WATCHING, S.SKIPPED], [S.UNSCHEDULED, S.SKIPPED],
      [S.WATCHING, S.DONE], // worker: the window closed
      [S.UNSCHEDULED, S.ARCHIVED], [S.ARCHIVED, S.UNSCHEDULED], [S.UNSCHEDULED, S.CANCELLED], [S.ARCHIVED, S.CANCELLED], [S.ACTIVE_RULE, S.CANCELLED],
      [S.PLANNED, S.IN_TRADE], [S.WATCHING, S.IN_TRADE], [S.IN_TRADE, S.DONE], [S.DONE, S.IN_TRADE], [S.IN_TRADE, S.PLANNED],
    ]) expect(canTransition(from, to), `${from} → ${to}`).toBe(true)
  })

  it('refuses moves nothing on the desk makes', () => {
    for (const [from, to] of [
      [S.CANCELLED, S.PLANNED], [S.CANCELLED, S.IN_TRADE], [S.DONE, S.WATCHING], [S.SKIPPED, S.WATCHING],
      [S.ARCHIVED, S.IN_TRADE], [S.ACTIVE_RULE, S.IN_TRADE], [S.IN_TRADE, S.WATCHING], [S.PLANNED, 'nonsense'],
    ]) expect(canTransition(from, to), `${from} → ${to}`).toBe(false)
    expect(() => assertBlockTransition(S.CANCELLED, S.PLANNED)).toThrow(IllegalBlockTransitionError)
    expect(() => assertBlockTransition(S.CANCELLED, S.PLANNED)).toThrow(expect.objectContaining({ code: 'ILLEGAL_BLOCK_TRANSITION', from: 'cancelled', to: 'planned' }))
    expect(assertBlockTransition(S.PLANNED, S.WATCHING)).toBe(S.WATCHING)
  })
})

describe('stateAfterFills: the one rule for what a block’s fills imply', () => {
  const block = (state, origin = 'planned') => ({ state, origin })

  it('open → in_trade, every share sold → done, only untracked fills → done', () => {
    expect(stateAfterFills(block('watching'), FILL_SHAPES.open)).toBe(S.IN_TRADE)
    expect(stateAfterFills(block('in_trade'), FILL_SHAPES.partly_sold)).toBe(S.IN_TRADE)
    expect(stateAfterFills(block('in_trade'), FILL_SHAPES.closed)).toBe(S.DONE)
    expect(stateAfterFills(block('in_trade', 'unplanned_broker'), FILL_SHAPES.untracked_only)).toBe(S.DONE)
  })

  it('no fills: a held or finished block goes back to planned; an unplanned broker block is cancelled', () => {
    expect(stateAfterFills(block('in_trade'), [])).toBe(S.PLANNED)
    expect(stateAfterFills(block('done'), [])).toBe(S.PLANNED)
    expect(stateAfterFills(block('watching'), [])).toBe(S.WATCHING)
    expect(stateAfterFills(block('in_trade', 'unplanned_broker'), [])).toBe(S.CANCELLED)
  })

  it('never moves a cancelled or archived block', () => {
    for (const state of [S.CANCELLED, S.ARCHIVED]) {
      expect(isFrozen(state)).toBe(true)
      for (const fills of Object.values(FILL_SHAPES)) expect(stateAfterFills(block(state), fills)).toBe(state)
    }
  })

  it('every state it implies is a legal move from where the block is (settle can never throw)', () => {
    // An unplanned broker block is created in_trade and only ever moves on its fills: in_trade, done, cancelled.
    const reachable = { planned: Object.values(S), unplanned_broker: [S.IN_TRADE, S.DONE, S.CANCELLED] }
    for (const [origin, states] of Object.entries(reachable)) {
      for (const from of states) {
        for (const [shape, fills] of Object.entries(FILL_SHAPES)) {
          const to = stateAfterFills(block(from, origin), fills)
          expect(to === from || canTransition(from, to), `${from} (${origin}) + ${shape} → ${to}`).toBe(true)
        }
      }
    }
  })
})
