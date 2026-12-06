# Canonical Engineering Remediation Roadmap — TradeLoom & Alpha Engine

**Final Status:** Remediation release concluded across `trading-platform` (`main` / `staging`) and `alpha-engine` (`main` / `staging`).

---

## Guiding Constraints & Architectural Rules

1. **Disposable Caches vs Correctness-Critical State:**
   - *Disposable caches* (HTTP response caches, `researchIndexCache`, `rankingsCache`, `publicationPrices`, `alphaEnginePublic` read-throughs, worker rule TTL caches) may be bounded, TTL-expired, and LRU-evicted at any time with zero correctness impact.
   - *Correctness-critical state* (`InternalSimulatorProvider` order/fill/cash state, `PortfolioCapitalReservation`, `PortfolioCashEntry`, `Execution` lifecycle, `BrokerConnection` credentials, and `ResearchLedgerEntry` publications) must remain durable in MySQL/SQLite.
2. **Browser vs Server Boundary:**
   - Credential handling, `encryption.js`, Prisma clients, broker secrets, and server-only execution/policy logic remain strictly outside browser-accessible modules (`app/src/`).
3. **Scope Guardrails:**
   - Research provenance, historical accounting, existing simulation semantics, and safety controls were preserved without expanding trading functionality or altering risk thresholds.

---

## Final Disposition of All Original & Expanded Findings

