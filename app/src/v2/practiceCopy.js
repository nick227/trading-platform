// Practice (MP2) in plain words, shared by the grid, Daily planning and the Trade screen. A practice plan is run by
// the simulator: it records simulated buys and sells only, never real trades. Pure; no React.
import { dollars, price } from './format.js'

export const isPractice = (e) => e?.current?.mode === 'practice' || Boolean(e?.practice)

const EXIT = { stop: 'stop', goal: 'target', sell_by: 'sell-by' }

/**
 * The status of a practice plan: { badge, text, tone, done }. Null for a plan that isn't practice.
 * `cond` is what it waits for ("Above $681.90").
 */
export function practiceStatus(e, cond = null) {
  if (!isPractice(e)) return null
  const p = e.practice
  if (p?.status === 'closed') {
    if (p.pnlCents == null) return { badge: 'Practice done', text: 'Practice · no live price to sell at', tone: 'muted', done: true }
    return { badge: 'Practice done', text: `Practice · ${dollars(p.pnlCents, { signed: true })} at ${EXIT[p.exitReason] ?? 'exit'}`, tone: p.pnlCents > 0 ? 'up' : p.pnlCents < 0 ? 'down' : 'muted', done: true }
  }
  if (p?.status === 'expired') return { badge: 'Expired', text: p.exitReason === 'unsized' ? 'Practice · no size, nothing simulated' : 'Practice · condition never met', tone: 'muted', done: true }
  if (p?.status === 'open') return { badge: 'Practicing', text: `Practicing · holding ${p.qty} from ${price(p.entryPrice)}`, tone: 'live', done: false }
  return { badge: 'Practicing', text: cond ? `Practicing · ${cond}` : 'Practicing', tone: 'live', done: false }
}

/** One sentence on what the simulator recorded, for the Trade screen. */
export function practiceSentence(e) {
  const p = e?.practice
  if (!p) return 'When the condition is met, the simulator records a buy at the live price and runs the stop, target and sell-by for you. Nothing real is bought.'
  if (p.status === 'expired') return p.exitReason === 'unsized' ? 'The condition was met, but this plan has no size, so nothing was simulated.' : 'The condition was never met, so nothing was simulated.'
  const bought = `Simulated buy: ${p.qty} shares at ${price(p.entryPrice)}`
  if (p.status === 'open') return `${bought}. The simulator sells at the stop, the target or the sell-by time.`
  if (p.exitPrice == null) return `${bought}. No live price came in before the sell-by time, so there is no result.`
  return `${bought}, sold at ${price(p.exitPrice)} (${EXIT[p.exitReason] ?? 'exit'}). Simulated result: ${dollars(p.pnlCents, { signed: true })}.`
}

/** How the simulator prices fills, from the record's own stated assumptions. */
export function practiceAssumptions(e) {
  const a = e?.practice?.assumptions ?? {}
  const friction = a.frictionPerShare ?? 0.02
  return `Simulated with live prices only, plus ${dollars(Math.round(friction * 100))} a share for spread and slippage (the same as Alpha Engine's tests).`
}
