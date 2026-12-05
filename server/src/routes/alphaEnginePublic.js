import { authenticate } from '../middleware/authenticate.js'
import { engineClient } from '../clients/engine.js'
import { valuePortfolio } from '../services/portfolioValuationService.js'

/**
 * Read-only Alpha Engine data for TradeLoom's /alpha-engine page.
 *   GET /stock/:ticker   public   research-context v1.2 for the latest engine session
 *   GET /accuracy        public   measured coverage of the weekly / monthly price ranges
 *   GET /evidence        public   research knowledge registry, base rates, regimes & lab governance
 *   GET /my-stocks       signed in  the user's holdings, each one's research-context, and portfolio risk
 * Nothing here writes to the engine. Each response carries only what the page shows.
 */
const TICKER = /^[A-Z][A-Z0-9.-]{0,9}$/
const TTL_MS = 10 * 60 * 1000
const MAX_HOLDINGS = 40

export function cache(ttl = TTL_MS, now = () => Date.now()) {
  const store = new Map()
  return async (key, load) => {
    const hit = store.get(key)
    if (hit && now() - hit.at < ttl) return hit.value
    const value = await load()
    store.set(key, { value, at: now() })
    return value
  }
}

export default async function alphaEnginePublicRoutes(app, opts = {}) {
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

  app.get('/stock/:ticker', async (request, reply) => {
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

  app.get('/laboratory', async (_request, reply) => {
    try {
      const data = await remember('laboratory', async () => {
        const loaders = {
          discoveries: engine.getResearchDiscoveries ? engine.getResearchDiscoveries({ limit: 100 }) : null,
          horizons: engine.getResearchHorizons ? engine.getResearchHorizons() : null,
          fundamentals: engine.getResearchFundamentals ? engine.getResearchFundamentals() : null,
          macro: engine.getResearchMacro ? engine.getResearchMacro() : null,
          graph: engine.getResearchGraph ? engine.getResearchGraph() : null,
          commissioned: engine.getCommissionedExperiments ? engine.getCommissionedExperiments({ limit: 40 }) : null,
          macroAnalogs: engine.getResearchAnalogs ? engine.getResearchAnalogs({ ticker: 'SPY', horizon: 21, top_k: 12, mode: 'macro' }) : null,
        }
        const keys = Object.keys(loaders)
        const settled = await Promise.allSettled(keys.map((k) => loaders[k] ?? Promise.resolve(null)))
        const result = { contract: 'tradeloom-public-laboratory/v1', partialFailures: [] }
        let okCount = 0
        keys.forEach((k, idx) => {
          const item = settled[idx]
          if (item.status === 'fulfilled' && item.value) {
            result[k] = item.value
            okCount += 1
          } else {
            result[k] = null
            if (loaders[k] !== null) result.partialFailures.push(k)
          }
        })
        if (okCount === 0) {
          throw Object.assign(new Error('all_laboratory_endpoints_failed'), { allFailed: true })
        }
        return result
      })
      return { data }
    } catch {
      return unavailable(reply)
    }
  })

  app.get('/analogs', async (request, reply) => {
    const rawTicker = String(request.query?.ticker ?? 'SPY').trim().toUpperCase()
    const rawMode = String(request.query?.mode ?? 'macro').trim().toLowerCase()
    const horizon = Number(request.query?.horizon ?? 21)
    const topK = Number(request.query?.top_k ?? 15)
    if (!TICKER.test(rawTicker)) return reply.code(400).send({ error: 'invalid_ticker' })
    if (!['ticker', 'macro'].includes(rawMode)) return reply.code(400).send({ error: 'invalid_mode' })
    if (![5, 21, 63].includes(horizon)) return reply.code(400).send({ error: 'invalid_horizon' })
    if (!Number.isInteger(topK) || topK < 5 || topK > 30) return reply.code(400).send({ error: 'invalid_top_k' })
    if (!engine.getResearchAnalogs) return unavailable(reply)
    try {
      const data = await remember(`analogs:${rawMode}:${rawTicker}:${horizon}:${topK}`, () =>
        engine.getResearchAnalogs({ ticker: rawTicker, mode: rawMode, horizon, top_k: topK })
      )
      return { data }
    } catch (err) {
      if (err?.statusCode === 422) return reply.code(422).send({ error: 'insufficient_history', detail: err.message })
      return unavailable(reply)
    }
  })

  app.get('/my-stocks', { preHandler: [authenticate] }, async (request, reply) => {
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
