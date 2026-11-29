const FINDINGS = [
  [/optimal vol \([^)]*\) \+ positive drift/i, 'Low volatility and rising prices'],
  [/optimal vol \([^)]*\) \+ negative drift/i, 'Low volatility and falling prices'],
  [/^drawdown \+ stabilization$/i, 'Price decline followed by stabilization'],
  [/depressed price \+ negative trend/i, 'Price is depressed and the recent trend is down'],
  [/lagging performance \+ undervaluation/i, 'Prices are lagging and the stock looks undervalued'],
  [/volume spike in lower liquidity/i, 'Trading volume spiked in a less liquid stock'],
  [/sniper_coil: compressed price/i, 'Compressed price, volatility, and volume during a fear regime'],
  [/volatility breakout \(([^,)]+) trend, ATR expansion/i, (trend) => `${trend.charAt(0).toUpperCase()}${trend.slice(1)} trend with expanding volatility`],
]

export function researchFinding(reason) {
  const text = String(reason ?? '').trim()
  for (const [pattern, finding] of FINDINGS) {
    const match = text.match(pattern)
    if (!match) continue
    return typeof finding === 'function' ? finding(match[1]) : finding
  }
  return text
}
