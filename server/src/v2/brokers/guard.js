/**
 * Missing-stop guard. Pure: protection is judged from the broker's open orders, and the alert schedule from the
 * previous guard state, so a restart never repeats or loses an alert.
 *
 * Protected means open stop orders at the broker cover every share on the protective side:
 *   long  → sell stop / stop_limit / trailing_stop (bracket and OCO legs included)
 *   short → buy  stop / stop_limit / trailing_stop
 * States: protected · partial (covers fewer shares) · wider (looser than the plan's get-out) · none.
 *
 * Schedule while not protected: nothing for 90 s (people place the stop right after the fill), then one alert
 * (kind no_stop, or stop_removed if a stop had been seen), then one reminder 5 minutes later. "I use a mental
 * stop" silences both; the desk banner stays. Becoming protected resets the cycle, so a stop that later
 * disappears alerts again.
 */
import { STOP_TYPES } from './adapter.js'

export const GUARD = Object.freeze({ graceMs: 90_000, reminderMs: 5 * 60_000, priceSlack: 0.01 })
export const PROTECTION = Object.freeze(['protected', 'partial', 'wider', 'none'])
/** AlertFire kinds the guard writes (feed 'broker'); the dispatcher sends them to push and to stop-alert webhooks. */
export const GUARD_KINDS = Object.freeze(['no_stop', 'stop_removed', 'no_stop_reminder'])

/** { protection, stopPrice, coveredQty } for one broker position (qty signed; negative = short). */
export function protectionOf(position, openOrders, { planStop = null } = {}) {
  const qty = Math.abs(Number(position.qty))
  const short = Number(position.qty) < 0
  const side = short ? 'buy' : 'sell'
  const stops = (openOrders ?? []).filter((o) => o.symbol === position.symbol && o.side === side && STOP_TYPES.includes(o.type))
  const coveredQty = stops.reduce((a, o) => a + (Number(o.qty) || 0), 0)
  const prices = stops.map((o) => o.stopPrice).filter((p) => p != null && Number.isFinite(Number(p))).map(Number)
  // The stop that would trigger last protects least: lowest for a long, highest for a short.
  const stopPrice = prices.length ? (short ? Math.max(...prices) : Math.min(...prices)) : null
  if (!stops.length || coveredQty <= 0) return { protection: 'none', stopPrice: null, coveredQty: 0 }
  if (coveredQty + 1e-9 < qty) return { protection: 'partial', stopPrice, coveredQty }
  if (planStop != null && stopPrice != null) {
    const p = Number(planStop)
    if (short ? stopPrice > p + GUARD.priceSlack : stopPrice < p - GUARD.priceSlack) return { protection: 'wider', stopPrice, coveredQty }
  }
  return { protection: 'protected', stopPrice, coveredQty }
}

/**
 * One guard step. prev: the stored BrokerPosition guard fields (or null for a new position).
 * Returns { state, alert: null | 'no_stop' | 'stop_removed' | 'no_stop_reminder', bannerDue }.
 */
export function guardStep(prev, { protection, now }) {
  const at = new Date(now)
  const p = prev ?? {}
  const base = { hadStop: Boolean(p.hadStop), unprotectedSince: p.unprotectedSince ?? null, alertedAt: p.alertedAt ?? null,
    remindedAt: p.remindedAt ?? null, mentalStopAt: p.mentalStopAt ?? null }
  if (protection === 'protected') {
    return { state: { ...base, hadStop: true, unprotectedSince: null, alertedAt: null, remindedAt: null }, alert: null, bannerDue: false }
  }
  // A stop covering some shares (partial / wider) still counts as "a stop was seen" for the removed message.
  const hadStop = base.hadStop || protection === 'partial' || protection === 'wider'
  const since = base.unprotectedSince ? new Date(base.unprotectedSince) : at
  const state = { ...base, hadStop, unprotectedSince: since }
  const bannerDue = at - since >= GUARD.graceMs
  if (!bannerDue || state.mentalStopAt) return { state, alert: null, bannerDue }
  if (!state.alertedAt) {
    state.alertedAt = at
    return { state, alert: protection === 'none' && base.hadStop ? 'stop_removed' : 'no_stop', bannerDue }
  }
  if (!state.remindedAt && at - new Date(state.alertedAt) >= GUARD.reminderMs) {
    state.remindedAt = at
    return { state, alert: 'no_stop_reminder', bannerDue }
  }
  return { state, alert: null, bannerDue }
}

/** Plain, factual banner copy for the desk. No advice beyond naming the gap. */
export function guardBanner({ symbol, qty, protection, stopPrice = null, planStop = null, mentalStopAt = null, short = false }) {
  const shares = `${Math.abs(Number(qty))} ${symbol} share${Math.abs(Number(qty)) === 1 ? '' : 's'}`
  const px = (v) => `$${Number(v).toFixed(2)}`
  if (mentalStopAt) return `Mental stop noted for ${shares} — no stop order at your broker. Recorded on today’s process dot.`
  const side = short ? 'buy stop' : 'stop'
  switch (protection) {
    case 'none': return `No ${side} at your broker for ${shares}.`
    case 'partial': return `Your broker ${side} covers only part of ${shares}.`
    case 'wider': return `Your broker stop ${px(stopPrice)} is looser than the plan’s get-out ${px(planStop)} for ${shares}.`
    default: return null
  }
}

/** Builds a clean stop-order ticket for thinkorswim / Schwab (or any broker) from an open position. Shared by the
 * desk banner and the Partner missing-stop card; the app imports it, so this file stays free of server-only imports. */
export function stopOrderTicket(position) {
  const absQty = Math.abs(Number(position?.qty ?? 0))
  if (!position?.symbol || !(absQty > 0)) return null
  const covered = Math.max(0, Number(position.coveredQty ?? 0))
  const shares = position.protection === 'partial' && covered < absQty
    ? Math.max(1, Math.round((absQty - covered) * 1000) / 1000)
    : absQty
  const side = position.short ? 'BUY TO COVER' : 'SELL'
  const sym = String(position.symbol).toUpperCase()
  const stopPx = position.planStop != null && Number.isFinite(Number(position.planStop))
    ? Number(position.planStop)
    : null
  return stopPx != null
    ? `${side} ${shares} ${sym} @ $${stopPx.toFixed(2)} STOP DAY`
    : `${side} ${shares} ${sym} STOP DAY`
}
