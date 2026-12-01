/**
 * Sync is a broadcast. The recipient does not configure the broadcaster.
 * Sizing stays inside the existing paper-account ceiling and is not a setting.
 */
import { simulationStance } from './simulationStance.js'

export const PARTICIPATION_LIMIT = 'A synced paper fill uses a portion of your account. It does not copy their share count, and a sale cannot exceed shares you already hold.'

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
