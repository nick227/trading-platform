# Alpha Engine Evidence Gateway, TradeLoom Integration & Frontend Contract

> **Contracts:** `tradeloom-alpha-evidence-gateway/v1`, `engine-ledger-provenance/v1`, `alpha-engine-research-knowledge/v1`, `alpha-engine-market-research/v1.2`, `alpha-engine-experiment-request/v1`, `alpha-engine-lab-result/v1`, `alpha-engine-check-grades/v1`  
> **Scope:** Full integration boundary between Alpha Engine (`nick227/alpha-engine`, see `docs/research/ALPHA_ENGINE_HANDBOOK.md`) and TradeLoom (`nick227/trading-platform`), covering the server Evidence Gateway, HTTP public proxy, autonomous research workflow consumers, and the `/alpha-engine` frontend architecture.

---

## 1. Separation of Concerns

- **Alpha Engine (`nick227/alpha-engine`):** Owns quantitative computation, survivorship-free local backtesting (`~/alpha-research/warehouse/`), SEC EDGAR XBRL & ALFRED vintage datasets, Knowledge Registry (`164` findings), Knowledge Graph (`182` nodes, `286` edges), statistical controls (Holm-Bonferroni, Newey-West HAC, pre-holdout lock `2026-05-28`), and stateless deterministic expectation grading (`POST /api/research/grade-checks`).
- **TradeLoom Evidence Gateway (`server/src/services/ai/evidence/alphaEngineEvidenceGateway.js`):** Provides cutoff-safe (`asOfSession`), byte-bounded readers, provenance formatting (`engine-ledger-provenance/v1`), and failure-isolated (`boundedLabCall`) wrappers over `server/src/clients/engine.js`.
- **TradeLoom Autonomous Research & Workflows (`server/src/services/researchLedger/`, `server/src/services/researchWorkflows/`, `server/src/services/ai/agentAnalyticalTools.js`):** Owns persistent AI analyst objectives, theses, outlooks, collaborative challenges, publications, commissioned question queues, and daily/nightly scheduling in MariaDB. Never invents market statistics or mutates Alpha Engine holdouts.
- **TradeLoom Public Proxy & UI (`server/src/routes/alphaEnginePublic.js`, `app/src/features/alphaEnginePublic/`):** Serves read-only scientific syntheses, library records, 120-company dossiers, multi-horizon/macro charts, and measured accuracy publicly at `/alpha-engine`, and feeds live evidence into `/` (`ResearchFront.jsx`) and `/ai-stock-trader` (`AiTraderShowcase.jsx`).

---

## 2. Evidence Gateway Surface (`alphaEngineEvidenceGateway.js`)

### 2.1 Contracts & Limits

- `ALPHA_EVIDENCE_GATEWAY_CONTRACT = 'tradeloom-alpha-evidence-gateway/v1'`
- `ENGINE_LEDGER_PROVENANCE_CONTRACT = 'engine-ledger-provenance/v1'`
- `SUPPORTED_KNOWLEDGE_CONTRACT = 'alpha-engine-research-knowledge/v1'`
- `EXPERIMENT_REQUEST_CONTRACT = 'alpha-engine-experiment-request/v1'`
- `LAB_RESULT_CONTRACT = 'alpha-engine-lab-result/v1'`
- `CHECK_GRADES_CONTRACT = 'alpha-engine-check-grades/v1'`
- `MAX_GRADED_HORIZON = 252` (up to 1 trading year)
- `MAX_GRADE_BATCH = 100`

### 2.2 Core Agent Tool Readers (`researchToolGateway.js` bounded: `MAX_TOOL_BYTES = 16,384`, `MAX_TOTAL_BYTES = 64,000`)

| Tool / Caller | Gateway Export | Cutoff & Validation Guarantees |
|---|---|---|
| `get_research_knowledge` | `readResearchKnowledge` | `asOfSession` filters forward/lab records; max `25` findings, `<= 14 KB`; falls back cleanly to `/api/console/summary`. |
| `get_historical_base_rates` | `readHistoricalBaseRates` | Exact `symbol` + `asOfSession`; accepts `alpha-engine-market-research/v1`, `v1.1`, `v1.2`. |
| `get_market_regime` | `readMarketRegime` | `lookbackDays` in `1..90`; strips any regime history dates `> asOfSession`. |
| `get_portfolio_risk` | `readPortfolioRisk` | Reads `ctx.portfolio.positions` (`1..40` positive long positions). |
| Ledger persistence | `formatEngineEvidenceForLedger` | Emits `engine-ledger-provenance/v1` (`sourceKind: 'engine'`, canonical `sourceRef <= 300` chars, `summary <= 1200` chars). |
| Publication price replay | `readDailyCloses` | Fetches daily close series for `[start, end]` without look-ahead. |

