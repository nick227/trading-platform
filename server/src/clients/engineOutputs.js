/**
 * What every Alpha Engine client method reads, and how Trading Platform uses it.
 *
 * Alpha Engine declares its outputs in its own inventory (alpha-engine `app/contracts/outputs.py`,
 * GET /api/outputs, alpha-engine-outputs/v1): each output is a *calculation* (repeated per security or
 * session, can go stale) or a *finding* (from an experiment, stays historical evidence), with a status.
 * This file is Trading Platform's side of that contract: one entry per `engineClient` method.
 *
 * Uses:
 *   application  can change a simulated decision, a fill, a valuation or the active universe
 *   research     offered to AI analysts or agents as citable context
 *   display      rendered on a page
 *   admin        Admin / operator views
 *   operational  health and task control; reads no output
 *
 * Rules (server/test/clients/engineOutputs.test.js):
 *   - every engineClient method has an entry;
 *   - application methods read only production calculations, or are marked `pendingRetirement`
 *     (legacy paths awaiting P5 dependency verification);
 *   - findings never reach an application method.
 *
 * See docs/architecture/ALPHA_ENGINE_INTEGRATION.md.
 */

/**
 * Snapshot of the Alpha Engine inventory (family, class, status). CI compares it to the recorded inventory
 * (server/test/fixtures/alpha-engine/outputs.v1.json, scripts/contracts/record_alpha_engine.py); when alpha-engine is
 * checked out beside, the recording is also compared to the live inventory. Class fixes the time anchor: session_calculation and forward_evaluation → as_of_session,
 * reference_dataset → vintage, study and synthesis → study_period.
 */
export const AE_OUTPUTS = Object.freeze({
  daily_bars: { family: 'calculation', class: 'session_calculation', status: 'production' },
  intraday_bars: { family: 'calculation', class: 'session_calculation', status: 'production' },
  daytrade_dayplan: { family: 'calculation', class: 'session_calculation', status: 'experimental' },
  daytrade_setup_outcomes: { family: 'calculation', class: 'forward_evaluation', status: 'experimental' },
  daytrade_earnings: { family: 'calculation', class: 'reference_dataset', status: 'production' },
  daytrade_setup_replays: { family: 'calculation', class: 'session_calculation', status: 'internal' },
  live_bars: { family: 'calculation', class: 'session_calculation', status: 'production' },
  session_close: { family: 'calculation', class: 'session_calculation', status: 'production' },
  simulation_observation: { family: 'calculation', class: 'session_calculation', status: 'production' },
  market_regime: { family: 'calculation', class: 'session_calculation', status: 'production' },
  price_range: { family: 'calculation', class: 'session_calculation', status: 'production' },
  price_range_etf_shadow: { family: 'calculation', class: 'session_calculation', status: 'shadow' },
  price_range_twopart_shadow: { family: 'calculation', class: 'session_calculation', status: 'shadow' },
  range_calibration_backtest: { family: 'calculation', class: 'session_calculation', status: 'production' },
  discovery_screens: { family: 'calculation', class: 'session_calculation', status: 'experimental' },
  technical_predictions: { family: 'calculation', class: 'session_calculation', status: 'experimental' },
  features: { family: 'calculation', class: 'session_calculation', status: 'internal' },
  research_publication: { family: 'calculation', class: 'session_calculation', status: 'production' },
  range_forward_coverage: { family: 'calculation', class: 'forward_evaluation', status: 'production' },
  strategy_forward_evaluation: { family: 'calculation', class: 'forward_evaluation', status: 'production' },
  expectation_grades: { family: 'calculation', class: 'forward_evaluation', status: 'production' },
  macro_series: { family: 'calculation', class: 'reference_dataset', status: 'production' },
  fundamentals: { family: 'calculation', class: 'reference_dataset', status: 'production' },
  industry_benchmarks: { family: 'calculation', class: 'reference_dataset', status: 'production' },
  base_rate_table: { family: 'calculation', class: 'reference_dataset', status: 'production' },
  macro_analog_archive: { family: 'calculation', class: 'reference_dataset', status: 'production' },
  macro_grading_series: { family: 'calculation', class: 'reference_dataset', status: 'production' },
  security_metadata: { family: 'calculation', class: 'reference_dataset', status: 'production' },
  directional_hypotheses: { family: 'finding', class: 'study', status: 'current' },
  discoveries: { family: 'finding', class: 'study', status: 'current' },
  investigations: { family: 'finding', class: 'study', status: 'current' },
  intraday_studies: { family: 'finding', class: 'study', status: 'current' }, // research-only (Phase 0); no consumer
  macro_regime_studies: { family: 'finding', class: 'study', status: 'current' },
  multi_horizon_studies: { family: 'finding', class: 'study', status: 'current' },
  lab_experiments: { family: 'finding', class: 'study', status: 'current' },
  fundamental_studies: { family: 'finding', class: 'study', status: 'current' },
  commissioned_experiments: { family: 'finding', class: 'study', status: 'current' },
  syntheses: { family: 'finding', class: 'synthesis', status: 'current' },
  contradictions: { family: 'finding', class: 'synthesis', status: 'current' },
  rankings: { family: 'calculation', class: 'session_calculation', status: 'legacy' },
  recommendations: { family: 'calculation', class: 'session_calculation', status: 'legacy' },
  consensus: { family: 'calculation', class: 'session_calculation', status: 'legacy' },
  ml_predictions: { family: 'calculation', class: 'session_calculation', status: 'legacy' },
  legacy_run_health: { family: 'calculation', class: 'session_calculation', status: 'legacy' },
  legacy_candidate_queue: { family: 'calculation', class: 'session_calculation', status: 'legacy' },
  meta_ranker_experiments: { family: 'calculation', class: 'session_calculation', status: 'legacy' },
  legacy_strategy_performance: { family: 'calculation', class: 'session_calculation', status: 'legacy' }
})

