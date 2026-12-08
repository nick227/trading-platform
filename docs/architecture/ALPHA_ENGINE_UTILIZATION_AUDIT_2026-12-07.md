# Alpha Engine ↔ Trading Platform: integration and utilization audit

> **Correction (2026-12-08, P7):** where this audit says the SPY regime feeds the risk gate, read *the `trend_filter` rule*. In simulation the risk gate receives no regime. See ALPHA_ENGINE_INTEGRATION.md, "Correction (P7)".

**Date:** 2026-12-07 (Monday, before the open). **Scope:** read-only. No code, configuration, data or simulation behaviour
was changed.
**Code:** `alpha-engine@0a9bb7a` and `trading-platform@5323506c`, both equal to `origin/main`.
**Runtime:** production (Railway `tradeloom` / `staging`).

---

## 0. Answer first

1. **AE does run every session.** Its five-stage lifecycle completed for every session from 11-27 to 12-04:
   - market data;
   - discovery;
   - predictions;
   - price ranges;
   - forward evaluation.

   AE is not stalled. 12-04 was a Friday, so it is the latest completed session.
2. **TP consumes three AE outputs operationally:**
   - **Daily bars and session closes.** These drive fills, valuation and AI context (about 40 call sites).
   - **The SPY regime.** It feeds the risk gate.
   - **AE's own published research (`trend_momentum_v1`).** The "Alpha Research" bot consumes it, then rejects it every
     session by design: holdout precision is 48.1%, below the always-up baseline of 49.8%.

   Everything else AE produces reaches TP only as **display** (the `/alpha-engine` pages and the stock page band) or as
   **AI research context**.
3. **AI research consumption so far is one session.**
   - The analysts ran once: 2026-12-05 17:13 UTC, for session 12-04.
   - That run offered **110 evidence items** and the analysts cited **34**: 25 from AE and 9 from SEC filings.
   - The 25 AE citations came from four kinds of output only:
     - directional-hypothesis rejections (11);
     - base rates (6);
     - regime (4);
     - forward-strategy status (4).
   - **Never cited in production** (the readers for fundamentals, dossiers, analogs, horizons, macro, syntheses and
     contradictions shipped on 12-06, after that run):
     - fundamentals;
     - dossiers;
     - analogs;
     - horizons;
     - macro;
     - syntheses;
     - contradictions;
     - lab results;
     - grades.
4. **Expectation grades completed: 0.** Commissioned experiments ever requested: **0**.
5. **The AI personas' trade decisions carry no AE evidence.** I checked 73 decision and hold events since 11-26 from
   AI-configured bots: **none** contains an AE range, base rate or regime.
   - Across all bots, decision metadata mentions AE only for the Alpha Research bot's published-research trace.
6. **Most of the "research" layer is static.** It is JSON packaged on a developer machine, last rebuilt 12-06 06:59
   UTC, and shipped with each deploy. It is not computed in production.
   - Only the price ranges, the forward evaluation, discovery candidates, regime and bars are produced per session.
7. **The two security universes are the same list maintained twice, with different capabilities.**
   - AE's 154-symbol "core" and TP's static 155-symbol catalog differ only by a duplicate `BRKB`/`BRK-B`.
   - TP actually trades 10 symbols.
   - The two most-traded symbols in TP, **SPY and QQQ**, never get a production price range.
8. **Legacy outputs are still served and still fetched, though nothing current produces them:**
   - rankings;
   - recommendations;
   - consensus;
   - ML.

   Their source tables have been frozen since **2026-11-19**. The stock page requests a recommendation on every view
   (about 2.5 s on AE), then discards it.

**Bottom line for the redesign:** the AE tab's real, recurring content is small and specific:
- session lifecycle;
- data freshness;
- price ranges and their calibration;
- forward evaluation of its own strategies;
- what TP pulled and cited.

The rest is a static research archive with a build date.

---

## 1. Method and limits

- **AE runtime.** I read the production SQLite (`/data/alpha.db`, 897 MB) **read-only** (`mode=ro`) over `railway ssh`,
  along with these files and endpoints:
  - the stage status files (`/data/*-status.json`);
  - AE's own read API on `127.0.0.1:8090`, GET requests only.
- **TP runtime.** I ran `SELECT`-only queries on the production MySQL through the worker's Prisma client.
- **Code.** I mapped every `engineClient` method and every evidence-gateway reader to its callers. A call site I found
  this way is **implemented**. Only DB rows count as **observed**.