### 2.3 Commissioned Lab, Domain Research & Independent Grading Exports

- **Commissioned Laboratory (`runner.js`, `labSync.js`):**
  - `commissionExperiment(engine, spec)` — validates `EXPERIMENT_REQUEST_CONTRACT` and submits bounded `stage: 'screen' | 'full'` requests (`never` holdout).
  - `readCommissionedExperiment(engine, requestId)` — reads status and signed result metadata (`LAB_RESULT_CONTRACT`).
- **Read-Only Domain Readers (`labEvidence.js`, `evidencePack.js`):**
  - `fetchResearchDiscoveries`, `fetchHistoricalAnalogs`, `fetchFundamentalIntelligence`, `fetchIndustryResearch`, `fetchHorizonStatistics`, `fetchMacroIntelligence`, `fetchScientificGraph`, `fetchResearchRecord`, `fetchContradictions`, `fetchSyntheses`, `fetchSynthesis`, `fetchStockDirectory`, `fetchStockDossier`, `fetchRefreshStatus`.
  - All domain readers execute through `boundedLabCall(...)` so partial unavailability degrades safely without breaking research workflows.
- **Stateless Expectation Grading (`gradeSync.js`):**
  - `gradeExpectationChecks(engine, checks)` posts batches (`<= 100` checks, `1..252` sessions) to `POST /api/research/grade-checks` across `7` deterministic metrics: `close_within_range`, `relative_return_within_range`, `vix_within_range`, `vix_term_structure_state`, `realized_vol_within_range`, `fundamental_metric_within_range`, and `macro_indicator_within_range`.

### 2.4 Canonical `sourceRef` Keys (`formatEngineEvidenceForLedger`)

- `alpha-engine:knowledge:<asOfSession|latest>:<category|all>:<status|all>`
- `alpha-engine:base-rates:<TICKER>:<YYYY-MM-DD>`
- `alpha-engine:regime:<TICKER>:<YYYY-MM-DD>`
- `alpha-engine:portfolio-risk:<YYYY-MM-DD>:<SORTED_TICKERS>`
- `alpha-engine:pit-findings:<H_ID>` | `alpha-engine:lab-run:<RUN_ID>` | `alpha-engine:lab-closed:<ID>`

---

## 3. Public HTTP Proxy Surface (`server/src/routes/alphaEnginePublic.js`)

All public routes sit under `/api/alpha-engine/public/*` (22 routes total; all unauthenticated read-only except `/my-stocks`, which requires `authenticate`):

| Route | Purpose |
|---|---|
| `GET /overview` | Primary synthesis, key discoveries, contradictions, pipeline counts, and freshness summary. |
| `GET /library`, `GET /records/:id` | Searchable unified library across published, null, and open records + full record detail. |
| `GET /syntheses`, `GET /syntheses/:id` | Plain-English syntheses (`7` total) with titled `cited_studies` links into `/alpha-engine/records/:id`. |
| `GET /contradictions` | Documented empirical disagreements (`7` total) filterable by `kind`, `status`, and `q`. |
| `GET /fundamentals`, `GET /industries` | 120-company SEC XBRL fundamentals and 11 GICS sector comparisons (`/industries` defaults `limit=200`). |
| `GET /stocks`, `GET /stocks/:ticker/dossier` | Searchable 120-company directory and unified per-ticker stock dossier (including relevant contradictions). |
| `GET /horizons`, `GET /macro`, `GET /analogs` | `1d`–`1y` horizon scaling (`pit_v4` sufficiency flags included), ALFRED macro regimes, and historical analogs. |
| `GET /graph` | Scientific Knowledge Graph neighborhood & edge explorer. |
| `GET /pipeline`, `GET /laboratory` | Commissioned laboratory queue, active runs, and completed studies. |
| `GET /accuracy`, `GET /evaluation` | Weekly 80% calibrated range coverage, past-year replay, misses table, and model benchmark progression. |
| `GET /evidence`, `GET /stock/:ticker`, `GET /refresh-status` | Live evidence snapshot, single-ticker context, and warehouse watermark telemetry. |
| `GET /my-stocks` | Authenticated portfolio-linked view for signed-in users. |

---

## 4. Frontend Architecture (`/alpha-engine`, Homepage, AI Trader)

### 4.1 Consolidated 5-Tab Shell (`app/src/features/alphaEnginePublic/AlphaEngineLayout.jsx`)

Public navigation is intentionally consolidated into **5 top-level destinations** (admins additionally see `Jobs` and `Findings`):

