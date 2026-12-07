export const INSTRUMENTS = [
  {
    symbol: 'MNQ',
    label: 'MNQ · Micro E-mini Nasdaq-100 Futures',
    // Free TradingView embeds cannot load CME_MINI:MNQ1!; NAS100 tracks the same index levels.
    tvSymbol: 'FOREXCOM:NAS100',
    tvContract: 'CME_MINI:MNQ1!',
    chartNote: 'Live Nasdaq-100 market'
  },
  {
    symbol: 'MES',
    label: 'MES · Micro E-mini S&P 500 Futures',
    tvSymbol: 'FOREXCOM:SPX500',
    tvContract: 'CME_MINI:MES1!',
    chartNote: 'Live S&P 500 market'
  }
]

export function instrumentOf(symbol) {
  return INSTRUMENTS.find(item => item.symbol === symbol) ?? null
}

export function instrumentLabel(symbol) {
  return instrumentOf(symbol)?.label ?? symbol
}

export function tradingViewSymbol(symbol) {
  return instrumentOf(symbol)?.tvSymbol ?? `FOREXCOM:${symbol}`
}

export function tradingViewContract(symbol) {
  return instrumentOf(symbol)?.tvContract ?? `CME_MINI:${symbol}1!`
}