- **Limits:**
  - **No logs before the latest deploy.** Railway logs only reach back to the last deploy (12-07 06:20 UTC), so
    job-log evidence before that comes from DB rows, not logs.
  - **Lifecycle history is short.** The AE lifecycle log (`research_runs`) starts on 11-29 (session 11-27). For
    sessions 11-20 to 11-25 I rely on table timestamps.
  - **Offered items aren't broken down by kind.** `ResearchRun.evidenceCount` gives the total offered per run, so
    "offered" and "cited" can only be compared per run, not per kind.
  - **Probe scripts.** The read-only probes were kept outside the repo (workspace `audit-probes-2026-12-07/`) (`ae*.py` for AE, `tp*.mjs` for TP).

---

## 2. Architecture as observed

```
                         ┌───────────────────────── alpha-engine (Railway service) ──────────────────────────┐
  Alpaca/yfinance/FRED → │ LiveBarsScheduler 22:00 UTC (10 tickers)                                          │
                         │ LifecycleScheduler ≥22:00 UTC, 10-min ticks:                                      │
                         │   market_data → discovery → predictions → ranges → evaluation   (research_runs)   │
                         │ SQLite /data/alpha.db  (bars, features, ranges, predictions, outcomes, …)         │
                         │ findings_data/*.json   (static research archive, built locally, shipped by deploy)│
                         │ FastAPI read API :8090  (~60 endpoints)                                           │
                         └───────────────┬───────────────────────────────────────────────▲───────────────────┘
   research-publisher (cron */30) ───────┘ trend_momentum_v1 → POST /research/publications │
                                                                                         │ X-Internal-Key
                         ┌────────────────────────── trading-platform ───────────────────┴───────────────────┐
                         │ clients/engine.js (89 methods)                                                    │
                         │  ├─ operational: getDailyBars/getSessionClose/observations → fills, valuation, AI │
                         │  │               getRegime → MarketRegime (21:15 UTC cron) → risk gate            │
                         │  │               locateResearchPrediction → Alpha Research bot policy             │
                         │  ├─ evidence gateway (alphaEngineEvidenceGateway.js) → research workflows 19:30 ET│
                         │  │               → ResearchLedgerEvidence (cited only) → publications             │
                         │  └─ display: /api/alpha-engine/public/* (22 routes) → /alpha-engine pages         │
                         │ MySQL: ResearchRun, ResearchLedger*, BotEvaluation, Execution, MarketRegime, …    │
                         └───────────────────────────────────────────────────────────────────────────────────┘
```

**Runtime flags (AE):**

| Flag | Value |
|---|---|
| `ALPHA_RESEARCH_LIFECYCLE_ENABLED` | `true` |
| `ALPHA_LIVE_BARS_ENABLED` | `true` |
| `ALPHA_PIPELINE_ENABLED` | `false` (the legacy daily pipeline is off) |
| `ALPHA_SCHEDULER_ENABLED` | unset (off) |

**TP schedules:**

| Job | Schedule |
|---|---|
| Market data sync | every 5 min |
| Regime snapshot | 16:15 ET (21:15 UTC) |
| AI fleet | open and close passes |
| Research workflows | 19:30 ET, Mon–Fri |

---

## 3. The daily operating cycle (observed, session 12-04 → Monday 12-07)

