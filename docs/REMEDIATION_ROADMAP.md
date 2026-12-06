# Canonical Engineering Remediation Roadmap — TradeLoom & Alpha Engine

**Status:** MRs 1–5 concluded and verified against MariaDB 10.11.14 (`210 passed, 0 failed, 4 skipped`; `1,303 passed, 0 failed, 8 skipped`).  
**Active Branch:** `feat/fc1-polling` (pending merge to `main` and CI/staging verification).

---

## Guiding Constraints & Architectural Rules

1. **Disposable Caches vs Correctness-Critical State:**
   - *Disposable caches* (HTTP response caches, `researchIndexCache`, `rankingsCache`, `publicationPrices`, `alphaEnginePublic` read-throughs) may be bounded, TTL-expired, and LRU-evicted at any time with zero correctness impact.
   - *Correctness-critical state* (`InternalSimulatorProvider` order/fill/cash state, `PortfolioCapitalReservation`, `PortfolioCashEntry`, `Execution` lifecycle, `BrokerConnection` credentials, and `ResearchLedgerEntry` publications) must remain durable in MySQL/SQLite. Never store authoritative accounting or reservation state solely in an evictable in-memory cache; any in-memory handle (`simCacheByPortfolio`) must rehydrate cleanly from the database on miss/eviction.
2. **Browser vs Server Boundary:**
   - Never place credential handling, `encryption.js`, Prisma clients, broker secrets, or server-only execution/policy logic inside browser-accessible shared modules. Split shared code into pure browser-safe `shared/core` (types, schemas, formatters, pure math) and `shared/server` (Node/DB/crypto/broker adapters).
3. **Evidence & Regression Gate:**
   - Every MR must include measurable before-and-after evidence (query counts, heap/cardinality, latency, or bundle size) and reproducible regression tests.
4. **Scope Guardrails:**
   - Preserve research provenance, historical accounting, existing simulation semantics, and safety controls. Do not expand trading functionality or alter risk thresholds.

---

## Concluded MRs (MR 1 – MR 5)

| MR | Scope | Key Changes | Commit | Verification |
| :--- | :--- | :--- | :--- | :--- |
| **MR 1** | Security, Isolation & Input Validation | Hardened `server/src/middleware/caching.js` (`PRIVATE_CACHE_TYPES`, `hasAuthCredentials`, `Cache-Control: private, no-store`, `Vary: Authorization, Cookie`); added `ownsPortfolio` to `POST /api/risk/size`; removed silent `$100` placeholder (returns `503 MARKET_PRICE_UNAVAILABLE`); cloned `exposureDetails.positions` before sort; validated `period` in `GET /api/metrics/portfolio/attribution` (`400` on invalid). | `7ea7d75` | `crossUserCaching.test.js` (5/5), `riskAndMetricsValidation.test.js` (4/4). |
| **MR 2** | Bounded LRU/TTL Caches | Added `server/src/utils/boundedCache.js` (`BoundedCache` with true LRU eviction on `get`, overwrite-safe `set`, expired-entry pruning). Wired into `caching.js`, `engine.js` (`researchIndexCache`, `rankingsCache`, fixed `NaN` `emergency` metric), `providerRegistry.js`, `alphaEnginePublic.js`, `publicationPrices.js`, `rankingRoutes.js`. | `7ea7d75` | `boundedCache.test.js` (3/3), `researchLedger.test.js` (16/16), 90% cardinality cap (5,000 → 500 keys). |
| **MR 3** | SQL Aggregation & Bounded Pagination | Replaced full-table `findMany` scans with SQL `groupBy`/`count`/`aggregate` in `getAdminOverview` (`adminService.js`), `GET /portfolio/summary` (`metrics.js`), and `calculatePerformanceStats` (`performance.js`); cursor-paginated `backfillReconcilerJob.js` in 200-row batches. | `5e4c77b` | `sqlAggregationEquivalence.test.js` (1/1), `executionContainmentP0.test.js` (4/4), `adminRoutes.test.js` (32/32). |
| **MR 4** | Redundant Query & N+1 Elimination | Batched `botEvent.findMany` in `listAdminAiSymbolDecisions` (`101 → 2` queries); parallelized `getResearchPublicationDiagnostics`; eliminated duplicate 4-query `getOperationalDetails` + slow `toLocaleString` date parsing in `OperationalRiskService.js` (`13.28×` faster); deduplicated `5 → 1` `portfolioRiskSnapshot` calls in `PortfolioExposureService.js`; used `Set` in `riskCore.scoreCorrelation`. | `48acc15` | `riskAndMetricsValidation.test.js` (4/4), `crossUserCaching.test.js` (5/5). |
| **MR 5** | Redis `SCAN` & Timer Lifecycle | Replaced blocking `redis.keys()` with batched `SCAN` in `worker/src/risk/redisCache.js`; tracked/cleared/`unref()`ed timers with 32-bit overflow guard in `worker/src/market/calendar.js`; added `stopMonitoring()` + overlap guard in `BotDegradationDetector`. | `1979de6` | Micro-benchmarks + full sequential server suite. |

