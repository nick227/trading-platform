export const MARKET_BENCHMARKS = [
  { symbol: 'SPY', label: 'S&P 500 ETF', tvSymbol: 'AMEX:SPY' },
  { symbol: 'QQQ', label: 'Nasdaq-100 ETF', tvSymbol: 'NASDAQ:QQQ' },
  { symbol: 'IWM', label: 'Russell 2000 ETF', tvSymbol: 'AMEX:IWM' }
]

export const INSTRUMENTS = [
  {
    symbol: 'MNQ',
    label: 'MNQ · Micro E-mini Nasdaq-100 Futures',
    pointValue: 2,
    // Free advanced-chart embeds reject CME_MINI:MNQ1!; NAS100 tracks the same index.
    tvSymbol: 'FOREXCOM:NAS100'
  },
  {
    symbol: 'MES',
    label: 'MES · Micro E-mini S&P 500 Futures',
    pointValue: 5,
    // Free advanced-chart embeds reject CME_MINI:MES1!; SPX500 tracks the same index.
    tvSymbol: 'FOREXCOM:SPX500'
  }
]

export function instrumentOf(symbol) {
  return INSTRUMENTS.find(item => item.symbol === symbol)
    ?? MARKET_BENCHMARKS.find(item => item.symbol === symbol)
    ?? null
}

export function instrumentLabel(symbol) {
  return instrumentOf(symbol)?.label ?? symbol
}

export function tradingViewSymbol(symbol) {
  return instrumentOf(symbol)?.tvSymbol ?? `AMEX:${symbol}`
}
