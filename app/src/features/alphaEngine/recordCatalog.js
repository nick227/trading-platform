const PRICE = ['ticker', 'timeframe', 'timestamp', 'open', 'high', 'low', 'close', 'volume']

export const RECORD_GROUPS = [
  {
    title: 'Prices',
    section: 'market',
    items: [
      { label: 'Latest prices', file: 'latest-prices.csv', columns: PRICE, read: (data) => data?.prices },
      { label: 'Coverage by timeframe', file: 'price-coverage.csv', columns: ['timeframe', 'row_count', 'coverage_start', 'coverage_end'], read: (data) => data?.timeframes },
    ],
  },
  {
    title: 'Discovery',
    section: 'discovery',
    items: [
      { label: 'Screens', file: 'screens.csv', columns: ['strategy_type', 'candidate_count', 'max_score', 'threshold', 'as_of'], read: (data) => data?.strategies },
      { label: 'Candidates', file: 'candidates.csv', columns: ['as_of_date', 'symbol', 'strategy_type', 'score', 'reason'], read: (data) => data?.candidates },
      { label: 'Outcomes', file: 'outcomes.csv', columns: ['as_of_date', 'symbol', 'strategy_type', 'horizon_days', 'entry_close', 'exit_close', 'return_pct'], read: (data) => data?.outcomes },
      { label: 'Screen statistics', file: 'screen-statistics.csv', columns: ['computed_at', 'group_value', 'horizon_days', 'n', 'avg_return', 'win_rate'], read: (data) => data?.stats },
    ],
  },
  {
    title: 'Events',
    section: 'events',
    items: [
      { label: 'Incoming events', file: 'incoming-events.csv', columns: ['timestamp', 'source', 'tickers_json', 'text'], read: (data) => data?.raw_events },
      { label: 'Scored events', file: 'scored-events.csv', columns: ['primary_ticker', 'category', 'direction', 'materiality', 'confidence'], read: (data) => data?.scored_events },
      { label: 'Event outcomes', file: 'event-outcomes.csv', columns: ['primary_ticker', 'mra_score', 'return_1h', 'volume_ratio', 'direction'], read: (data) => data?.mra_outcomes },
    ],
  },
  {
    title: 'Predictions',
    section: 'predictions',
    items: [
      { label: 'Prediction history', file: 'prediction-history.csv', columns: ['timestamp', 'ticker', 'prediction', 'confidence', 'horizon', 'entry_price'], read: (data) => data?.records },
      { label: 'Forecast runs', file: 'forecast-runs.csv', columns: ['timeframe', 'prediction_start', 'prediction_end', 'created_at'], read: (data) => data?.runs },
    ],
  },
  {
    title: 'Strategies',
    section: 'strategies',
    items: [
      { label: 'Strategy list', file: 'strategies.csv', columns: ['name', 'version', 'track', 'status', 'active'], read: (data) => data?.definitions },
      { label: 'Accuracy history', file: 'accuracy-history.csv', columns: ['strategy_id', 'horizon', 'prediction_count', 'accuracy', 'avg_return'], read: (data) => data?.performance },
      { label: 'Results by market regime', file: 'regime-results.csv', columns: ['regime', 'prediction_count', 'accuracy', 'avg_return'], read: (data) => data?.regimes },
      { label: 'Promotions', file: 'promotions.csv', columns: ['created_at', 'strategy_id', 'event_type', 'prev_status', 'new_status'], read: (data) => data?.evolution },
    ],
  },
  {
    title: 'Consensus',
    section: 'consensus',
    items: [
      { label: 'Combined signals', file: 'combined-signals.csv', columns: ['ticker', 'regime', 'p_final', 'created_at'], read: (data) => data?.signals },
      { label: 'Rankings', file: 'rankings.csv', columns: ['ticker', 'score', 'conviction', 'regime', 'timestamp'], read: (data) => data?.rankings },
      { label: 'Recommendations', file: 'recommendations.csv', columns: ['ticker', 'action', 'confidence', 'score', 'horizon', 'as_of'], read: (data) => data?.recommendations },
    ],
  },
  {
    title: 'Models',
    section: 'ml',
    items: [
      { label: 'Model records', file: 'models.csv', columns: ['horizon', 'model_accuracy', 'baseline_accuracy', 'win_rate', 'operational_status', 'created_at'], read: (data) => data?.models },
    ],
  },
]

export const SYSTEM_ITEMS = [
  { label: 'Dataset inventory', file: 'dataset-inventory.csv', columns: ['name', 'present', 'row_count', 'as_of', 'dataset_status'], read: (data) => ({ dataset_status: data?.tables?.length ? 'current' : 'empty', rows: data?.tables ?? [] }) },
  { label: 'Monthly price history', file: 'monthly-prices.csv', columns: ['month', 'row_count'], read: (data) => ({ dataset_status: data?.coverage?.dataset_status, rows: data?.coverage?.months ?? [] }) },
  { label: 'Loop status', file: 'loop-status.csv', columns: ['loop_type', 'status', 'created_at'], read: (data) => data?.heartbeats },
]