### MRs 1–5 Verification Findings
- **Original cache vulnerability reachability:** In `server/src/loaders/fastify.js:69`, `cachingPlugin` was registered without `fastify-plugin`, encapsulating its `preHandler`/`onSend` hooks away from sibling route plugins. However, `autoCache` and `createCacheMiddleware` were exported and matched private prefixes with an `'anonymous'` fallback before route-level `authenticate`. Both vectors are now closed.
- **8 Parallel MySQL Test Failures Diagnosed:** Running Vitest with default file parallelism caused 8 real-MySQL integration suites (`aiStrategy`, `aiUnattendedPipeline`, `copilotProposalLifecycle`, `financialAccountingP3`, `flagshipBetaAcceptanceE2E`, `mr19OperationalIntegrity`, `registrationToSimulatedPortfolioJourney`, `simulationProcessing`, `simulationReplayConformance`) to collide on the shared `trading_platform` MariaDB database (`Execution_clientOrderId_key` and `PRIMARY` collisions). Running sequentially (`npx vitest run --no-file-parallelism`) against MariaDB 10.11.14 passed **210/210** active test files (**1,303/1,303** tests; 4 skipped).
- **Frontend Dead-Module & Polling Verification:** `app` `npm test` and `npm run build` both passed (2.63s), confirming the 102 modules removed in `31e1de4` were genuinely unreachable from `src/main.jsx`. A full search of `app/src` confirmed zero remaining references to `listenerCount`, `useSharedPolling`, `usePolling`, `usePortfolio`, `useAlphaEngine`, or `useOptimizedWebSocket`.

---

## Sequenced Remediation Roadmap (Priority Order)

### Phase 1 — Test Fidelity & Alpha Engine Security / Lifecycle (P0)

#### MR 6 — Real-MySQL Test Fidelity & Disposable Test DB Isolation (P0) — **Completed**
- **Problem:** Real-MySQL integration tests collided when Vitest ran files in parallel against a single database, and `memoryPrisma.js` lacked `aggregate`/`groupBy`/`contains`, masking SQL-path regressions.
- **Changes:**
  - Set `fileParallelism: false` in `server/vitest.config.js` so `npm test` runs deterministically without cross-file MySQL collisions.
  - Added `contains`, `aggregate`, and `groupBy` (with `_count`, `_sum`, `_avg`, `_min`, `_max`, `orderBy`, `take`) to `server/test/support/memoryPrisma.js`.
  - Added `server/test/unit/memoryPrismaAggregation.test.js` verifying `aggregate` and `groupBy` fidelity.
  - Documented CI coverage of the 4 opt-in/disposable-DB suites (`simulationContractMigration.test.js`, `simulationObservationAcceptance.test.js` in `simulation-integrity.yml`; `v14OrdinaryUserAcceptance.test.js` on `_test`/`_ci` DBs).

#### MR 7 — Alpha Engine Security, Connection Lifecycle & Input Validation (P0/P1)
- **Problem:** `alpha-engine` leaks per-thread `sqlite3` connections under AnyIO, uses non-constant-time `!=` in `_InternalKeyMiddleware`, lacks replay protection on signed worker claims, and runs DDL on request/publish paths.
- **Scope:**
  - `alpha-engine/app/internal_read_v1/app.py:824-825`: Replace `!=` with `hmac.compare_digest`.
  - `alpha-engine/app/services/engine_read_store.py:311-324, 697-703`: Track all thread-local SQLite connections and close all on `close()`.
  - `alpha-engine/app/internal_read_v1/api_routes.py`: Enforce `MAX_BODY_BYTES` before reading body in `_verify_worker` and commissioned worker endpoints; handle `JSONDecodeError` in `PUT /api/market-data/coverage`; validate `commissioned_lab.publish_result` `folds` integer parsing and worker lease ownership (`req_status == "running"` + `worker_id` match); add nonce/signature replay cache in `research_publication/contract.py` within the 300s skew window.
  - `alpha-engine/app/jobs/live_bars.py` & `market_data.py`: `join()` background threads on `stop()`.
  - Move DDL (`ensure_schema`, `_ensure_table`) from request/publish paths to startup/migrations.