/** Alpha Engine derived views (assembled from outputs; each section keeps its source's family). */
export const AE_VIEWS = Object.freeze([
  'stock_dossier', 'stock_directory', 'research_knowledge', 'knowledge_graph', 'market_research_context',
  'console_summary', 'price_views', 'prediction_views', 'research_console', 'session_health', 'research_build_status',
  'session_record'
])

const m = (use, outputs = [], views = [], extra = {}) => Object.freeze({ use, outputs, views, ...extra })

export const ENGINE_METHOD_OUTPUTS = Object.freeze({
  // Application: simulation, valuation and the active universe
  getDailyBars: m('application', ['daily_bars']),
  getMarketDataObservations: m('application', ['daily_bars']),
  getSessionClose: m('application', ['session_close']),
  getSimulationObservation: m('application', ['simulation_observation']),
  getRegime: m('application', ['market_regime']),
  getHistory: m('application', ['daily_bars'], ['price_views']),
  getMarketDataCore: m('application', ['security_metadata']),
  syncMarketDataCoverage: m('application', ['security_metadata']),
  locateResearchPrediction: m('application', ['research_publication']),
  getRecommendationsLatest: m('application', ['recommendations'], [], { pendingRetirement: true, note: 'legacy botService live-broker path' }),

  // Research: AI analysts and agents (through the evidence gateway)
  getMarketResearchContext: m('research', ['base_rate_table', 'market_regime', 'price_range'], ['market_research_context']),
  getRegimeHistory: m('research', ['market_regime']),
  getPortfolioRisk: m('research', ['price_range']),
  gradeResearchChecks: m('research', ['expectation_grades']),
  getResearchKnowledge: m('research', ['directional_hypotheses', 'strategy_forward_evaluation', 'base_rate_table'], ['research_knowledge']),
  getResearchAnalogs: m('research', ['macro_analog_archive']),
  getResearchHorizons: m('research', ['multi_horizon_studies']),
  getResearchFundamentals: m('research', ['fundamentals', 'fundamental_studies']),
  getResearchIndustries: m('research', ['industry_benchmarks', 'fundamental_studies']),
  getResearchMacro: m('research', ['macro_regime_studies']),
  getResearchContradictions: m('research', ['contradictions']),
  getResearchSyntheses: m('research', ['syntheses']),
  getResearchSynthesis: m('research', ['syntheses']),
  getResearchStockDossier: m('research', [], ['stock_dossier']),
  getResearchExperiments: m('research', ['commissioned_experiments']),
  submitExperimentRequest: m('research', ['commissioned_experiments']),
  getExperimentRequest: m('research', ['commissioned_experiments']),

  // Display: pages
  // Also read by Julian (AD5, original-source quant) as research evidence.
  getResearchDiscoveries: m('display', ['discoveries']),
  getResearchGraph: m('display', [], ['knowledge_graph']),
  getResearchLibrary: m('display', [], ['research_knowledge']),
  getResearchRecord: m('display', [], ['research_knowledge']),
  getResearchEvaluation: m('display', ['range_calibration_backtest', 'lab_experiments']),
  getResearchStocks: m('display', [], ['stock_directory']),
  getResearchRefreshStatus: m('display', [], ['research_build_status']),
  // The inventory itself (AE lists /api/outputs as an operational endpoint): names and statuses only, no output's
  // values. Shown on Validation as "Methods".
  getOutputs: m('operational', [], [], { note: 'Validation methods list' }),
  getSessions: m('display', [], ['session_record']),
  getLatestSession: m('display', [], ['session_record']),
  getSession: m('display', [], ['session_record']),
  getSecurities: m('display', ['security_metadata']),
  getSecurity: m('display', ['security_metadata']),
  getTickers: m('display', ['security_metadata']),
  getCompany: m('display', ['security_metadata']),
  getQuote: m('display', ['daily_bars'], ['price_views']),
  getStats: m('display', ['daily_bars'], ['price_views']),
  getCandles: m('display', ['daily_bars'], ['price_views']),
  getBootstrapData: m('display', ['daily_bars', 'market_regime', 'security_metadata'], ['price_views']),
  getTickerAccuracy: m('display', ['technical_predictions'], ['prediction_views']),
  getTickerAttribution: m('display', ['technical_predictions'], ['prediction_views']),
  getPredictionContext: m('display', ['technical_predictions'], ['prediction_views']),
  // Kept: the analysts' historical-behaviour tool (ai/agentAnalyticalContext.js) still reads it (P5 audit).
  getTickerPerformance: m('display', ['legacy_strategy_performance'], [], { pendingRetirement: true, note: 'analyst historical-behaviour tool' }),

  // Admin
  getResearchConsole: m('admin', ['strategy_forward_evaluation', 'range_forward_coverage'], ['console_summary', 'research_console']),
  getPredictionTrace: m('admin', ['technical_predictions', 'research_publication'], ['prediction_views']),
  getResearchPublication: m('admin', ['research_publication']),
  // AD3 (Victor, original-source macro) reads macro_series rows as a reference dataset; no longer a retirement candidate.
  getResearchDataTable: m('research', ['macro_series'], [], { note: 'Victor macro workflow: macro_series table only' }),

  // Operational
  checkHealth: m('operational'),
  getHealth: m('operational'),
  getResearchTask: m('operational'),
  setResearchTaskEnabled: m('operational')
})

