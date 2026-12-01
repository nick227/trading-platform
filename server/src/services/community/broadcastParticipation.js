/**
 * Sync is a broadcast. The recipient does not configure the broadcaster.
 * Sizing stays inside the existing paper-account ceiling and is not a setting.
 */
import { simulationStance } from './simulationStance.js'

export const PARTICIPATION_LIMIT = 'A mirrored trade is a paper fill on your account. It uses a portion of your account, never their share count, and never your whole account. A sale cannot exceed shares you already hold. Their balance stays private, and yours stays private.'

export function broadcastStance() {
  return simulationStance(5, 5)
}

export function publicFill(fill) {
  return {
    id: fill.id,
    symbol: fill.ticker,
    side: fill.direction === 'sell' ? 'sell' : 'buy',
    quantity: Number(fill.filledQuantity ?? fill.quantity ?? 0),
    price: Number(fill.filledPrice ?? fill.price ?? 0),
    session: fill.simSession ?? (fill.filledAt ? new Date(fill.filledAt).toISOString().slice(0, 10) : null)
  }
}

export function isRebroadcast(fill) {
  return String(fill?.sourceId ?? '').startsWith('paper-sync:')
}
