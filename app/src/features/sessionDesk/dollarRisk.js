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
