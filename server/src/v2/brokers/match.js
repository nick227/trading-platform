/**
 * Where an imported broker fill belongs on the desk. Pure: the caller loads the day's blocks and their fills.
 *
 * Order of rules (first that applies wins):
 *   1. Same broker order as a fill already imported → that block (partial fills of one order stay together).
 *   2. A short sale (side sell_short, or a sell while the broker shows the symbol short) → the open untracked short
 *      block for the symbol, else a new synthetic one. "Short — not tracked": counted toward the trade limit only.
 *   3. Buy: covers an open untracked short first; else the block whose manual buy it confirms (same symbol, price
 *      within 2%, within 15 min); else blocks whose window (±10 min) holds the fill time, or that already hold the
 *      symbol. One candidate → auto; several → nearest window, marked "ambiguous" (the desk asks "check this match").
 *   4. Sell: the block holding the open position (oldest first; several → ambiguous). No position and not short →
 *      an exit of shares bought before sync began ("untracked exit"), kept off positions, P&L and limits.
 *   5. Nothing matched → a synthetic unplanned block.
 */
import { positionOf } from '../position.js'

export const MATCH = Object.freeze({ windowBufferMs: 10 * 60_000, manualPricePct: 0.02, manualTimeMs: 15 * 60_000 })
export const ARMABLE = Object.freeze(['planned', 'watching', 'in_trade'])

const t = (d) => new Date(d).getTime()
const live = (fills) => (fills ?? []).filter((f) => !f.supersededById)

/** Shares still short on a block's untracked short fills (sold short minus bought back). */
export function openShortQty(fills) {
  let q = 0
  for (const f of live(fills)) {
    if (f.matchStatus !== 'short_untracked') continue
    q += f.side === 'sell' ? Number(f.qty) : -Number(f.qty)
  }
  return Math.max(0, q)
}

/** Milliseconds from the fill time to the block's window (0 inside it); Infinity with no window. */
export function windowDistance(version, at) {
  if (!version?.windowStartAt || !version?.windowEndAt) return Infinity
  const s = t(version.windowStartAt); const e = t(version.windowEndAt)
  return at < s ? s - at : at > e ? at - e : 0
}

/**
 * fill: normalized fill (side buy | sell | sell_short). events: the user's blocks for the fill's session, each
 * { id, symbol, kind, state, current, fills }. brokerShortSymbols: symbols the broker shows short now.
 * Returns { eventId | null, matchStatus, candidates: [eventId], synthetic: boolean }.
 */
export function matchFill(fill, events, { brokerShortSymbols = new Set() } = {}) {
  const at = t(fill.filledAt)
  const sym = fill.symbol
  const mine = (events ?? []).filter((e) => e.symbol === sym && e.kind === 'trade' && !['cancelled', 'archived'].includes(e.state))
  const result = (eventId, matchStatus, candidates = eventId ? [eventId] : []) => ({ eventId, matchStatus, candidates, synthetic: !eventId })

  // 1. Same broker order.
  if (fill.externalOrderId) {
    for (const e of mine) {
      const sibling = live(e.fills).find((f) => f.externalOrderId && f.externalOrderId === fill.externalOrderId)
      if (sibling) return result(e.id, sibling.matchStatus ?? 'auto')
    }
  }

  const shortOpen = mine.filter((e) => openShortQty(e.fills) > 0)
  const holding = mine.filter((e) => (positionOf(e.fills)?.openQty ?? 0) > 0)
    .sort((a, b) => t(positionOf(a.fills).boughtAt) - t(positionOf(b.fills).boughtAt))

  // 2. Short sales.
  const isShortSale = fill.side === 'sell_short' || (fill.side === 'sell' && !holding.length && brokerShortSymbols.has(sym))
  if (isShortSale) return shortOpen.length ? result(shortOpen[0].id, 'short_untracked') : result(null, 'short_untracked')

  if (fill.side === 'buy') {
    // 3a. Buying back an untracked short.
    if (shortOpen.length) return result(shortOpen[0].id, 'short_untracked')
    // 3b. Confirms a manual buy.
    const manual = mine
      .map((e) => ({ e, f: live(e.fills).filter((f) => f.source !== 'broker' && f.side === 'buy'
        && Math.abs(Number(f.price) - fill.price) <= MATCH.manualPricePct * fill.price && Math.abs(t(f.filledAt) - at) <= MATCH.manualTimeMs)
        .sort((a, b) => Math.abs(t(a.filledAt) - at) - Math.abs(t(b.filledAt) - at))[0] }))
      .filter((x) => x.f)
      .sort((a, b) => Math.abs(t(a.f.filledAt) - at) - Math.abs(t(b.f.filledAt) - at))
    if (manual.length === 1) return result(manual[0].e.id, 'auto')
    if (manual.length > 1) return result(manual[0].e.id, 'ambiguous', manual.map((x) => x.e.id))
    // 3c. Window (or already holding the symbol and still buying).
    const fits = mine.filter((e) => ARMABLE.includes(e.state) && !(positionOf(e.fills)?.soldQty > 0)
      && (windowDistance(e.current, at) <= MATCH.windowBufferMs || holding.includes(e)))
      .sort((a, b) => windowDistance(a.current, at) - windowDistance(b.current, at)
        || Math.abs(Number(a.current?.entryPrice ?? Infinity) - fill.price) - Math.abs(Number(b.current?.entryPrice ?? Infinity) - fill.price))
    if (fits.length === 1) return result(fits[0].id, 'auto')
    if (fits.length > 1) return result(fits[0].id, 'ambiguous', fits.map((e) => e.id))
    return result(null, 'unplanned')
  }

  // 4. Sells (side 'sell').
  if (holding.length === 1) return result(holding[0].id, 'auto')
  if (holding.length > 1) return result(holding[0].id, 'ambiguous', holding.map((e) => e.id))
  return result(null, 'untracked_exit')
}
