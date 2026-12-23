// The user's own position on one idea, from the fills they reported (#17 partial exits). Pure, long-only.
//
// Average cost: split buy fills average into one cost per share; each sale realizes (sale − average cost) × shares
// sold. The idea is closed only when every share is sold. A single buy and a single sale give exactly the numbers
// the desk showed before scale-outs existed.

const at = (f) => new Date(f.filledAt).getTime()

/**
 * Fills that count toward positions, P&L, risk, Review and the process dots. Two kinds never do (Slice 1):
 * a manual fill superseded by the broker's own record, and a broker short or pre-existing holding the long-only
 * desk can't track ("short — not tracked", "untracked exit"). Pure.
 */
export const UNTRACKED_MATCH = Object.freeze(['short_untracked', 'untracked_exit'])
export const isTrackedFill = (f) => !f?.supersededById && !UNTRACKED_MATCH.includes(f?.matchStatus)
export const trackedFills = (fills = []) => (fills ?? []).filter(isTrackedFill)

/**
 * Held, partly sold, or closed. Fields kept from the single-fill version:
 *   qty (shares bought in total), buy (average buy), sell (average sale, only once closed), boughtAt, soldAt (last
 *   sale, only once closed), pnlCents (only once closed), r (only once closed).
 * Added for scale-outs: openQty, soldQty, avgSell, realizedCents, realizedR, lastSoldAt, closed, buys, sells.
 * Each sale: { qty, price, filledAt, fillId, realizedCents (that sale), closes (it sold the last share),
 * tradePnlCents (realized since the position was last flat, on the closing sale; else null) }.
 */
// Exact micro-shares (6 decimal places, matching TradeFill.qty Decimal(18, 6)) eliminate float drift
// (e.g. 0.1 + 0.2 - 0.3 === 0) without introducing any threshold that could close real fractional holdings.
const QTY_SCALE = 1_000_000
const toMicros = (q) => Math.round(Number(q) * QTY_SCALE)
const fromMicros = (m) => m / QTY_SCALE

export function positionOf(fills = [], entry = null, stop = null) {
  const ordered = trackedFills(fills).sort((a, b) => at(a) - at(b))
  const buys = ordered.filter((f) => f.side === 'buy')
  if (!buys.length) return null
  let heldM = 0; let cost = 0; let boughtM = 0; let buyValue = 0
  let soldM = 0; let sellValue = 0; let realized = 0; let sinceFlat = 0
  const sells = []
  for (const f of ordered) {
    const p = Number(f.price); const qM = toMicros(f.qty); const q = fromMicros(qM)
    if (qM <= 0) continue
    if (f.side === 'buy') {
      cost = (cost * heldM + p * qM) / (heldM + qM)
      heldM += qM; boughtM += qM; buyValue += p * q
    } else if (f.side === 'sell' && heldM > 0) {
      const sM = Math.min(qM, heldM)
      const s = fromMicros(sM)
      const r = (p - cost) * s
      realized += r; sinceFlat += r
      heldM -= sM; soldM += sM; sellValue += p * s
      const closes = heldM === 0
      sells.push({ qty: s, price: p, filledAt: f.filledAt, fillId: f.id ?? null, realizedCents: Math.round(r * 100), closes,
        tradePnlCents: closes ? Math.round(sinceFlat * 100) : null })
      if (closes) sinceFlat = 0
    }
  }
  if (boughtM === 0) return null
  const bought = fromMicros(boughtM)
  const held = fromMicros(heldM)
  const sold = fromMicros(soldM)
  const per = entry != null && stop != null ? Number(entry) - Number(stop) : null
  const closed = heldM === 0 && soldM > 0
  const avgSell = soldM > 0 ? sellValue / sold : null
  const realizedCents = Math.round(realized * 100)
  const realizedR = soldM > 0 && per > 0 ? realized / (per * bought) : null
  const lastSoldAt = sells.at(-1)?.filledAt ?? null
  return {
    qty: bought, openQty: held, soldQty: sold, closed,
    buy: buyValue / bought, avgSell, sell: closed ? avgSell : null,
    boughtAt: buys[0].filledAt, soldAt: closed ? lastSoldAt : null, lastSoldAt,
    realizedCents, realizedR, pnlCents: closed ? realizedCents : null, r: closed ? realizedR : null,
    buys: buys.map((f) => ({ qty: fromMicros(toMicros(f.qty)), price: Number(f.price), filledAt: f.filledAt })), sells,
  }
}

/** Dollars still at stake if the get-out hits: shares still open × (average buy − stop), never below 0. */
export function openRiskCents(pos, stop) {
  if (!pos || !(pos.openQty > 0) || stop == null || !Number.isFinite(Number(stop))) return 0
  return Math.max(0, Math.round((pos.buy - Number(stop)) * pos.openQty * 100))
}
