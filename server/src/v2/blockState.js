// The calendar block state machine. Pure; mirrors execution/orderStatus.js.
//
// Every move a block makes is in NEXT: the user's (Start watching, pause, skip, place on grid, delete), the
// worker's (a watching window closes → done), the draft sweeper's (archive / restore) and the trade ledger's
// (fills imply in_trade / done, or back to planned when they are removed). The ledger is the primary caller:
// ledger.settle() asserts every state change it writes against this table.

import { positionOf, UNTRACKED_MATCH } from './position.js'

export const BLOCK_STATE = Object.freeze({
  UNSCHEDULED: 'unscheduled', PLANNED: 'planned', WATCHING: 'watching', IN_TRADE: 'in_trade', DONE: 'done',
  SKIPPED: 'skipped', CANCELLED: 'cancelled', ARCHIVED: 'archived', ACTIVE_RULE: 'active_rule',
})
const S = BLOCK_STATE

/** Fills never move these: deleted and archived blocks, and Sit Out rules (which never hold a trade). */
const FROZEN = Object.freeze(new Set([S.CANCELLED, S.ARCHIVED, S.ACTIVE_RULE]))
export const isFrozen = (state) => FROZEN.has(state)

const NEXT = {
  // A broker fill can be reassigned onto any trade block of the same day, so in_trade / done are reachable
  // from every block that is still on the desk.
  [S.UNSCHEDULED]: [S.PLANNED, S.SKIPPED, S.ARCHIVED, S.CANCELLED, S.IN_TRADE, S.DONE],
  [S.PLANNED]: [S.WATCHING, S.UNSCHEDULED, S.SKIPPED, S.IN_TRADE, S.DONE],
  [S.WATCHING]: [S.PLANNED, S.SKIPPED, S.DONE, S.IN_TRADE],
  // planned: its fills were undone / reassigned away. cancelled: an unplanned broker block left with no fills.
  [S.IN_TRADE]: [S.DONE, S.PLANNED, S.CANCELLED],
  [S.DONE]: [S.IN_TRADE, S.PLANNED, S.CANCELLED],
  [S.SKIPPED]: [S.IN_TRADE, S.DONE],
  [S.ARCHIVED]: [S.UNSCHEDULED, S.CANCELLED],
  [S.ACTIVE_RULE]: [S.CANCELLED],
  [S.CANCELLED]: [],
}

export class IllegalBlockTransitionError extends Error {
  constructor(from, to) {
    super(`illegal block transition ${from} → ${to}`)
    this.code = 'ILLEGAL_BLOCK_TRANSITION'; this.from = from; this.to = to
  }
}

/** May a block move from → to? */
export function canTransition(from, to) {
  return (NEXT[from] ?? []).includes(to)
}

/** Throws IllegalBlockTransitionError; returns `to` when the move is legal. */
export function assertBlockTransition(from, to) {
  if (!canTransition(from, to)) throw new IllegalBlockTransitionError(from, to)
  return to
}

/**
 * The state a block's fills imply (the one rule; superseded fills must already be left out). Pure.
 *   Frozen blocks stay where they are.
 *   No fills: an unplanned broker block is cancelled; a held or finished block goes back to planned; any other
 *   block keeps its state (a watching block stays watching, an expired done block stays done).
 *   Only untracked fills (a broker short, an exit of earlier shares): done, the desk can't hold them.
 *   Otherwise the position decides: shares still held → in_trade, every share sold → done.
 */
export function stateAfterFills(event, fills = []) {
  const { state, origin } = event
  if (isFrozen(state)) return state
  if (!fills.length) {
    if (origin === 'unplanned_broker') return S.CANCELLED
    return state === S.IN_TRADE || state === S.DONE ? S.PLANNED : state
  }
  if (fills.every((f) => UNTRACKED_MATCH.includes(f.matchStatus))) return S.DONE
  const pos = positionOf(fills)
  if (!pos) return state // sales with no tracked buy: nothing the desk can hold
  return pos.openQty > 0 ? S.IN_TRADE : S.DONE
}