/**
 * The v2 desk's own Alpha Engine reads (clients/engine.js exports outside engineClient). Each names the payload contract
 * it accepts; the readers refuse any other version. Recorded payloads: server/test/fixtures/alpha-engine/*.v1.json.
 *
 * The day plan and its outcomes are `experimental` in Alpha Engine, and Alpha Engine's rule is that experimental
 * outputs never feed application paths. The desk therefore uses them for **display** only: suggestions a person reads,
 * alerts a person acts on, and SHADOW records that never reach a broker. Anything automatic (intent 'auto') must not
 * act on them until Alpha Engine promotes daytrade_dayplan to production (alpha-engine docs/contracts/OUTPUTS.md §5).
 */
export const V2_ENGINE_FETCHES = Object.freeze({
  fetchDayplan: { contract: 'alpha-engine-dayplan/v1', endpoint: '/api/daytrade/dayplan', outputs: ['daytrade_dayplan'], use: 'display' },
  fetchSetupOutcomes: { contract: 'alpha-engine-setup-outcomes/v1', endpoint: '/api/daytrade/outcomes', outputs: ['daytrade_setup_outcomes'], use: 'display' },
  fetchEarnings: { contract: 'alpha-engine-earnings/v1', endpoint: '/api/daytrade/earnings', outputs: ['daytrade_earnings'], use: 'display' },
})

/** True when an output may feed an application path (simulation, risk, valuation, active universe). */
export function isApplicationGrade(outputId) {
  const o = AE_OUTPUTS[outputId]
  return Boolean(o && o.family === 'calculation' && o.status === 'production')
}

/** The time a value of this class is anchored to (alpha-engine-outputs/v1). */
export const CLASS_ANCHOR = Object.freeze({
  session_calculation: 'as_of_session',
  forward_evaluation: 'as_of_session',
  reference_dataset: 'vintage',
  study: 'study_period',
  synthesis: 'study_period'
})
