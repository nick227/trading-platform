export function rowSymbol(row) {
  if (typeof row === 'string') return row.toUpperCase().trim()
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
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.tickers) ? payload.tickers : []
  return list.map(item => typeof item === 'string' ? { symbol: item.toUpperCase().trim() } : item)
}

export function mergedSearch(apiRows, discovery, query, sector) {
  const q = String(query || '').trim().toLowerCase()
  const named = (Array.isArray(discovery?.discoveries) ? discovery.discoveries : []).filter(item => {
    if (!q) return false
    return rowSymbol(item).toLowerCase().includes(q) || rowName(item).toLowerCase().includes(q)
  })
  const bySymbol = new Map()
  for (const row of [...named, ...(Array.isArray(apiRows) ? apiRows : [])]) {
    const symbol = rowSymbol(row)
    if (!symbol) continue
    const prev = bySymbol.get(symbol)
    bySymbol.set(symbol, {
      ...(prev || {}),
      ...row,
      symbol,
      name: rowName(row) || rowName(prev)
    })
  }
  return searchRows([...bySymbol.values()], sector)
}
