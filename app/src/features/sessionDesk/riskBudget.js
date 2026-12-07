const KEY = 'sessionDesk.riskBudgetUsd'

export function readRiskBudgetUsd() {
  const raw = localStorage.getItem(KEY)
  if (raw == null || raw === '') return null
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? value : null
}

export function writeRiskBudgetUsd(value) {
  if (value == null || value === '' || Number(value) <= 0) {
    localStorage.removeItem(KEY)
    return null
  }
  const next = Number(value)
  localStorage.setItem(KEY, String(next))
  return next
}