---

### Phase 2 — Worker Hot Paths, Data Freshness & Frontend Efficiency (P1)

#### MR 8 — Worker Hot-Path Coalescing, Queue Starvation & Atomic Slot Reservation (P1)
- **Scope:**
  - `worker/src/engine/botEngine.js`: Add `evaluatingKeys` `Set` (`${bot.id}:${ticker}`) in `onPriceTick`/`evaluateBot`; load `fills`, `fifo`, `simCfg`, and `simSession` once per evaluation cycle.
  - `worker/src/queues/orderWorker.js`: Filter simulated-only AI executions in Prisma `where` (preventing queue starvation); decouple `followOrder` 30s polling from the serial claim loop.
  - `worker/src/risk/services/ExecutionSlotService.js` + `RiskGateService.js`: Consolidate into one atomic DB-locked slot reservation implementation.
  - Replace remaining unbounded worker `Map`/`Set` caches (`marketContextCache`, `closesCache`, `researchCache`, `actedPredictions`, `dbCheckedKeys`, `cooldownCache`, `lossCache`, `regimeCache`, `persisted`, `notificationCache`, `protectionCache`, `degradationCache`) with bounded LRU/TTL caches.

#### MR 9 — Data Synchronization, Batch Ingestion & Research Cache Freshness (P1)
- **Scope:**
  - `trading-platform/server/src/jobs/marketDataJob.js` & `worker/src/market/quoteSync.js`: Batch `liveQuote` upserts and merge duplicate `marketDataCoverage.update` calls.
  - `trading-platform/server/src/clients/engine.js`: Add default `AbortSignal.timeout(...)` to `engineFetch`; remove dead `moversCache`/`quotesCache`; deduplicate `URLSearchParams` and `maxFragility` helpers.
  - `alpha-engine/app/research/*.py`: Replace process-local `@lru_cache(maxsize=1)` on disk-backed JSONs with mtime-checked reloads; fix `@lru_cache` on `DashboardService._cached_intelligence_state` (`self` pinning).

#### MR 10 — Frontend Bundle Splitting & Render Performance (P1)
- **Scope:**
  - `app/src/app/AppShell.jsx`: Convert remaining eager heavy routes (`AlgorithmBuilder`, `BotDashboard`, `Asset`, `AssetsIndex`, `TransactionPage`, `AccountPage`, `ProgramsPage`, `ListsPage`, `Auth`) to `React.lazy` + `<Suspense>`.
  - `app/src/app/AuthProvider.jsx` & `AppProvider.jsx`: Memoize provider `value` objects.
  - `app/src/features/bots/builder/AlgorithmBuilder.jsx`: Memoize dirty-check serialization and split `LegacyAlgorithmBuilder` into a lazy chunk.
  - `app/src/features/admin/pages/AdminTradingPage.jsx` & `AdminAiDataPage.jsx`: Debounce text filters and scope re-fetches per table.
  - `app/src/features/bots/detail/BotDashboard.jsx` & `PortfolioPage.jsx`: Index `timeline` by `symbol` (`Map`) and memoize derived arrays/objects.

---

### Phase 3 — Canonical Shared Utilities, Simplification & Observability (P2)

#### MR 11 — Shared Workspace Split (`shared/core` vs `shared/server`) & SSOT Cleanup (P2)
- **Scope:**
  - Introduce `shared/core` (browser-safe: schemas, ticker/period regexes, `PENDING_ORDER_STATUSES`, `TERMINAL_EXECUTION_STATUSES`, pure formatting/math) and `shared/server` (Node-only: `BoundedCache`, `encryption.js`, `riskCore` thresholds/sector maps). Never expose credential handling or server-only code to `app/`.
  - Remove dead code: `worker/src/engine/predefinedStrategies.js`, `worker/src/risk/config/riskConfig.js`, `server/prisma/schema-final.prisma`, `alpha-engine/tmp_debug_fmp.py`, `alpha-engine/daily_report.txt`.
  - Consolidate `RiskManager` + `RiskManagerRefactored` wrapper layers and standardize Fastify `setErrorHandler` across routes.

#### MR 12 — Production Observability (P2)
- **Scope:**
  - Replace silent `catch { pass }` blocks in `alpha-engine` (`engine_read_store.py`, `app.py`, `daily_pipeline_runner.py`) with structured logging.
  - Expose `/api/ops/metrics` with cache hit rates, heap RSS, queue lag, job failure rates, and DB query latency/counts.
