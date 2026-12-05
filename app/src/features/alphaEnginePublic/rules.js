/** Number formatting for /alpha-engine. */

export const money = (x) => `$${Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const dollars = (x) => `${x < 0 ? '−' : ''}$${Math.abs(Math.round(x)).toLocaleString('en-US')}`
export const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`
export const signedPct = (x, d = 1) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(d)}%`

/** Plain names for the pre-registered tests (engine names stay in Technical details). */
export const IDEA = {
  'short-term reversal (5d)': "Last week's losers bounce back",
  '1-day reversal': "Yesterday's losers bounce back",
  '1-month reversal': "Last month's losers bounce back",
  '12-1 momentum': "Last year's winners keep winning",
  '6-month momentum': "Last 6 months' winners keep winning",
  'low volatility': 'Steadier stocks do better',
  'low idiosyncratic volatility': 'Stocks that move less on their own do better',
  'lottery (MAX) effect': 'Stocks with one huge recent day do worse',
  'low beta': 'Stocks that move less with the market do better',
  'RSI(14) mean reversion': 'Oversold stocks bounce back',
  'proximity to 126-day high': 'Stocks near a 6-month high keep rising',
  'defensive + reversal composite': 'Steady stocks plus bounce-backs, combined',
  'ridge on within-date ranks': 'A simple model combining all of the above',
  'gradient boosting on within-date ranks': 'A machine-learning model combining all of the above',
}
export const ahead = (n) => (n <= 5 ? '1 week ahead' : n <= 21 ? '1 month ahead' : `${n} trading days ahead`)
