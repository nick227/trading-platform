import { authenticate } from '../middleware/authenticate.js'
import { engineClient } from '../clients/engine.js'
import { valuePortfolio } from '../services/portfolioValuationService.js'
import { BoundedCache } from '../utils/boundedCache.js'
import defaultPrisma from '../loaders/prisma.js'
import { engineAvailability, latestRegimeSnapshot, regimeLag } from '../services/alphaEngineSessions.js'
import { tradingPlatformSecurityFlags } from '../services/securities/securityIdentity.js'
import { evidenceUsage } from '../services/evidence/evidenceUsage.js'
import { scheduleReport } from '../services/scheduling/scheduleReport.js'
import { stripWithdrawnRanges } from '../services/alphaEngine/rangeHorizons.js'

/**
 * Read-only Alpha Engine data for TradeLoom's /alpha-engine page.
 *   GET /stock/:ticker   public   research-context v1.2 for the latest engine session (deprecated, P8: no caller;
 *                                 the stock research file uses /stocks/:ticker/dossier)
 *   GET /accuracy        public   measured coverage of the weekly / monthly price ranges
 *   GET /evidence        public   research knowledge registry, base rates, regimes & lab governance
 *   GET /my-stocks       signed in  the user's holdings, each one's research-context, and portfolio risk
 *                                   (deprecated, P8: the page it served redirects to /portfolio)
 *   GET /sessions        public   recorded engine sessions (alpha-engine-session/v1), newest first
 *   GET /sessions/latest public   the newest session record, with the simulation's regime lag
 *   GET /sessions/:date  public   one session record
 *   GET /securities      public   canonical identity and coverage (alpha-engine-securities/v1), with Trading
 *                                 Platform's own simulation eligibility and Stocks directory membership
 *   GET /securities/:symbol public one security by any spelling
 *   GET /schedule        public   scheduling dependencies, readiness, freshness, execution history and the regime timing
 *                                 comparison (tradeloom-schedule/v1)
 *   GET /usage           public   observed use of Alpha Engine outputs (tradeloom-evidence-usage/v1): offered, cited
 *                                 and applied per output and session; counts only
 * Nothing here writes to the engine. Each response carries only what the page shows.
 */
const TICKER = /^[A-Z][A-Z0-9.-]{0,9}$/
const TTL_MS = 10 * 60 * 1000
const MAX_CACHE_ENTRIES = 500
const MAX_HOLDINGS = 40

export function cache(ttl = TTL_MS, now = () => Date.now(), maxSize = MAX_CACHE_ENTRIES) {
  const store = new BoundedCache({ maxSize, defaultTtlMs: ttl, now })
  return async (key, load) => {
    const hit = store.get(key)
    if (hit !== undefined) return hit
    const value = await load()
    store.set(key, value, ttl)
    return value
  }
}

/**
 * P8 retirement, step one of the P5 checks: no code calls these routes. They keep answering, mark themselves
 * deprecated and log each request, so the observation window can show whether anything outside the code still
 * calls them before they are removed.
 */
export const DEPRECATED_ROUTES = Object.freeze({
  '/stock/:ticker': '/api/alpha-engine/public/stocks/:ticker/dossier',
  '/my-stocks': '/api/portfolios',
})

function deprecated(route) {
  return async (request, reply) => {
    reply.header('Deprecation', 'true')
    reply.header('Link', `<${DEPRECATED_ROUTES[route]}>; rel="successor-version"`)
    request.log?.warn?.({ deprecatedRoute: `/api/alpha-engine/public${route}` }, 'deprecated Alpha Engine route called')
  }
}