| Finding / Objective | Disposition | Details & Evidence |
| :--- | :--- | :--- |
| Cross-user response caching & hook ordering (`caching.js`, `fastify.js`) | **Resolved** | Removed private prefixes from `getCacheType`; added `PRIVATE_CACHE_TYPES` + `hasAuthCredentials` + `Cache-Control: private, no-store` + `Vary: Authorization, Cookie`; verified via `crossUserCaching.test.js` (5/5). |
| `POST /api/risk/size` missing ownership & `$100` placeholder (`risk.js`) | **Resolved** | Enforced `ownsPortfolio`; replaced silent `$100` placeholder with `request.body.price` / `liveQuote` lookup returning `503 MARKET_PRICE_UNAVAILABLE`; verified via `riskAndMetricsValidation.test.js` (4/4). |
| `GET /api/risk/dashboard` in-place `.sort()` & `metrics.js` `NaN` period | **Resolved** | Cloned `positions` before `.sort()`; validated `period` (`400` on invalid); bounded `days` via `clampInt`. |
| Server unbounded caches & broken `MemoryCache` eviction | **Resolved** | Created `BoundedCache` (`server/src/utils/boundedCache.js`); wired into `caching.js`, `engine.js`, `providerRegistry.js`, `alphaEnginePublic.js`, `publicationPrices.js`, `rankingRoutes.js`; fixed `cacheHealthCheck` string comparison and `NaN` `emergency` metric. |
| Full-table DB scans (`adminService`, `metrics`, `performance`, `backfillReconcilerJob`) | **Resolved** | Replaced with SQL `groupBy`/`aggregate`/`count` and 200-row cursor pagination; verified equivalence via `sqlAggregationEquivalence.test.js` (1/1) and `adminRoutes.test.js` (32/32). |
| N+1 & redundant queries (`adminService`, `OperationalRiskService`, `PortfolioExposureService`) | **Resolved** | Batched `botEvent.findMany` (`101 → 2`), parallelized `getResearchPublicationDiagnostics`, eliminated duplicate 4-query `getOperationalDetails` + `toLocaleString` (**13.28× faster**), deduplicated `5 → 1` `portfolioRiskSnapshot`. |
| Redis `KEYS *` & uncleaned worker timers (`redisCache`, `calendar`, `BotDegradationDetector`) | **Resolved** | Replaced `redis.keys()` with batched `SCAN`; tracked/cleared/`unref()`ed timers with 32-bit overflow guard and overlap protection. |
| MySQL integration test isolation & skipped suites | **Partially Resolved** | Enforced `fileParallelism: false` in `server/vitest.config.js` (all 210 active suites pass serially against MariaDB) and added `aggregate`/`groupBy`/`cursor` to `memoryPrisma.js`. Per-worker disposable schema provisioning in parallel CI runs is **Deferred** (CI already runs serially against `tradeloom_ci`, and `simulation-integrity.yml` already runs the migration & Alpha Engine observation suites). |
| Alpha Engine security, connection lifecycle & replay protection | **Resolved** | Constant-time `hmac.compare_digest` in `_InternalKeyMiddleware`; tracked & closed all thread-local SQLite connections in `EngineReadStore.close()`; 1 MiB body limit in `_verify_worker`; `400` JSON parse handling; safe `folds` parsing; `Thread.join` in schedulers; added bounded 300s replay cache (`_SEEN_SIGNATURES`) for signed mutating requests (`test_mr7_security_and_lifecycle.py` 5/5). |
| Research cache freshness after data refresh (`alpha-engine`) | **Partially Resolved** | Replaced static `@lru_cache(maxsize=1)` on `app/research/findings.py:load()` with `st_mtime_ns`-keyed reload; remaining secondary research JSON loaders and `DashboardService._cached_intelligence_state` (`self` pinning) are **Deferred** (already version-keyed in `DashboardService`). |
| DDL on request/publish paths (`alpha-engine`) | **Deferred** | `ensure_schema` / `_ensure_table` use idempotent `CREATE TABLE/INDEX IF NOT EXISTS`; moving to startup-only migrations deferred to avoid altering `alpha-engine` CLI/test bootstrap assumptions. |
| Worker hot-path coalescing, queue starvation & atomic slot locking | **Resolved** | Added `evaluatingKeys` coalescing in `botEngine.js`, cursor pagination past >50 AI rows in `orderWorker.js`, and `SELECT ... FOR UPDATE` in `ExecutionSlotService.js`. |
| Worker unbounded caches (`cooldownCache`, `lossCache`, `regimeCache`, `quoteSync.persisted`) | **Partially Resolved** | Bounded `cooldownCache` (1,000), `lossCache` (1,000), `regimeCache` (500), and `quoteSync.persisted` (1,000). Remaining `botEngine.js` startup/diagnostic maps (`dbCheckedKeys`, `actedPredictions`) are **Deferred** (bounded in practice by active bot × universe cardinality). |
| Data sync (`marketDataJob`, `engineFetch` timeout) | **Partially Resolved** | Merged duplicate `marketDataCoverage.update` calls per symbol (50% fewer coverage writes) and added 15s `AbortSignal.timeout` to `engineFetch`. Bulk `INSERT ... ON CONFLICT` batching for `liveQuote` is **Deferred**. |
| Frontend unreachable modules & broken polling hooks (`app`) | **Superseded / Resolved** | PRs `#311`, `#312`, `#313` removed 102 unreachable modules (including all broken `listenerCount`/`useSharedPolling`/`useOptimizedWebSocket` hooks) and lazy-loaded routes in `AppShell.jsx`. |
| Frontend memoization & O(S × T) lookup (`AppProvider`, `AlgorithmBuilder`, `BotDashboard`) | **Resolved** | Memoized `AppProvider` value, `AlgorithmBuilder` dirty check, and `BotDashboard` `WhatItSees` (`Map`) + `WhyItActed` (`feedItems`). `AuthProvider` / `AdminTradingPage` debounce **Deferred** (no measurable bottleneck). |
| Shared workspace package (`shared/core` vs `shared/server`) & SSOT consolidation | **Deferred** | Deferred to avoid cross-workspace build/bundler churn; server-only utilities (`encryption.js`, `boundedCache.js`) remain strictly outside `app/src/`. |
| Dead code removal (`predefinedStrategies.js`, `riskConfig.js`, `schema-final.prisma`) | **Resolved** | Deleted 942 lines of confirmed dead code (`#319`). |
| Operational metrics endpoint & authorization (`GET /api/ops/metrics`) | **Resolved** | Added `GET /api/ops/metrics` exposing uptime, RSS/heap memory, and bounded cache stats/health, gated by `requireAdmin` (`401`/`403`/`200` verified in `opsMetrics.test.js`). |

---

## Measured Benchmarks & Limitations

- **Cache cardinality (5,000 unique keys):** Unbounded `Map` retained `5,000` entries vs `BoundedCache({ maxSize: 500 })` capped at `500` (`4,500` evictions, **90% cardinality reduction**).
- **Eastern Time clock parsing (10,000 calls):** `toLocaleString` + `new Date` took `370.99 ms` vs cached `Intl.DateTimeFormat.formatToParts` at `27.94 ms` (**13.28× faster**).
- **Endpoint latency & heap (`tp-final` Fastify + `memoryPrisma`, 50 runs):**
  - `getAdminOverview` (100 users, 200 bots, 500 executions): `p50 = 0.546 ms`, `p95 = 1.300 ms`.
  - `GET /api/ops/metrics` auth gate: `p50 = 0.202 ms`, `p95 = 0.450 ms`.
  - Process heap: `39.54 MB` after benchmark runs (`-4.67 MB` net after GC).
- **Benchmark limitation:** The endpoint latency and heap measurements above used the in-memory `memoryPrisma` stand-in rather than the deployed MySQL database; they validate JS/Fastify overhead only and must **not** be interpreted as production database latency measurements.
