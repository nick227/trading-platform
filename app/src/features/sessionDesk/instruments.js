export const INSTRUMENTS = [
  { symbol: 'MNQ', label: 'MNQ · Micro E-mini Nasdaq-100 Futures' },
  { symbol: 'MES', label: 'MES · Micro E-mini S&P 500 Futures' }
]

export function instrumentLabel(symbol) {
  return INSTRUMENTS.find(item => item.symbol === symbol)?.label ?? symbol
}
