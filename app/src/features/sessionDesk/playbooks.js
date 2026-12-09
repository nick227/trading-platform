/**
 * Centralized Strategy Setups catalog.
 * Each setup defines its purpose, historical evidence status, and data limitations
 * in plain English—never presenting illustrative levels as trade recommendations.
 */
export const PLAYBOOKS = [
  {
    id: 'value_reclaim_mean_reversion',
    family: 'Mean Reversion',
    title: 'Reclaim',
    shortTag: 'Price recovery',
    summary: 'A price recovers above its recent average after previously falling below it.',
    measured: true,
    evidence: 'Measured on daily closes: SPY closes back above its 20-day average after closing below it.',
    limitation: 'Current evidence tracks daily closes only, not intraday reclaim speed. Diagram is illustrative only.',
    practiceSupported: true,
    relatedIds: ['liquidity_sweep_fade', 'failed_auction_reversal'],
    illustration: {
      kind: 'trade_setup',
      direction: 'long',
      path: 'M24 120 C48 150, 62 210, 78 228 C92 214, 104 188, 118 168 C136 140, 154 112, 176 92',
      arrow: '176,92 164,100 170,108',
      levels: [
        { role: 'target', y: 88, label: 'Illustrative target' },
        { role: 'zone', y: 148, height: 52, label: 'Illustrative entry zone' },
        { role: 'stop', y: 248, label: 'Illustrative stop' }
      ]
    }
  },
  {
    id: 'range_breakout_squeeze',
    family: 'Breakout & Trend',
    title: 'Breakout',
    shortTag: 'Range breakout',
    summary: 'Daily close moves beyond its 20-day high or low with wider range and heavier volume.',
    measured: true,
    evidence: 'Measured on daily closes: SPY closes beyond its 20-day high or low on wider range and heavier volume.',
    limitation: 'Does not track intraday volume expansion. Diagram is illustrative only.',
    practiceSupported: true,
    relatedIds: ['volatility_compression_coil', 'failed_auction_reversal'],
    illustration: {
      kind: 'trade_setup',
      direction: 'long',
      path: 'M24 200 C52 188, 72 170, 92 156 C108 168, 118 178, 132 166 C148 148, 162 118, 180 88',
      arrow: '180,88 168,96 174,104',
      levels: [
        { role: 'target', y: 72, label: 'Illustrative target' },
        { role: 'zone', y: 148, height: 44, label: 'Illustrative breakout' },
        { role: 'stop', y: 228, label: 'Illustrative stop' }
      ]
    }
  },
  {
    id: 'volatility_compression_coil',
    family: 'Volatility Regime',
    title: 'Volatility Compression',
    shortTag: 'Narrowing swings',
    summary: 'Five-day price swings narrow into the quietest 20% of the past 60 sessions.',
    measured: true,
    evidence: 'Measured on daily price ranges. The study shows how large later moves were, not which way they went.',
    limitation: 'Shows range expansion risk, not price direction.',
    practiceSupported: false,
    relatedIds: ['range_breakout_squeeze', 'opening_balance_rotation'],
    illustration: {
      kind: 'observational',
      path: 'M20 96 L56 220 L88 118 L118 196 L146 138 L172 170 L188 154',
      arrow: '188,154 176,148 178,160',
      levels: [
        { role: 'band', y: 126, height: 64, label: 'Tightening' },
        { role: 'reference', y: 158, label: 'Mid' }
      ]
    }
  },
  {
    id: 'liquidity_sweep_fade',
    family: 'Mean Reversion',
    title: 'Bounce',
    shortTag: 'Price reversal',
    summary: 'Intraday price dips below a prior session level and reverses upward during the day.',
    measured: false,
    evidence: 'Not measured. Confirming a bounce requires intraday price history that is not stored.',
    limitation: 'Intraday timing requires 5-minute bar data not tracked on this daily desk. Diagram is illustrative only.',
    practiceSupported: true,
    relatedIds: ['value_reclaim_mean_reversion', 'opening_balance_rotation'],
    illustration: {
      kind: 'trade_setup',
      direction: 'long',
      path: 'M20 96 C48 110, 68 138, 88 174 C100 198, 110 206, 124 184 C140 156, 156 122, 172 96',
      arrow: '172,96 160,104 166,112',
      levels: [
        { role: 'target', y: 88, label: 'Illustrative target' },
        { role: 'zone', y: 148, height: 52, label: 'Illustrative entry zone' },
        { role: 'stop', y: 248, label: 'Illustrative stop' }
      ]
    }
  },
  {
    id: 'failed_auction_reversal',
    family: 'Auction Failure',
    title: 'Rejection',
    shortTag: 'Failed breakout',
    summary: 'Intraday price breaks above a prior level and reverses back inside the range.',
    measured: false,
    evidence: 'Not measured. Confirming a rejection requires intraday price history that is not stored.',
    limitation: 'Intraday failed breakouts cannot be graded from daily closing bars alone. Diagram is illustrative only.',
    practiceSupported: true,
    relatedIds: ['value_reclaim_mean_reversion', 'range_breakout_squeeze'],
    illustration: {
      kind: 'trade_setup',
      direction: 'short',
      path: 'M24 150 C48 110, 70 72, 96 58 C112 72, 122 110, 134 148 C146 186, 158 220, 176 248',
      arrow: '176,248 168,234 160,242',
      levels: [
        { role: 'stop', y: 72, label: 'Illustrative stop' },
        { role: 'zone', y: 132, height: 52, label: 'Illustrative entry zone' },
        { role: 'target', y: 248, label: 'Illustrative target' }
      ]
    }
  },
  {
    id: 'opening_balance_rotation',
    family: 'Session Structure',
    title: 'Opening Balance',
    shortTag: 'Opening range',
    summary: 'The high-to-low price range established during the first hour of trading.',
    measured: false,
    evidence: 'Not measured. This setup requires opening-hour price history that is not stored.',
    limitation: 'Requires intraday opening-hour bars not stored on this daily desk.',
    practiceSupported: false,
    relatedIds: ['liquidity_sweep_fade', 'volatility_compression_coil'],
    illustration: {
      kind: 'observational',
      path: 'M20 156 C44 108, 66 108, 86 156 C106 204, 126 204, 148 156 C164 122, 174 128, 184 156',
      arrow: '184,156 174,146 172,158',
      levels: [
        { role: 'reference', y: 108, label: 'High' },
        { role: 'band', y: 108, height: 96, label: 'Opening range' },
        { role: 'reference', y: 204, label: 'Low' }
      ]
    }
  }
]

export const DEFAULT_PLAYBOOK = 'value_reclaim_mean_reversion'

export function playbookOf(id) {
  return PLAYBOOKS.find(item => item.id === id) ?? PLAYBOOKS[0]
}

export function playbookFamilies(items = PLAYBOOKS) {
  return [...new Set(items.map(item => item.family))]
}