export default async function alphaEnginePublicRoutes(app, opts = {}) {
  // Withdrawn range horizons (the 21-session band) never leave these routes, whatever the engine sends.
  app.addHook('preSerialization', async (_request, _reply, payload) => stripWithdrawnRanges(payload))
  const engine = opts.engine ?? engineClient
  const value = opts.valuePortfolio ?? valuePortfolio
  const remember = opts.cache ?? cache()

  const summary = () => remember('summary', () => engine.getResearchConsole('summary'))
  const session = async () => (await summary())?.lifecycle?.market_session ?? null
  const context = (ticker, s) =>
    remember(`ctx:${s}:${ticker}`, () => engine.getMarketResearchContext(ticker, s).catch((e) => {
      if (e?.statusCode === 404 || e?.statusCode === 422) return null
      throw e
    }))

  const unavailable = (reply) => reply.code(503).send({ error: 'alpha_engine_unavailable' })
  const db = opts.prisma ?? defaultPrisma
  const rememberSession = opts.sessionCache ?? cache(60 * 1000)
  const SESSION = /^\d{4}-\d{2}-\d{2}$/
  const engineDown = (reply, err) => reply.code(503).send({ error: 'alpha_engine_unavailable', engine: engineAvailability(err) })
  // Reporting only: the regime snapshot the trend_filter rule reads, against Alpha Engine's newest session.
  const simulationRegime = async (recordedSessions, latestMarketSession) => {
    try {
      const snapshot = await latestRegimeSnapshot(db)
      return regimeLag({ snapshot, recordedSessions, latestMarketSession })
    } catch {
      return null
    }
  }

  app.get('/sessions', async (request, reply) => {
    const limit = Math.max(1, Math.min(120, Number.parseInt(request.query?.limit, 10) || 20))
    const before = request.query?.before ? String(request.query.before) : undefined
    if (before && !SESSION.test(before)) return reply.code(400).send({ error: 'invalid_session' })
    try {
      const data = await rememberSession(`sessions:${limit}:${before ?? ''}`, () => engine.getSessions({ limit, before }))
      const regime = before ? null : await simulationRegime((data?.sessions ?? []).map((x) => x.session), data?.latest_session ?? null)
      return { data, tradingPlatform: { regime } }
    } catch (err) {
      return engineDown(reply, err)
    }
  })

  app.get('/sessions/latest', async (_request, reply) => {
    try {
      const data = await rememberSession('sessions:latest', () => engine.getLatestSession())
      const recorded = [data?.session, data?.previous_session].filter(Boolean)
      const regime = await simulationRegime(recorded, data?.freshness?.latest_market_session ?? data?.session ?? null)
      return { data, tradingPlatform: { regime } }
    } catch (err) {
      if (err?.statusCode === 404) return reply.code(404).send({ error: 'no_sessions' })
      return engineDown(reply, err)
    }
  })

  const SECURITY = /^[A-Za-z0-9^][A-Za-z0-9.=^/-]{0,19}$/
  const KINDS = new Set(['company', 'etf', 'index', 'future', 'crypto', 'other'])
  const bool = (v) => (v === 'true' ? true : v === 'false' ? false : undefined)
  const tpFlags = opts.securityFlags ?? (() => tradingPlatformSecurityFlags(db))

  const rememberSchedule = opts.scheduleCache ?? cache(60 * 1000)
  app.get('/schedule', async (request, reply) => {
    try {
      return { data: await rememberSchedule('schedule', () => scheduleReport({ prisma: db, engine })) }
    } catch (err) {
      request.log?.warn?.({ err: err.message }, 'schedule_report_failed')
      return reply.code(503).send({ error: 'schedule_unavailable' })
    }
  })

  const rememberUsage = opts.usageCache ?? cache(5 * 60 * 1000)
  app.get('/usage', async (request, reply) => {
    const n = Math.max(1, Math.min(30, Number.parseInt(request.query?.sessions, 10) || 10))
    try {
      return { data: await rememberUsage(`usage:${n}`, () => evidenceUsage(db, { sessions: n })) }
    } catch (err) {
      request.log?.warn?.({ err: err.message }, 'evidence_usage_failed')
      return reply.code(503).send({ error: 'usage_unavailable' })
    }
  })

  /**
   * Methods (P8 Validation): Alpha Engine's live calculation methods from its output inventory, replacing the
   * static "potions" list. Production, shadow and experimental session calculations and forward evaluations only;
   * reference datasets and findings live under Markets, Companies and Research. "usedFor" is Trading Platform's
   * declared use from the inventory's consumer list (observed use is Admin → Alpha Engine → Evidence usage).
   */
  app.get('/methods', async (_request, reply) => {
    try {
      const inv = await remember('methods', () => engine.getOutputs({ family: 'calculation' }))
      const STATUS = new Set(['production', 'shadow', 'experimental'])
      const CLASSES = new Set(['session_calculation', 'forward_evaluation'])
      // Market data feeds, not methods to validate; they are in the session record (Admin → Alpha Engine).
      const DATA = new Set(['daily_bars', 'live_bars', 'session_close', 'simulation_observation'])
      const methods = (inv?.outputs ?? [])
        .filter((o) => STATUS.has(o.status) && CLASSES.has(o.class) && !DATA.has(o.output_id))
        .map((o) => ({
          id: o.output_id, title: o.title, status: o.status, class: o.class, method: o.method ?? null,
          produces: o.produces ?? null, schedule: o.schedule ?? null, evidenceKind: o.evidence_kind ?? null,
          usedFor: [...new Set((o.consumers ?? []).map((c) => c.use).filter(Boolean))]
        }))
      return { data: { contract: inv?.contract ?? 'alpha-engine-outputs/v1', methods } }
    } catch (err) {
      return engineDown(reply, err)
    }
  })

  app.get('/securities', async (request, reply) => {
    const query = request.query ?? {}
    const scope = query.scope === 'observed' ? 'observed' : 'registry'
    if (query.kind && !KINDS.has(String(query.kind))) return reply.code(400).send({ error: 'invalid_kind' })
    const params = {
      scope,
      kind: query.kind ? String(query.kind) : undefined,
      listed: bool(query.listed),
      monitored: bool(query.monitored),
      q: query.q ? String(query.q).trim().slice(0, 40) : undefined,
      limit: Math.max(1, Math.min(500, Number.parseInt(query.limit, 10) || 200)),
      offset: Math.max(0, Number.parseInt(query.offset, 10) || 0)
    }
    try {
      const data = await rememberSession(`securities:${JSON.stringify(params)}`, () => engine.getSecurities(params))
      const flags = await tpFlags()
      const securities = (data?.securities ?? []).map((s) => ({ ...s, tradingPlatform: flags.for(s.symbol) }))
      return { data: { ...data, securities }, tradingPlatform: flags.summary }
    } catch (err) {
      return engineDown(reply, err)
    }
  })

  app.get('/securities/:symbol', async (request, reply) => {
    const symbol = String(request.params.symbol ?? '').trim()
    if (!SECURITY.test(symbol)) return reply.code(400).send({ error: 'invalid_symbol' })
    try {
      const data = await rememberSession(`security:${symbol.toUpperCase()}`, () => engine.getSecurity(symbol))
      const flags = await tpFlags()
      return { data: { ...data, tradingPlatform: flags.for(data?.symbol ?? symbol) } }
    } catch (err) {
      if (err?.statusCode === 404) return reply.code(404).send({ error: 'unknown_security', symbol })
      return engineDown(reply, err)
    }
  })

  app.get('/sessions/:session', async (request, reply) => {
    const s = String(request.params.session ?? '')
    if (!SESSION.test(s)) return reply.code(400).send({ error: 'invalid_session' })
    try {
      const data = await rememberSession(`session:${s}`, () => engine.getSession(s))
      return { data }
    } catch (err) {
      if (err?.statusCode === 404) return reply.code(404).send({ error: 'session_not_found', session: s })
      if (err?.statusCode === 422) return reply.code(400).send({ error: 'invalid_session' })
      return engineDown(reply, err)
    }
  })

  app.get('/stock/:ticker', { onRequest: [deprecated('/stock/:ticker')] }, async (request, reply) => {
    const ticker = String(request.params.ticker ?? '').trim().toUpperCase()
    if (!TICKER.test(ticker)) return reply.code(400).send({ error: 'invalid_ticker' })
    try {
      const s = await session()
      if (!s) return unavailable(reply)
      const ctx = await context(ticker, s)
      if (!ctx || ctx.status !== 'available') return reply.code(404).send({ error: 'no_engine_data', ticker })
      // The engine's own unusual-move flag (today's return vs the stock's 80% daily band) comes from
      // portfolio risk; a one-share request returns it for this ticker alone.
      const unusual = await remember(`um:${s}:${ticker}`, () => engine.getPortfolioRisk([{ ticker, shares: 1 }])
        .then((r) => r?.details?.positions?.[0]?.unusualMove ?? null).catch(() => null))
      return { data: { ...ctx, unusualMove: unusual } }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/accuracy', async (_request, reply) => {
    try {
      const s = await summary()
      const f = s?.price_range_forecasts
      if (!f) return unavailable(reply)
      const pick = (c) => ({ horizonSessions: c.horizon_sessions, coverage80: c.coverage80, ci95: c.coverage80_ci95 ?? null,
        testDates: c.test_dates ?? null, forecasts: c.forecasts ?? null, testWindow: c.test_window ?? null,
        coverage50: c.coverage50 ?? null, meanWidth80Pct: c.mean_width80_pct ?? null, computedAt: c.computed_at ?? null,
        status: c.status ?? null })
      // Live scoring backlog: ranges published but not yet a full week old (from the ranges job's status file).
      const scoring = await remember('ranges-task', () => engine.getResearchTask('ranges', { limit: 1 })
        .then((t) => t?.status_file?.evaluated ?? null).catch(() => null))
      return { data: { session: s.lifecycle?.market_session ?? null, target: 0.8,
        backtest: (f.historical_simulation ?? []).map(pick), live: (f.forward ?? []).map(pick),
        liveScoring: scoring && typeof scoring.pending === 'number' ? { scored: scoring.evaluated ?? 0, waiting: scoring.pending } : null } }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/evidence', async (_request, reply) => {
    try {
      let knowledge = null
      let fallback = null
      if (engine.getResearchKnowledge) {
        try {
          knowledge = await remember('knowledge', () => engine.getResearchKnowledge())
        } catch (err) {
          if (![404, 501].includes(err?.statusCode)) throw err
        }
      }
      const s = !knowledge || !knowledge.as_of_session ? await summary().catch(() => null) : null
      const latestSession = s?.lifecycle?.market_session ?? knowledge?.as_of_session ?? null
      if (!knowledge) {
        if (!s) return unavailable(reply)
        fallback = 'console_summary'
        const lab = s.research_lab || null
        const hypotheses = (lab?.hypotheses || []).map((h) => ({
          id: `pit:${h.id}`,
          category: 'directional_hypothesis',
          title: `${h.id}: ${h.name}`,
          status: h.supported ? 'supported' : 'unsupported',
          evidence_kind: h.evidence || 'historical_simulation',
          horizon_sessions: h.horizon_sessions ?? null,
          sample: { dates: h.dates ?? null, nonoverlapping_dates: h.nonoverlapping_dates ?? null },
          metrics: {
            rank_ic: h.rank_ic ?? null,
            ic_t_nw: h.ic_t_nw ?? null,
            p_holm: h.p_holm ?? null,
            min_detectable_ic_80pct_power: h.min_detectable_ic_80pct_power ?? null,
          },
          limitations: ['Survivorship-free historical panel simulation, not live trading.'],
          source_ref: `alpha-engine:pit-findings:${h.id}`,
        }))
        knowledge = {
          contract: 'alpha-engine-research-knowledge/v1',
          summary: {
            total_findings: hypotheses.length,
            directional_hypotheses_tested: hypotheses.length,
            directional_hypotheses_supported: hypotheses.filter((h) => h.status === 'supported').length,
            forward_strategies_validated: (s.headline?.items || []).length,
            forward_strategies_evaluated: (s.strategy_effectiveness?.forward || []).length,
            base_rate_cells: 0,
            base_rate_mean_differences: 0,
            base_rate_std_dispersion_differences: 0,
            closed_paths_count: 0,
            lab_experiments_recorded: 0,
          },
          findings: hypotheses,
          calibrated_ranges: {
            target_coverage: { coverage80: 0.8, coverage50: 0.5 },
            out_of_universe_simulation: {},
            production_calibration: s.price_range_forecasts || { historical_simulation: [], forward: [] },
          },
          base_rates: null,
          experiments: { holdout_governance: null, family_trials: [], closed_paths: [], recent_runs: [] },
          data_quality: lab?.data_quality || null,
          limitations: ['Served from /api/console/summary fallback; knowledge endpoint not yet active.'],
        }
      }
      const spyRegime = engine.getRegime
        ? await remember('regime:SPY', () => engine.getRegime('SPY').catch(() => null))
        : null
      const spyContext = latestSession && engine.getMarketResearchContext
        ? await context('SPY', latestSession).catch(() => null)
        : null
      return {
        data: {
          contract: knowledge.contract,
          session: latestSession ?? spyRegime?.asOf ?? null,
          fallback,
          summary: knowledge.summary ?? null,
          findings: knowledge.findings ?? [],
          calibratedRanges: knowledge.calibrated_ranges ?? null,
          baseRates: knowledge.base_rates ?? null,
          regime: spyRegime ?? spyContext?.regime ?? null,
          marketState: spyContext?.marketState ?? null,
          experiments: knowledge.experiments?.recent_runs ?? [],
          familyTrials: knowledge.experiments?.family_trials ?? [],
          closedPaths: knowledge.experiments?.closed_paths ?? [],
          holdoutGovernance: knowledge.experiments?.holdout_governance ?? null,
          dataQuality: knowledge.data_quality ?? null,
          limitations: knowledge.limitations ?? [],
        },
      }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/overview', async (_request, reply) => {
    try {
      const partialFailures = []
      const safe = async (name, fn) => {
        try {
          const val = await fn()
          if (val == null) partialFailures.push(name)
          return val
        } catch {
          partialFailures.push(name)
          return null
        }
      }
      const [s, knowledge, discoveries, graph, fundamentals, macro, evaluation, commissioned, macroAnalogs, syntheses, contradictions, refreshStatus] = await Promise.all([
        safe('summary', () => summary()),
        safe('knowledge', () => engine.getResearchKnowledge ? remember('knowledge', () => engine.getResearchKnowledge()) : null),
        safe('discoveries', () => engine.getResearchDiscoveries ? remember('discoveries:all', () => engine.getResearchDiscoveries({ limit: 100 })) : null),
        safe('graph', () => engine.getResearchGraph ? remember('graph:all', () => engine.getResearchGraph()) : null),
        safe('fundamentals', () => engine.getResearchFundamentals ? remember('fundamentals:all', () => engine.getResearchFundamentals()) : null),
        safe('macro', () => engine.getResearchMacro ? remember('macro:all', () => engine.getResearchMacro()) : null),
        safe('evaluation', () => engine.getResearchEvaluation ? remember('evaluation', () => engine.getResearchEvaluation()) : null),
        safe('commissioned', () => engine.getResearchExperiments ? remember('commissioned:all', () => engine.getResearchExperiments({ limit: 30 })) : null),
        safe('macroAnalogs', () => engine.getResearchAnalogs ? remember('analogs:macro:21', () => engine.getResearchAnalogs({ mode: 'macro', horizon: 21, top_k: 12 })) : null),
        safe('syntheses', () => engine.getResearchSyntheses ? remember('syntheses:all', () => engine.getResearchSyntheses()) : null),
        safe('contradictions', () => engine.getResearchContradictions ? remember('contradictions:all', () => engine.getResearchContradictions()) : null),
        safe('refreshStatus', () => engine.getResearchRefreshStatus ? remember('refresh-status', () => engine.getResearchRefreshStatus()) : null),
      ])
      if (partialFailures.length >= 11) return unavailable(reply)
      const latestSession = s?.lifecycle?.market_session ?? knowledge?.as_of_session ?? macroAnalogs?.as_of_session ?? null
      const openQuestions = (graph?.nodes ?? []).filter((n) => n.node_type === 'open_question').slice(0, 8)
      const featuredDiscoveries = (discoveries?.discoveries ?? [])
        .filter((d) => d.verdict === 'supported')
        .sort((a, b) => Math.abs(b.t_nw ?? 0) - Math.abs(a.t_nw ?? 0))
        .slice(0, 6)
      return {
        data: {
          contract: 'tradeloom-public-overview/v1',
          session: latestSession,
          partialFailures,
          discoveriesSummary: discoveries?.summary ?? null,
          featuredDiscoveries,
          syntheses: (syntheses?.syntheses ?? []).slice(0, 8),
          contradictions: (contradictions?.contradictions ?? []).slice(0, 8),
          refreshStatus: refreshStatus ?? knowledge?.metadata?.refresh_status ?? null,
          knowledgeSummary: knowledge?.summary ?? null,
          graphSummary: graph?.summary ?? null,
          openQuestions,
          commissioned: {
            count: commissioned?.count ?? 0,
            requests: (commissioned?.requests ?? []).slice(0, 12),
          },
          evaluationSummary: evaluation?.summary ?? null,
          calibratedRanges: knowledge?.calibrated_ranges ?? evaluation?.calibrated_ranges ?? null,
          baseRates: knowledge?.base_rates ?? evaluation?.base_rates ?? null,
          fundamentalsSummary: fundamentals?.summary ?? null,
          macroSeriesCount: (macro?.summary?.alfred_series_loaded ?? []).length,
          macroContrastsSupported: (macro?.regime_contrasts ?? []).filter((c) => c.verdict === 'supported').length,
          macroAnalogsSummary: macroAnalogs?.outcome_distribution ?? null,
          governance: discoveries?.governance ?? knowledge?.experiments?.holdout_governance ?? {
            holdout_used: false,
            agent_holdout_access: 'forbidden',
          },
          limitations: knowledge?.limitations ?? discoveries?.limitations ?? [],
        },
      }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/library', async (request, reply) => {
    try {
      if (!engine.getResearchLibrary) return unavailable(reply)
      const q = request.query?.q ? String(request.query.q).trim().slice(0, 120) : undefined
      const category = request.query?.category ? String(request.query.category).trim().slice(0, 64) : undefined
      const status = request.query?.status ? String(request.query.status).trim().slice(0, 64) : undefined
      const dataset = request.query?.dataset ? String(request.query.dataset).trim().slice(0, 64) : undefined
      const lane = request.query?.lane ? String(request.query.lane).trim().slice(0, 32) : undefined
      const limit = Math.min(250, Math.max(1, Number(request.query?.limit || 100) || 100))
      const offset = Math.max(0, Number(request.query?.offset || 0) || 0)
      const params = { q, category, status, dataset, lane, limit, offset }
      const key = `library:${JSON.stringify(params)}`
      const data = await remember(key, () => engine.getResearchLibrary(params))
      return { data }
    } catch (err) {
      if (err?.statusCode === 422) return reply.code(400).send({ error: 'invalid_library_query', detail: err.message })
      return unavailable(reply)
    }
  })

  app.get('/records/:id', async (request, reply) => {
    const id = String(request.params?.id ?? '').trim()
    if (!id || id.length > 160) return reply.code(400).send({ error: 'invalid_record_id' })
    try {
      if (!engine.getResearchRecord) return unavailable(reply)
      const data = await remember(`record:${id}`, () => engine.getResearchRecord(id))
      return { data }
    } catch (err) {
      if (err?.statusCode === 404) return reply.code(404).send({ error: 'record_not_found', id })
      return unavailable(reply)
    }
  })

  app.get('/pipeline', async (_request, reply) => {
    try {
      const partialFailures = []
      const safe = async (name, fn) => {
        try {
          const val = await fn()
          if (val == null) partialFailures.push(name)
          return val
        } catch {
          partialFailures.push(name)
          return null
        }
      }
      const [commissioned, graph, labLibrary] = await Promise.all([
        safe('commissioned', () => engine.getResearchExperiments ? engine.getResearchExperiments({ limit: 50 }) : null),
        safe('graph', () => engine.getResearchGraph ? remember('graph:open_q', () => engine.getResearchGraph({ node_type: 'open_question' })) : null),
        safe('labLibrary', () => engine.getResearchLibrary ? remember('library:lab_runs', () => engine.getResearchLibrary({ category: 'lab_experiment', limit: 60 })) : null),
      ])
      if (partialFailures.length === 3) return unavailable(reply)
      return {
        data: {
          contract: 'tradeloom-commissioned-pipeline/v1',
          partialFailures,
          openQuestions: graph?.nodes ?? [],
          commissioned: commissioned ?? { count: 0, requests: [], quotas: {}, governance: {} },
          completedLabRuns: labLibrary?.items ?? [],
        },
      }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/laboratory', async (_request, reply) => {
    try {
      const partialFailures = []
      const safe = async (name, fn) => {
        try {
          const val = await fn()
          if (val == null) partialFailures.push(name)
          return val
        } catch {
          partialFailures.push(name)
          return null
        }
      }
      const [discoveries, horizons, fundamentals, macro, graph, commissioned, macroAnalogs] = await Promise.all([
        safe('discoveries', () => engine.getResearchDiscoveries ? remember('discoveries:all', () => engine.getResearchDiscoveries({ limit: 100 })) : null),
        safe('horizons', () => engine.getResearchHorizons ? remember('horizons:all', () => engine.getResearchHorizons()) : null),
        safe('fundamentals', () => engine.getResearchFundamentals ? remember('fundamentals:all', () => engine.getResearchFundamentals()) : null),
        safe('macro', () => engine.getResearchMacro ? remember('macro:all', () => engine.getResearchMacro()) : null),
        safe('graph', () => engine.getResearchGraph ? remember('graph:all', () => engine.getResearchGraph()) : null),
        safe('commissioned', () => engine.getResearchExperiments ? remember('commissioned:all', () => engine.getResearchExperiments({ limit: 25 })) : null),
        safe('macroAnalogs', () => engine.getResearchAnalogs ? remember('analogs:macro:21', () => engine.getResearchAnalogs({ mode: 'macro', horizon: 21, top_k: 12 })) : null),
      ])
      if (partialFailures.length === 7) return unavailable(reply)
      return {
        data: {
          contract: 'tradeloom-public-laboratory/v1',
          partialFailures,
          discoveries,
          horizons,
          fundamentals,
          macro,
          graph,
          commissioned,
          macroAnalogs,
        },
      }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/analogs', async (request, reply) => {
    const mode = String(request.query?.mode || 'macro').toLowerCase()
    const symbol = String(request.query?.symbol || 'SPY').trim().toUpperCase()
    const horizon = Number(request.query?.horizon || 21)
    const topK = Math.min(40, Math.max(3, Number(request.query?.top_k || 15) || 15))
    if (!['macro', 'ticker'].includes(mode)) return reply.code(400).send({ error: 'invalid_mode' })
    if (!TICKER.test(symbol)) return reply.code(400).send({ error: 'invalid_ticker' })
    if (![5, 21, 63].includes(horizon)) return reply.code(400).send({ error: 'invalid_horizon' })
    try {
      if (!engine.getResearchAnalogs) return unavailable(reply)
      const data = await remember(`analogs:${mode}:${symbol}:${horizon}:${topK}`, () =>
        engine.getResearchAnalogs({ mode, ticker: symbol, horizon, top_k: topK }))
      return { data }
    } catch (err) {
      if (err?.statusCode === 422) return reply.code(400).send({ error: 'analog_query_rejected', detail: err.message })
      return unavailable(reply)
    }
  })

  app.get('/horizons', async (request, reply) => {
    try {
      if (!engine.getResearchHorizons) return unavailable(reply)
      const params = {
        ...(request.query?.horizon ? { horizon: Number(request.query.horizon) } : {}),
        ...(request.query?.asset_class ? { asset_class: String(request.query.asset_class).trim() } : {}),
        ...(request.query?.entity ? { entity: String(request.query.entity).trim().toUpperCase() } : {}),
      }
      const data = await remember(`horizons:${JSON.stringify(params)}`, () => engine.getResearchHorizons(params))
      return { data }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/fundamentals', async (request, reply) => {
    try {
      if (!engine.getResearchFundamentals) return unavailable(reply)
      const ticker = request.query?.ticker ? String(request.query.ticker).trim().toUpperCase() : undefined
      if (ticker && !TICKER.test(ticker)) return reply.code(400).send({ error: 'invalid_ticker' })
      const params = {
        ...(ticker ? { ticker, include_history: true } : {}),
        ...(request.query?.include_history ? { include_history: true } : {}),
      }
      const data = await remember(`fundamentals:${JSON.stringify(params)}`, () => engine.getResearchFundamentals(params))
      return { data }
    } catch (err) {
      if (err?.statusCode === 422) return reply.code(400).send({ error: 'unknown_ticker', detail: err.message })
      return unavailable(reply)
    }
  })

  app.get('/macro', async (request, reply) => {
    try {
      if (!engine.getResearchMacro) return unavailable(reply)
      const params = {
        ...(request.query?.regime_type ? { regime_type: String(request.query.regime_type).trim() } : {}),
        ...(request.query?.asset ? { asset: String(request.query.asset).trim().toUpperCase() } : {}),
        ...(request.query?.horizon ? { horizon: Number(request.query.horizon) } : {}),
      }
      const data = await remember(`macro:${JSON.stringify(params)}`, () => engine.getResearchMacro(params))
      return { data }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/graph', async (request, reply) => {
    try {
      if (!engine.getResearchGraph) return unavailable(reply)
      const params = {
        ...(request.query?.node_type ? { node_type: String(request.query.node_type).trim() } : {}),
        ...(request.query?.focus_node ? { focus_node: String(request.query.focus_node).trim() } : {}),
        ...(request.query?.family ? { family: String(request.query.family).trim() } : {}),
        ...(request.query?.status ? { status: String(request.query.status).trim() } : {}),
        ...(request.query?.depth ? { depth: Number(request.query.depth) } : {}),
      }
      const data = await remember(`graph:${JSON.stringify(params)}`, () => engine.getResearchGraph(params))
      return { data }
    } catch (err) {
      if (err?.statusCode === 422) return reply.code(400).send({ error: 'invalid_graph_query', detail: err.message })
      return unavailable(reply)
    }
  })

  app.get('/evaluation', async (_request, reply) => {
    try {
      if (!engine.getResearchEvaluation) return unavailable(reply)
      const data = await remember('evaluation', () => engine.getResearchEvaluation())
      return { data }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/industries', async (request, reply) => {
    try {
      if (!engine.getResearchIndustries) return unavailable(reply)
      const sector = request.query?.sector ? String(request.query.sector).trim().slice(0, 64) : undefined
      const tickers = request.query?.tickers ? String(request.query.tickers).trim().slice(0, 200) : undefined
      const limit = Math.min(200, Math.max(1, Number(request.query?.limit || 200) || 200))
      const params = { sector, tickers, limit }
      const data = await remember(`industries:${JSON.stringify(params)}`, () => engine.getResearchIndustries(params))
      return { data }
    } catch (err) {
      if (err?.statusCode === 422) return reply.code(400).send({ error: 'invalid_industries_query', detail: err.message })
      return unavailable(reply)
    }
  })

  app.get('/contradictions', async (request, reply) => {
    try {
      if (!engine.getResearchContradictions) return unavailable(reply)
      const kind = request.query?.kind ? String(request.query.kind).trim().slice(0, 64) : undefined
      const status = request.query?.status ? String(request.query.status).trim().slice(0, 64) : undefined
      const q = request.query?.q ? String(request.query.q).trim().slice(0, 120) : undefined
      const params = { kind, status, q }
      const data = await remember(`contradictions:${JSON.stringify(params)}`, () => engine.getResearchContradictions(params))
      return { data }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/syntheses', async (_request, reply) => {
    try {
      if (!engine.getResearchSyntheses) return unavailable(reply)
      const data = await remember('syntheses:all', () => engine.getResearchSyntheses())
      return { data }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/syntheses/:id', async (request, reply) => {
    const id = String(request.params?.id ?? '').trim()
    if (!id || id.length > 120) return reply.code(400).send({ error: 'invalid_synthesis_id' })
    try {
      if (!engine.getResearchSynthesis) return unavailable(reply)
      const data = await remember(`synthesis:${id}`, () => engine.getResearchSynthesis(id))
      return { data }
    } catch (err) {
      if (err?.statusCode === 404) return reply.code(404).send({ error: 'synthesis_not_found', id })
      return unavailable(reply)
    }
  })

  app.get('/stocks', async (_request, reply) => {
    try {
      if (!engine.getResearchStocks) return unavailable(reply)
      const data = await remember('stocks:directory', () => engine.getResearchStocks())
      return { data }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/stocks/:ticker/dossier', async (request, reply) => {
    const ticker = String(request.params?.ticker ?? '').trim().toUpperCase()
    if (!TICKER.test(ticker)) return reply.code(400).send({ error: 'invalid_ticker' })
    try {
      if (!engine.getResearchStockDossier) return unavailable(reply)
      const asOf = request.query?.as_of ? String(request.query.as_of).trim().slice(0, 10) : undefined
      const data = await remember(`dossier:${ticker}:${asOf ?? 'latest'}`, () => engine.getResearchStockDossier(ticker, asOf ? { as_of: asOf } : {}))
      return { data }
    } catch (err) {
      if (err?.statusCode === 404) return reply.code(404).send({ error: 'dossier_not_found', ticker })
      return unavailable(reply)
    }
  })

  app.get('/refresh-status', async (_request, reply) => {
    try {
      if (!engine.getResearchRefreshStatus) return unavailable(reply)
      const data = await remember('refresh-status', () => engine.getResearchRefreshStatus())
      return { data }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/my-stocks', { onRequest: [deprecated('/my-stocks')], preHandler: [authenticate] }, async (request, reply) => {
    let holdings
    try {
      const v = await value(request.user.id, {})
      holdings = (v?.positions ?? [])
        .filter((p) => Number(p.quantity) > 0 && TICKER.test(String(p.symbol ?? '').toUpperCase()))
        .slice(0, MAX_HOLDINGS)
        .map((p) => ({ ticker: String(p.symbol).toUpperCase(), shares: Number(p.quantity), price: p.price ?? null, marketValue: p.marketValue ?? null }))
    } catch {
      return reply.code(500).send({ error: 'holdings_unavailable' })
    }
    if (!holdings.length) return { data: { session: null, holdings: [], contexts: {}, portfolioRisk: null } }
    try {
      const s = await session()
      if (!s) return unavailable(reply)
      const entries = await Promise.all(holdings.map(async (h) => [h.ticker, await context(h.ticker, s).catch(() => null)]))
      const risk = await engine.getPortfolioRisk(holdings.map((h) => ({ ticker: h.ticker, shares: h.shares }))).catch(() => null)
      return { data: { session: s, holdings, contexts: Object.fromEntries(entries.filter(([, c]) => c?.status === 'available')), portfolioRisk: risk } }
    } catch {
      return unavailable(reply)
    }
  })
}
