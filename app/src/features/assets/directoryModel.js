export function rowSymbol(row) {
  return String(row?.ticker ?? row?.symbol ?? row?.tkr ?? '').toUpperCase().trim()
}

export function rowName(row) {
  return row?.name || row?.companyName || row?.company_name || ''
}

export function rowPrice(row, quote) {
  const raw = quote?.price ?? quote?.last ?? row?.indicators?.price ?? row?.price ?? row?.last
  const num = Number(raw)
  return Number.isFinite(num) ? num : null
}

export function rowChange(row, quote) {
  const raw = quote?.dailyChangePct ?? quote?.changePct ?? quote?.change ?? row?.dailyChangePct ?? row?.changePct
  const num = Number(raw)
  return Number.isFinite(num) ? num : null
}

export function discoveryRows(discovery, sector) {
  const items = Array.isArray(discovery?.discoveries) ? discovery.discoveries : []
  if (!sector || sector === 'all') return items
  return items.filter(item => item.sector === sector)
}

export function searchRows(results, sector) {
  const items = Array.isArray(results) ? results : []
  if (!sector || sector === 'all') return items
  return items.filter(item => !item.sector || item.sector === sector)
}

export function quoteMap(payload) {
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.quotes) ? payload.quotes : []
  const next = {}
  for (const quote of list) {
    const symbol = rowSymbol(quote)
    if (symbol && !quote?.error) next[symbol] = quote
  }
  return next
}

export function tickerList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.tickers)) return payload.tickers
  return []
}
