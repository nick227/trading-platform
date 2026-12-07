import { instrumentOf } from './instruments.js'

export function entryMid(chart) {
  return (Number(chart.lockedZone.low) + Number(chart.lockedZone.high)) / 2
}

export function riskPerContract(symbol, chart) {
  const pointValue = instrumentOf(symbol)?.pointValue
  if (!pointValue || !chart) return null
  const pts = Math.abs(entryMid(chart) - Number(chart.hardInvalidation))
  if (!Number.isFinite(pts) || pts <= 0) return null
  return pts * pointValue
}

export function targetPerContract(symbol, chart) {
  const pointValue = instrumentOf(symbol)?.pointValue
  if (!pointValue || !chart) return null
  const pts = Math.abs(Number(chart.valueArea.poc) - entryMid(chart))
  if (!Number.isFinite(pts) || pts <= 0) return null
  return pts * pointValue
}

export function money(value) {
  if (value == null || !Number.isFinite(value)) return null
  return `$${Math.round(value).toLocaleString('en-US')}`
}

/** Suggested contracts from optional risk budget; null when unset or unsizable. */
export function suggestedContracts(riskBudgetUsd, riskPerCt) {
  if (riskBudgetUsd == null || riskBudgetUsd <= 0 || !riskPerCt || riskPerCt <= 0) return null
  const contracts = Math.floor(riskBudgetUsd / riskPerCt)
  return contracts >= 1 ? contracts : null
}

export function sizingChip(riskBudgetUsd, riskPerCt) {
  const contracts = suggestedContracts(riskBudgetUsd, riskPerCt)
  if (!contracts) return null
  return {
    label: 'Size',
    value: `${contracts} ct · ${money(contracts * riskPerCt)} @ ${contracts} ct`
  }
}

/** Signed dollar P&L; display-only — never posts to Portfolio cash. */
export function realizedUsd(symbol, direction, entryPrice, exitPrice, contracts = 1) {
  const pointValue = instrumentOf(symbol)?.pointValue
  const entry = Number(entryPrice)
  const exit = Number(exitPrice)
  const size = Number(contracts)
  if (!pointValue || !Number.isFinite(entry) || !Number.isFinite(exit) || !Number.isFinite(size) || size <= 0) {
    return null
  }
  const pts = direction === 'SHORT' ? entry - exit : exit - entry
  return pts * pointValue * size
}

export function moneySigned(value) {
  if (value == null || !Number.isFinite(value)) return null
  const rounded = Math.round(value)
  const abs = Math.abs(rounded).toLocaleString('en-US')
  if (rounded > 0) return `+$${abs}`
  if (rounded < 0) return `-$${abs}`
  return '$0'
}

export function ledgerLine(usd, realizedR) {
  const cash = moneySigned(usd)
  if (realizedR == null || realizedR === '' || Number.isNaN(Number(realizedR))) {
    return cash
  }
  const r = Number(realizedR)
  const rText = `${r > 0 ? '+' : ''}${r.toFixed(4)} R`
  return cash ? `${cash} · ${rText}` : rText
}