| UTC time | System | What actually happened | Evidence |
|---|---|---|---|
| every 5 min | TP | `MarketDataJob` pulls observations for the 36-symbol active universe into `LiveQuote`; pushes coverage to AE | `MarketDataJob.lastSuccessAt` 12-07 12:56; AE `market_data_coverage` = 36 |
| 12-04 21:15 | TP | Regime snapshot (SPY) — **runs before AE has the day's bar**, so it stores the previous session | TP `MarketRegime` latest = 12-03; AE regime as of 12-04 |
| 12-04 22:00 | AE | Live bars for 10 tickers | `live-bars-status.json` |
| 12-04 22:07–22:10 | AE | market_data succeeded (session 12-04) | `research_runs` |
| 22:10:26–34 | AE | discovery: 2,152 scored, 139 candidates persisted | `discovery-status.json` |
| 22:10:34–37 | AE | predictions: 127 from 8 technical strategies (5 baseline strategies skipped: "needs intraday input") | `predictions-status.json` |
| 22:10:37–41 | AE | ranges: 278 production (139 tickers × 5d/21d) + 52 shadow; 278 earlier forecasts evaluated | `price-range-status.json` |
| 22:10:41–42 | AE | evaluation: 4 outcomes scored, 613 pending; **0 strategies validated → 0 consensus rows** | `evaluation-status.json` |
| every 30 min | AE publisher | `trend_momentum_v1` publication (3 accepted for 12-04) | `research_publications` |
| 12-05 00:30 (19:30 ET Fri) | TP | Research workflows scheduled — **no runs recorded at this time** | `ResearchRun` |
| 12-05 17:13–17:14 | TP | 8 analyst runs for session 12-04 (likely triggered manually or by the deploy), 15¢ | `ResearchRun` |
| 12-04 close / next open | TP | Rule bots: 13 orders admitted (queued for the 12-07 open); AI close pass: 7 errors (`research_claim_exists`: the JSON prompt bug fixed 12-05), 1 hold | `BotEvaluation` |
| 12-05, 12-06 22:00 | AE | Weekend: market_data ran again with no new session (re-fetched full windows, 118k bars "corrected" in the broad tier) | `research_runs`, `market-data-status.json` |

**Session completion for 12-04:**
- **Succeeded:** all 5 AE stages; the TP data pull; the research run; publication of 5 findings.
- **Failed:** the AI close pass (7 of 8).
- **Unchanged:** consensus (0 rows), rankings (frozen), recommendations (suppressed).
- **Never requested:**
  - commissioned experiments;
  - grade checks;
  - dossier, fundamentals, analogs, horizons, macro, syntheses and contradictions for analysts. These readers were
    deployed 12-06, after the run.

---

## 4. Session trace: the last 10 completed sessions

| Session | AE bars (tickers) | AE lifecycle | AE ranges (prod/shadow) | AE predictions | AE outcomes scored | AE publications | TP fills (session) | TP research runs | AE citations |
|---|---|---|---|---|---|---|---|---|---|
| 11-20 | 2,381 | — (not yet on) | — | 0 | — | 2 | 3 | 0 | 0 |
| 11-23 | 2,380 | — | — | 2 | — | 1 | 3 | 0 | 0 |
| 11-24 | 2,379 | — | — | 1 | — | 1 | 1 | 0 | 0 |
| 11-25 | 2,379 | — | — | 2 | — | 2 | 1 | 0 | 0 |
| 11-27 | 2,379 | complete (run 11-29) | 556 (v1 + v2) / 0 | 2 + 100 | 0 | 2 | 0 (2 cancelled 11-26) | 0 | 0 |
| 11-30 | 2,270 | complete | 278 / 0 | 89 | 0 | 1 | 1 | 0 | 0 |
| 12-01 | 2,267 | complete | 278 / 0 | 107 | 3 | 1 | 2 | 0 | 0 |
| 12-02 | 2,261 | complete | 278 / 52 | 95 | 5 | 1 | 0 | 0 | 0 |
| 12-03 | 2,258 | complete | 278 / 52 | 123 | 8 | 1 | 2 | 0 | 0 |
| 12-04 | 2,253 | complete | 278 / 52 | 130 | 4 | 3 | 13 queued | 8 | 25 |

Notes:
- **Prediction dates.** AE predictions are counted by timestamp date; the lifecycle writes them on the evening of the
  session.
- **Bar coverage fell by about 110 tickers** between 11-27 and 11-30 (2,379 → 2,270) and keeps slipping by roughly
  5 a day. The broad tier reports 47 symbols missing, including `MMC`, which TP lists. **The cause is unexplained.**
- **Bot evaluations are short-lived.** `BotEvaluation` rows exist only for 12-03 and 12-04, so evaluation records
  start there.

---

## 5. Output inventory: what AE produces and what TP does with it

Classification key:
- **Active:** changes a simulated decision or the ledger.
- **Display-only:** rendered on a page.
- **Context:** offered to an AI and citable.
- **Dormant:** wired, but with no runtime use.
- **Legacy:** the producer is off and the data is frozen.
- **Unused:** no consumer.

### 5.1 Produced per session (computed in production)

