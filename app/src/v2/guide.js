// Concise mechanical definitions for non-obvious calculated metrics shown inline beside labels.

export const GLOSS = Object.freeze({
  r: 'R is the planned risk per share (planned entry minus stop price). A +1R outcome equals the planned dollar risk.',
  openHeat: 'Open heat is the combined dollar loss across all open positions if every active stop price is reached.',
  slippage: 'Slippage is the per-share difference between your planned price and the fill price recorded from your broker.',
  mfeMae: 'Maximum Favorable Excursion (MFE) is the highest price reached while a position was open; Maximum Adverse Excursion (MAE) is the lowest.',
  fiveDay: 'The lowest low and highest high across the five regular trading sessions preceding this day.',
  typicalDay: 'The average daily high-to-low price range over the preceding 20 trading sessions.',
  fiveDayMove: 'The percentage change between the most recent closing price and the close five trading sessions earlier.',
  stepBack: 'After a losing exit is recorded, new watch alerts pause for the cooldown duration configured in Settings.',
  budget: 'Realized reflects today’s recorded losses; Active covers open and watching risk; Planned covers remaining scheduled windows. The daily loss limit is fixed per session and is not expanded by realized gains.',
  tilt: 'Tilt Tax records the portion of a realized loss that exceeds the trade’s original planned risk after widening a stop.',
  aeBackdrop: 'Multi-session Alpha Engine backdrop: validated 5-session 80% move range and historical base rate from daily bars (not a direction call). Separate from intraday IEX chart levels.',
  accountEquity: 'Account value is the total value of your connected brokerage account, including cash and open positions.',
  openPnl: 'Open profit and loss shows how much the open positions in this view are up or down based on the latest prices. It changes until the shares are sold.',
  realizedPnl: 'Completed profit and loss is the total money made or lost across trades where all shares have been closed.',
  winRate: 'Win rate is the percentage of completed trades that finished with a profit.',
  verification: 'Confirmed trades were matched directly from your connected brokerage account. Partially confirmed trades include both brokerage-confirmed and self-logged activity. Self-logged trades were recorded manually by you.',
})
