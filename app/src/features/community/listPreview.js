import { POPULAR_TICKERS, SITE_PICKS } from '../assets/constants'

const NAMES = new Map([...POPULAR_TICKERS, ...SITE_PICKS].map(row => [row.ticker, row.name]))

export function companyName(symbol) {
  return NAMES.get(String(symbol || '').toUpperCase()) || '—'
}

export function withWeights(lines) {
  const totals = { buy: 0, sell: 0 }
  for (const line of lines) totals[line.side === 'sell' ? 'sell' : 'buy'] += Number(line.amount) || 0
  return lines.map(line => {
    const side = line.side === 'sell' ? 'sell' : 'buy'
    const total = totals[side]
    return { ...line, weight: total > 0 ? Math.round((Number(line.amount) / total) * 100) : 0 }
  })
}

/** What this published list can use on the reader's paper account. Nothing is ordered. */
export function previewLines(lines, { cash = 0, positions = [], orderCap = 0 } = {}) {
  let remaining = Number(cash) || 0
  const cap = Number(orderCap) || 0
  return (lines ?? []).map(line => {
    const proposed = Number(line.amount) || 0
    if (line.side === 'sell') {
      const held = positions.find(position => position.symbol === line.symbol)
      const room = Math.min(proposed, Number(held?.marketValue) || 0, cap)
      return { symbol: line.symbol, side: 'sell', amount: room }
    }
    const room = Math.min(proposed, remaining, cap)
    remaining -= room
    return { symbol: line.symbol, side: 'buy', amount: room }
  })
}
