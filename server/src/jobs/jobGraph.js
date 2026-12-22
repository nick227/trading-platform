/**
 * Declared scheduling dependencies for Trading Platform's scheduled jobs (P4).
 *
 * Each job states when it runs, what it requires and from whom, and its retry policy:
 *   requires.alphaEngine  Alpha Engine outputs that must be available for the session (alpha-engine-session/v1
 *                         readiness: ready, on_request or artifact count as available)
 *   requires.sources      other sources the job reads itself, with their own freshness (not Alpha Engine)
 *   gate                  'readiness' → waits for the requirements with bounded retries, then gives up
 *                         'clock'     → runs at its time; requirements are reported, not waited for
 *   decides               'simulation' when the job can change a simulated decision or fill
 *
 * Clock-gated simulation jobs keep their timing: P4 reports their dependencies and records their executions but
 * does not move them (no simulation behaviour change). Only research jobs wait for readiness.
 *
 * Out of this graph, with their own schedules: Alpha Engine's nightly lifecycle and research publisher (Alpha Engine),
 * the market-data and simulation-processing interval loops (server), the worker's bot engine and order loop, and
 * the Session Desk (its own cadence; it does not call Alpha Engine).
 */
import { AI_FLEET_CLOCK } from '../services/ai/aiFleetClock.js'

const NY = 'America/New_York'
// Candidate minutes; the job runs only at 10 min after the open and 10 min before the close (half days: 12:50).
export const V2_FEED_HEALTH_CRON = Object.freeze(['40 9 * * 1-5', '50 12,15 * * 1-5'])

export const JOB_GRAPH = Object.freeze({
  ai_fleet_open: {
    title: 'AI fleet open pass (settle queued simulated orders)',
    cron: AI_FLEET_CLOCK.open.cron, timezone: AI_FLEET_CLOCK.timezone, gate: 'clock', decides: 'simulation',
    requires: { alphaEngine: ['session_close'], sources: [] }
  },
  regime_snapshot: {
    title: 'Regime snapshot (MarketRegime), read by the trend_filter rule',
    cron: '15 16 * * 1-5', timezone: NY, gate: 'clock', decides: 'simulation',
    requires: { alphaEngine: ['market_regime'], sources: [] },
    note: 'Runs before Alpha Engine ingests the day, so it captures the previous session; compared in shadow by regime_timing_shadow.'
  },
  ai_fleet_close: {
    title: 'AI fleet close pass (research and queue simulated orders)',
    cron: [AI_FLEET_CLOCK.close.cron, AI_FLEET_CLOCK.retry.cron], timezone: AI_FLEET_CLOCK.timezone, gate: 'clock', decides: 'simulation',
    requires: { alphaEngine: ['daily_bars', 'session_close', 'market_regime'], sources: [] },
    retry: { kind: 'second_pass', note: 'the 8:30 PM pass repeats the 6:30 PM pass; idempotent per session' }
  },
  research_workflows: {
    title: 'Platform analysts (Alpha Engine evidence)',
    cron: '30 19 * * 1-5', timezone: NY, gate: 'readiness', decides: null,
    requires: {
      alphaEngine: ['daily_bars', 'market_regime', 'price_range', 'strategy_forward_evaluation', 'expectation_grades',
        'base_rate_table', 'directional_hypotheses'],
      sources: []
    },
    retry: { attempts: 5, intervalMinutes: 30 },
    note: 'Grades due expectations, then runs the Alpha Engine analysts. Under the AD1 roster those analysts are paused (recorded as paused, not failed); grading still runs.'
  },
  original_source_research: {
    title: 'Original-source research (SEC filings and official macro releases; Eleanor, Maya, Adrian, Victor, Claire, Julian)',
    cron: '30 19 * * 1-5', timezone: NY, gate: 'clock', decides: null,
    requires: {
      alphaEngine: [],
      sources: [
        { id: 'sec_edgar', freshness: 'filings retrieved at run time, up to the session close' },
        { id: 'official_macro_releases', freshness: 'FRED/ALFRED, BLS, Treasury Fiscal Data and FOMC releases retrieved at run time (Victor)' }
      ],
      optional: {
        alphaEngine: ['security_metadata', 'macro_series', 'macro_regime_studies', 'industry_benchmarks',
          'commissioned_experiments', 'contradictions', 'discoveries'],
        note: 'issuer lookup (falls back to the local CIK directory); Victor reads Alpha Engine macro tables Claire its industry benchmarks, and Julian its completed experiments, contradictions and discoveries (offline research artifacts, not session calculations) and records a gap when they are unavailable. None of these gate the run.'
      }
    },
    note: 'Independent of Alpha Engine readiness: runs at its time for the exchange session even when Alpha Engine is late or down.'
  },
  regime_timing_shadow: {
    title: 'Regime timing comparison (observational)',
    cron: null, trigger: 'after research_workflows readiness', timezone: NY, gate: 'readiness', decides: null,
    requires: { alphaEngine: ['market_regime'], sources: [] },
    note: 'Reads the regime Alpha Engine reports after the session and compares it with the snapshot the trend_filter rule reads. Writes no MarketRegime row.'
  },
  research_partner_monitor: {
    title: 'Research Partner monitor (read-only evidence checks)',
    cron: '20 17 * * 1-5', timezone: NY, gate: 'clock', decides: null, optIn: 'ENABLE_RESEARCH_PARTNER_MONITORING',
    requires: { alphaEngine: [], sources: [] }
  },
  backfill_reconciler: {
    title: 'Backfill reconciler',
    cron: '0 2 * * *', timezone: NY, gate: 'clock', decides: null,
    requires: { alphaEngine: [], sources: [] }
  },
  v2_feed_health: {
    title: 'v2 price-worker health check (core 10 streaming, ≤ 30 IEX slots, overflow polled)',
    cron: V2_FEED_HEALTH_CRON, timezone: NY, gate: 'clock', decides: null,
    requires: { alphaEngine: [], sources: ['WorkerStatus', 'MarketFeedState'] }
  }
})

/** Alpha Engine readiness states that make an output available to a consumer. */
export const AVAILABLE_STATES = Object.freeze(['ready', 'on_request', 'artifact'])