1. **Research** (`/alpha-engine` -> `OverviewTab.jsx`): Plain-English scientific syntheses, empirical disagreements (`contradictions`), supported vs. null discoveries, and quiet methodology/governance `<Details>`.
2. **Library** (`/alpha-engine/library` -> `LibraryTab.jsx`): Searchable index spanning supported findings, `Did not hold` / negative results, `Inconclusive` studies, and commissioned experiments.
3. **Companies** (`/alpha-engine/fundamentals` -> `FundamentalsTab.jsx`): One prominent cross-sector comparison chart (`11` GICS sectors, `120` companies) + searchable directory linking to `/alpha-engine/stocks/:ticker`.
4. **Markets** (`/alpha-engine/markets` -> `MarketsTab.jsx`): Unifies multi-horizon science (`HorizonsTab.jsx`, `1 day`–`1 year`), macroeconomic regimes (`MacroTab.jsx`), and historical analogs (`AnalogsTab.jsx`) in a single sub-navigated space.
5. **Accuracy** (`/alpha-engine/accuracy` -> `AccuracyTab.jsx`): Past-year replay, live weekly 80% price-range track record, misses breakdown, and benchmark comparison (with `EvaluationTab.jsx` aligned cleanly at `/alpha-engine/evaluation`).

### 4.2 Dedicated Detail & Compatibility Routes (`AppShell.jsx`)

- `SynthesisPage.jsx` (`/alpha-engine/syntheses/:id`): Narrative conclusion, confidence badge, titled `cited_studies` links, related contradictions, and open questions.
- `StockDossierPage.jsx` (`/alpha-engine/stocks/:ticker`): Historical SEC financials, sector peer comparison, calibrated range behavior, relevant contradictions, and research limitations.
- `ExperimentDetailPage.jsx` (`/alpha-engine/records/:id` & `/alpha-engine/experiments/:id`): Hypothesis, dataset, methodology, sample size, baseline comparison chart, and caveats.
- `ExperimentsPipelineTab.jsx` (`/alpha-engine/experiments`) & `KnowledgeGraphTab.jsx` (`/alpha-engine/graph`): Linked from Research/Library without inflating top-level tabs.
- Legacy/admin views (`EvidenceTab.jsx`, `PotionsTab.jsx`, `JobsTab.jsx`, `FindingsTab.jsx`) retain compatibility routes and shared `STATUS_LABELS`.

### 4.3 Shared Components, Charts & Vocabulary

- **Data & Normalization (`data.js`):** All loaders use `/alpha-engine/public/*`; shared `STATUS_LABELS`, `statusLabel`, `humanizeRecordId`, `formatHorizonPlain` (`1 day`, `1 week`, `1 month`, `3 months`, `6 months`, `1 year`), and `cleanScientificCopy` prevent status drift and jargon leakage.
- **Visualizations:** `SciCharts.jsx` (`PipelineFlowChart`, `MetricComparisonChart`, `MultiSeriesLineChart`, `DistributionHistogramChart`, `DivergingBarChart`, `CorrelationHeatmap`), `TrackRecordCharts.jsx` (`WeeklyCoverageChart`, `BandChart`, `MissesTable`), and `RangeCard.jsx`.
- **Homepage & AI Trader Integration:**
  - `ResearchFront.jsx` (`/`) surfaces live `loadOverview()` syntheses/discoveries alongside `loadAccuracy()` 80% weekly coverage and uses shared `AnalystAvatar` (`ui/research/kit.jsx`) with `/images/personalities/{evelyn,julian,marcus,maya}.jpg`.
  - `AiTraderShowcase.jsx` and `StockTraderDashboard.jsx` (`/ai-stock-trader`) showcase the 8 autonomous analysts (`Victor`, `Evelyn`, `Eleanor`, `Maya`, `Adrian`, `Claire`, `Julian`, `Marcus`), live scientific investigations, graded accuracy, and recorded paper portfolios.

---

## 5. Extending Without Rebuilding Infrastructure

1. Expose any new read-only scientific route in `alpha-engine/app/internal_read_v1/api_routes.py`.
2. Add the thin fetcher method in `trading-platform/server/src/clients/engine.js`.
3. Add a bounded `boundedLabCall(...)` export in `alphaEngineEvidenceGateway.js` (keeping `asOfSession` cutoff enforcement).
4. Expose an HTTP route in `server/src/routes/alphaEnginePublic.js` and loader in `app/src/features/alphaEnginePublic/data.js`.
5. Integrate the visual/finding inside an existing tab, dossier, synthesis, or record detail page rather than adding a new top-level navigation item.
