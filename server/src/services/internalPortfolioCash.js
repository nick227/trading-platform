/**
 * Opening cash for one internal portfolio.
 * Portfolio.cashBalance is the persisted figure, including zero.
 * External cash entries adjust that book. Fill debits are applied by the caller.
 * Process-wide SIM_STARTING_CASH is not an input.
 */
import { microsToDollars, toMicros } from '../domain/money.js'

export const EXTERNAL_CASH_ENTRY_TYPES = Object.freeze([
  'external_deposit',
  'external_withdrawal',
  'dividend',
  'adjustment'
])

export function persistedInternalCash(portfolio) {
  const cash = Number(portfolio?.cashBalance)
  if (!Number.isFinite(cash)) {
    throw new Error('Portfolio cashBalance is required')
  }
  return cash
}

export function externalCashMicros(entries) {
  let micros = 0n
  for (const entry of entries ?? []) {
    if (!EXTERNAL_CASH_ENTRY_TYPES.includes(entry.entryType)) continue
    micros += BigInt(entry.amountMicros ?? 0)
  }
  return micros
}

export async function loadExternalCashEntries(db, portfolioId) {
  if (typeof db?.portfolioCashEntry?.findMany !== 'function') return []
  return db.portfolioCashEntry.findMany({
    where: { portfolioId, entryType: { in: [...EXTERNAL_CASH_ENTRY_TYPES] } }
  })
}

/** Opening cash plus external cash entries, in dollars. Fills are not included. */
export async function internalBookCash(portfolio, db) {
  const entries = await loadExternalCashEntries(db, portfolio.id)
  return microsToDollars(toMicros(persistedInternalCash(portfolio)) + externalCashMicros(entries))
}