| Output | Calculation | Schedule | Storage | Endpoint | TP consumers (code) | Last generated | Last consumed | 10-session volume | Cited in AI research | Class |
|---|---|---|---|---|---|---|---|---|---|---|
| **Daily bars / session close** | Provider OHLCV; full-window refresh per tier (active 132, broad 2,158, macro) | Lifecycle ≥22:00 UTC + live bars 22:00 (10 tickers) | `price_bars` (2.03M rows) | `/market/daily-bars`, `/market/session-close`, `/api/history`, `/market-data/observations` | Fills (`InternalSimulatorProvider`, `simulatedBroker`), valuation, AI screener and context, platform results: ~40 call sites | 12-06 22:09 (no new session) | 12-07 12:56 (TP observation pull) | 2,253–2,381 tickers per session | Indirectly (regime and base rates) | **Active, essential** |
| **Simulation observations** | Session open/complete record for exchange-clock fills | Live bars | `simulation_observations_v1` (10 rows, 12-04 only) | `/market/simulation-observation` | `execution/simulation/ingestion.js` (only for queued exchange-clock orders) | 12-04 | **Never** (TP `SimulationObservation` = 0 rows; first due after the 12-07 close for 13 queued orders) | 10 | — | **Active-pending** (first exercise today) |
| **Market regime** | SPY close vs SMA20/SMA200 → `risk_on`/`risk_off` | On request from bars | Computed | `/regime/{t}`, `/regime/{t}/history` | `regimeSnapshotJob` → `MarketRegime` → worker `regimeAwareRisk`; botEngine per-ticker (trend filter); evidence gateway | 12-04 | TP snapshot 12-03 (**one session behind**: TP's cron runs 45 min before AE ingests) | TP: 9 snapshots total, SPY only | 4 citations | **Active** (with a timing defect) |
| **Price ranges** | `price_range/v2`: volatility-scaled quantiles, rolling calibration; 2 shadow variants (13 tickers) | Lifecycle `ranges` stage | `price_range_forecasts` (2,102), `price_range_calibration` (26) | Dossier, `/market/research-context`, console `forecasts`, `/portfolio/risk` | Stock page band (`/assets/:ticker` via dossier); evidence pack (`rangeText`); `/alpha-engine` pages; `/my-stocks`; `alphaEngineForecastEvidence` (AI evidence registry) | 12-04 (278) | Display: today (page loads in API logs). **No trading or risk consumer.** | 278 production per session (from 11-27), 52 shadow per session (from 12-02); 278 forward-evaluated (12-04) | Via base-rate records (6), no dedicated range citation | **Display + context** |
| **Range calibration** | Rolling backtest coverage | Same | `price_range_calibration` | `/research/evaluation`, console | `/alpha-engine` Accuracy/Evaluation tabs | 12-04: 5d coverage80 = **80.2%** (CI 77.0–83.4%), 21d = **78.8%** (CI 71.7–87.4%) | Display | 2–6 rows per session | 0 | **Display-only** |
| **Discovery candidates** | 7 rule screens over 2,298 symbols (`balance_sheet_survivor`, `silent_compounder`, …) | Lifecycle `discovery` | `discovery_candidates` (112k), `discovery_candidate_outcomes` | Console only (not `/research/discoveries`, which serves the static hypothesis file) | None in TP (`DiscoverySymbol` table empty) | 12-04 (139) | Only as forward-strategy status in research | 132–145 per session | 4 (`forward-strategy:discovery:*`, class `experimental`) | **AE-internal; context** |
| **Strategy predictions** | 8 technical strategies (Bollinger/RSI at 1/7/30d, breakout, cross-asset RS); **not ML** | Lifecycle `predictions` | `predictions` (4,835) | `/predictions/*`, console | `getPredictionTrace` (Admin), `/api/predictions`, research routes | 12-04 (127–130) | Admin views only | 89–130 per session | 0 | **Dormant for TP** |
| **Forward evaluation** | Scores matured predictions vs outcome; validation needs n ≥ 30 and ≥ 15 independent periods | Lifecycle `evaluation` | `prediction_outcomes` (1,850; 377 quarantined) | Console, `/predictions/scoreboard`, `/research/knowledge` | `/alpha-engine` Accuracy tab; knowledge reader | 12-04: 4 scored, 613 pending, **0 strategies validated** | Display; 4 citations | 0–8 scored per session | 4 | **Display + context** |
| **Published research (`trend_momentum_v1`)** | Holdout-evaluated momentum signal (the publisher worker) | Every 30 min | `research_publications` (17) | `/research/latest`, `/predictions/{id}/trace` | `botEngine.locateResearchPrediction` → `researchDecision` (Alpha Research bot) | 12-04 (3) | Every session (`BotEvaluation` `no_qualified_signal` / `below_min_confidence`) | 1–3 per session | 0 | **Active but structurally inert**: holdout precision 48.1% < 49.8% baseline, so the policy correctly never trades it |
| **Features** | `feature_snapshot` (63d return, 20d vol, 252d percentile, dollar volume, volume z) | Discovery stage | `feature_snapshot` (3.8M rows) | None directly | None | 12-04 (2,152) | — | 2,152–2,176 per session | 0 | **AE-internal** |
| **Macro series** | FRED/ALFRED series (12) | market_data stage | `macro_series` | `/research-data/freshness` | Display (freshness) | 12-04 (9 values) | Display | 7–10 values per session | 0 | **AE-internal / display** |

### 5.2 Static research archive (built locally, packaged in `app/research/findings_data/`, shipped by deploy)

All of these come from `refresh_status.json` (`mode: local_repackage`, generated 2026-12-06 06:59 UTC).
The recommended weekly cron (`0 11 * * 6 … incremental_refresh run`) **is not scheduled anywhere in production**.

| Output | What it is | Built | Endpoint | TP consumers | Consumed / cited | Class |
|---|---|---|---|---|---|---|
| **Directional findings** (`pit_findings.json`) | 16 directional hypotheses; 0 supported | 12-04 | `/research/knowledge` | Evidence pack (knowledge filter) | **11 citations**, all `rejected` (H01–H06, H10) | **Context: the most-cited AE output** |
| **Historical base rates** | **404 cells** (not tables): 80 with ≥30 episodes; 0 differ from normal in mean, 41 in dispersion; table as of **2026-05-27** (pit_v4) | 12-01 | `/market/research-context` (current state looked up in the historical table) | Evidence pack, agent tools | **6 citations** (SPY, MA, V, NVDA, ORCL, CRM); labelled with the session date, **not the table date** | **Context** |
| **Discovery hypotheses** | 42 tested: 11 supported, 24 not supported, 7 other | 12-05 | `/research/discoveries` | `/alpha-engine` Laboratory/Overview | 0 citations (gateway reader `fetchResearchDiscoveries` has no caller) | **Display-only** |
| **Fundamentals** | 120 companies, 11 sectors, 3,322 packaged filings (9,502 exist **only locally**), ≤28 periods each | 12-06 | `/research/fundamentals`, `/research/industries` | Companies tab; stock page company file; evidence pack (`fundamentalsItem`, since 12-06) | **0 citations** (reader deployed after the only run) | **Display; context (unexercised)** |
| **Stock dossier** | Fundamentals + sector percentiles + trailing behaviour + 21d range + applicable studies | Built per request | `/research/stocks/{t}/dossier` | Stock page (`/assets/:ticker`); evidence pack (`dossierItem`) | Display today; **0 citations** | **Display; context (unexercised)** |
| **Stock directory** | **170 = 120 with fundamentals + 37 range-only equities + 13 ETFs with neither** a filing nor a current range | Per request | `/research/stocks` | Companies tab | Display | **Display-only** |
| **Historical analogs** | Nearest past macro states (926-state archive; newest analog 2023-02) → outcome distribution | Per request | `/research/analogs` | Markets/Analogs tab; evidence pack (`analogsItem`) | 0 citations | **Display; context (unexercised)** |
| **Multi-horizon statistics** | 108 entity × horizon records, 18 benchmarks, 6 horizons | 12-06 | `/research/horizons` | Markets tab; evidence pack | 0 citations | **Display; context (unexercised)** |
| **Macro regimes** | 72 regime tables, 52 contrasts (**1** Holm-supported), 9 factor sensitivities | 12-05 | `/research/macro` | Markets tab; evidence pack | 0 citations | **Display; context (unexercised)** |
| **Syntheses / contradictions / investigations** | 7 / 7 / 9 (2 supported) | 12-06 | `/research/syntheses`, `/research/contradictions` | Research tab; evidence pack (by persona topic) | 0 citations | **Display; context (unexercised)** |
| **Knowledge graph / library** | 182 nodes / 286 edges; 176 library items (145 negative or inconclusive) | Per request | `/research/graph`, `/research/library` | Library tab; Pipeline | Display | **Display-only** |
| **Lab ledger** | 45 experiments, 10 family trials, 2 closed paths | 12-06 | `/research/knowledge`, `/research/evaluation` | Evaluation tab | Display | **Display-only** |

### 5.3 Request/response services

| Output | Status | Evidence |
|---|---|---|
| **Expectation grades** (`POST /research/grade-checks`) | Built on both sides; **0 completed grades** | No `alpha-engine-grade` revisions; the 4 scheduled watch items have `dueSession = null` |
| **Commissioned experiments** (`/research/experiments/requests`) | Built on both sides; **0 requests ever** | AE `commissioned_experiments` = 0; `/experiments/requests` count = 0 |
| **Portfolio risk** (`POST /portfolio/risk`) | Called by agent tools and `/my-stocks`; not by the risk gate | No ledger citations |

### 5.4 Legacy outputs (producer off, still served)

| Output | Frozen since | Still fetched by TP? | Notes |
|---|---|---|---|
| `ranking_snapshots` (rankings/movers) | 11-19 | `rankingRoutes` (`/api/engine/rankings…`): **no frontend caller** | `/api/ranking/top` on AE now returns 404 under `/api` |
| `house_recommendations` / recommendations | Suppressed (`actionableCount: 0`, `qualityStatus: suppressed`) | **Yes:** the stock page bootstrap calls `getTickerRecommendation` on every view; the UI never renders it (`readRecommendation` has no caller). The legacy `botService` path needs a live broker account (dormant) | `/recommendations/latest` took 2.6 s |
| `consensus_signals`, `signals`, `events` | No rows since 11-01 | Research routes (`getConsensusSignals`) | The evidence-gated consensus writes 0 rows because 0 strategies validate |
| `candidate_queue`, `trade_intents` | 11-19 | No | Old discovery queue |
| `ml_models` (163) | Created 2026-04-12; no inference | No | Lifecycle predictions are technical, not ML |
| Run health (`/predictions/runs/latest`) | Reports `runStatus: FAILED`, `coverageRatio: 0` | Admin | Legacy metric misreads lifecycle runs; contradicts `/research-data/lifecycle` (complete) |

---

## 6. Security universes

| List | Where | Size | With fundamentals | With current range | Purpose |
|---|---|---|---|---|---|
| AE directory | `/research/stocks` | 170 | 120 | 139 | Research coverage |
| AE fundamentals | `fundamental_intelligence.json` | 120 | 120 | 102 | Static research |
| AE core | `/market-data/core` | 154 | 102 | 139 | Active bar tier |
| AE range universe | `price_range_forecasts` (12-04) | 139 | 102 | 139 | Per-session ranges (**no ETFs**) |
| AE live bars | `live_bars` | 10 | 8 | 8 | Same-evening refresh |
| AE discovery universe | discovery stage | 2,298 | — | — | Screens |
| TP security catalog | `securityCatalog.js` (static) | 155 | 102 | 139 | Stocks directory; = AE core + duplicate `BRKB` |
| TP company directory | `stockUniverseCatalog.js` (static) | 136 | 102 | 134 | Names/sectors |
| TP `CoreSecurity` (DB) | MySQL | **10** (8 stocks + SPY, QQQ) | 8 | 8 | Default tradable |
| TP `DEFAULT_TRADABLE_SYMBOLS` / rule-fleet defaults | Code | 10 / 10 | 8 | 8 | Same 10, three copies |
| TP persona symbols | `personalityRoster.js` | 37 | 27 | 27 | Analyst coverage: 10 ETFs/benchmarks without ranges |
| TP active coverage | `MarketDataCoverage` active | 36 | — | — | Pushed to AE (`market_data_coverage` = 36) |
| TP `SimulationSymbol` | MySQL | 5 | — | — | Queued-order symbols |
| TP `MarketDataCoverage` inactive "core" | MySQL | 118 stale rows (last success 12-01) | — | — | Residue of the former 154-symbol core |
| TP `DiscoverySymbol` | MySQL | 0 | — | — | Unused |

**Findings:**
- **No single source of truth.** No one table says, for a symbol: tradable in TP; bars (which tier); live bars; current
  range; fundamentals; dossier; persona coverage; and freshness for each.
- **The tradable ETFs, SPY and QQQ, have no production range.** The ETF range variant runs only as a shadow (13 ETFs).
  The stock page band and range evidence are therefore absent for the symbols the bots trade most.
- **Analysts research outside the tradable universe.** They cite base rates for MA, V, ORCL and CRM, which are not
  tradable in TP. That is fine for research, but nothing marks the difference.
- **Ticker spelling isn't canonical.** `BRK-B` and `BRKB` both appear in TP's catalog, and TP's
  `normalizeSecurity` maps `.` to `-`.

---

## 7. Duplication, redundancy and disconnects

| # | Issue | Where | Effect |
|---|---|---|---|
| D1 | **Security list maintained in three or more places**: AE core, TP `securityCatalog`, TP `stockUniverseCatalog`, `CoreSecurity`, `DEFAULT_TRADABLE_SYMBOLS`, `RULE_UNIVERSE_DEFAULTS` | Both repos | Drift (BRKB), stale coverage rows, no capability view |
| D2 | **Stock scoring done twice.** TP `stockScreener.scoreStockBars` (momentum/vol from AE bars) feeds the AI trader, discovery, intelligence and Partner. AE computes `feature_snapshot` plus 7 discovery screens over the same bars | TP `server/src/services/ai/stockScreener.js` vs AE discovery | Two definitions of "interesting stock"; neither forward-validated |
| D3 | **Portfolio risk done twice.** TP worker `PortfolioRiskService` computes volatility, drawdown and correlation for the risk gate; AE `/portfolio/risk` gives calibrated portfolio ranges (agent tools and `/my-stocks` only) | Worker risk vs AE | The risk gate ignores AE's validated uncertainty model |
| D4 | **SMA computed in TP** (`researchContext.computeSma`) alongside AE regime (SMA20/200) | TP AI context | Minor duplication |
| D5 | **Regime copied on a clock, not on completion.** TP snapshots at 21:15 UTC, before AE ingests | `regimeSnapshotJob` | Risk gate regime always one session stale |
| D6 | **Research workflows on a clock** (19:30 ET) instead of on AE lifecycle completion; the only run so far was off-schedule | `scheduler.js` | Unclear whether the nightly cron fires; no completion handshake |
| D7 | **Weekend market-data runs** re-fetch full windows when no session is new (12-05: 46,917 bars inserted in the active tier; 12-06: 118k broad-tier bars "corrected") | AE lifecycle | Storage and IO churn; "corrected" volumes not explained |
| D8 | **Static AE copies inside TP**: `potions.json`, `researchLedger.json` (hand-maintained, dated 12-02) | `app/src/features/alphaEnginePublic/` | Frozen claims ("Used for …") not tied to runtime |
| D9 | **Legacy pipelines still served** (rankings, recommendations, consensus, run health) | §5.4 | A 2.5 s wasted fetch per stock view; misleading FAILED status |
| D10 | **Gateway readers with no caller**: `fetchResearchDiscoveries`, `fetchScientificGraph`, `fetchResearchRecord`, `fetchSynthesis`, `fetchStockDirectory`, `fetchRefreshStatus`. Client methods with no caller: `getResearchDataCatalog/Freshness/Table`, `getPredictionsScoreboard` | TP | Dead surface |
| D11 | **Research archive refresh is manual** (developer machine → commit → deploy) | AE | "As of" for research = last deploy, not data |

---

## 8. Misleading or inconsistent claims

1. **"404 market-condition reference tables."** These are 404 **cells**: 80 have enough episodes, none shows a mean
   difference, and 41 show dispersion differences. The table dates from 2026-05-27.
2. **"170 companies of research coverage."** Only **120** have fundamentals. 37 have only a range, and 13 are ETFs with
   no fundamentals and no current range. `with_live_range: 152` counts any historical forecast; **139** are current.
3. **"9,502 filings."** These exist only on a local machine. Production serves **3,322**.
4. **Count drift between endpoints:**
   - findings: knowledge says **175**, library **176**, registry **164**;
   - lab experiments: knowledge says **44**, the lab ledger **45**.
5. **Run health says FAILED** (`/predictions/runs/latest`, `coverageRatio 0`, `consensusStaleness` about 197 days)
   while the lifecycle is complete. Recommendations are suppressed partly on `barCoverageRatio 0.0`, a legacy metric
   that misreads the new pipeline.
6. **"Prediction engine" and ML framing.**
   - AE's `CLAUDE.md` objective is still "market-leading predictions".
   - The 163 ML models are April artifacts with no inference.
   - Production predictions are 8 technical rules, and none is validated.
7. **Base-rate citations look fresher than they are.** The `sourceRef` carries the **session date**
   (`base-rates:SPY:2026-12-04`) but not the **table vintage** (2026-05-27).
8. **The prior handoff called AE "stalled at 12-04".** That was incorrect: 12-04 was Friday's session.
9. **Copy on the current `/alpha-engine` page is honest.** For example: "Short-term stock direction remains
   unpredictable." The risk is in the counts, not the conclusions.

---

## 9. Recommended responsibility boundaries

**Alpha Engine: measures and stores.**
- Market data: bars, session close, simulation observations, macro.
- Every quantitative calculation TP needs:
  - ranges, including the **ETFs TP trades**;
  - regime;
  - base rates;
  - features and screens;
  - forward evaluation;
  - grades;
  - portfolio uncertainty.
- **The security registry:** one table or endpoint giving, per symbol, these capability flags with freshness:
  - bars tier;
  - live bars;
  - current range;
  - fundamentals;
  - dossier.
- A **session completion signal** (already in `research_runs`) that TP can key off.
- The research archive, published **with a build date and data-through date** as first-class fields.

**Trading Platform: decides, simulates, interprets, records.**
- **Tradability policy:** which symbols bots and portfolios may trade. It should be a TP flag on AE's registry, not a
  copied list.
- Simulation, fills, accounting, risk *policy* (limits and thresholds).
- AI interpretation and publication, plus **provenance**: what was offered, what was cited and why.
- **Consume, don't recompute:**
  - regime after AE completion;
  - one portfolio-risk method;
  - AE screens instead of `stockScreener`, if AE's screens are chosen.

**Retire after confirming no dependencies:**
- Rankings, recommendations, consensus and run-health proxies.
- The bootstrap recommendation fetch.
- The static `potions.json` / `researchLedger.json`.
- The dead gateway readers and client methods (D10).
- The 118 stale coverage rows.
- ML claims, until a model actually runs.

---

## 10. What this implies for the Alpha Engine tab (provisional, not a design)

Grounded only in what recurs per session or is actually consumed:

1. **Last session:** the lifecycle stages with timings and counts (bars, candidates, predictions, ranges, outcomes),
   failures and retries.
2. **Freshness:** per tier (active, broad, macro, FRED) and per TP-tradable symbol.
3. **Price ranges:** coverage tracking over time, the production vs shadow variants, and which symbols lack one
   (SPY, QQQ).
4. **Forward evaluation:** each strategy with n, pending count, and the validation rule it hasn't met yet.
5. **Consumption:** what TP pulled per session (from TP's `ResearchRun` / `ResearchLedgerEvidence` / `BotEvaluation`).
   - Offered vs cited by kind; the Alpha Research bot's accept/reject reason.
   - This needs an offered-by-kind count, which TP doesn't store yet.
6. **Archive:** the static research with its build date and data-through dates, labelled as such.
7. **Legacy:** nothing, or a single "retired" note.

---

## 11. Decisions this audit puts to you (not acted on)

1. **One registry.**
   - Should AE own the security registry with capability flags, and TP derive the stocks directory and tradable list
     from it?
2. **ETF ranges.**
   - Promote the ETF range variant (shadow coverage80: 82% at 5d, 85% at 21d over 13 ETFs) to production, so
     SPY/QQQ get ranges?
3. **Completion-driven jobs.**
   - Trigger TP's regime snapshot and research workflows from AE lifecycle completion instead of the clock?
4. **Risk gate inputs.**
   - Keep TP's own volatility/correlation math, or move the gate to AE's calibrated ranges?
   - Changing it alters simulation behaviour.
5. **Stock screening.**
   - Keep TP's `stockScreener` for the AI trader, or use AE discovery screens (both are unvalidated)?
6. **Retirements.**
   - Approve retiring the legacy surfaces in §5.4 and D10.
7. **Archive refresh.**
   - Schedule the research archive refresh in production, or keep it manual and label it "as of build"?
8. **Provenance.**
   - Record what was **offered** by kind per run, and put the base-rate table vintage in citations?

## 12. Watch today (Monday 12-07)

- **First simulation-observation consumption:** 13 queued orders on 5 symbols after the close.
- **First scheduled research workflow run at 19:30 ET.** It will be the first run with the dossier, synthesis and
  contradiction readers, so fundamentals and dossier citations may appear for the first time.
- **AI close pass:** confirm the `research_claim_exists` error is gone.
- **TP `MarketRegime`:** expected to remain one session behind (D5).
