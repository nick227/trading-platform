export function rowSymbol(row) {
  return String(row?.symbol ?? row?.ticker ?? '').toUpperCase().trim()
}

export function rowName(row) {
  return row?.name || ''
}

export function rowPrice(row) {
  if (row?.price === null || row?.price === undefined || row?.price === '') return null
  const num = Number(row.price)
  return Number.isFinite(num) ? num : null
}

export function rowChange(row) {
  if (row?.changePct === null || row?.changePct === undefined || row?.changePct === '') return null
  const num = Number(row.changePct)
  return Number.isFinite(num) ? num : null
}
