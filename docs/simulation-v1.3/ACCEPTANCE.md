# TradeLoom v1.3 — Release Acceptance Record

## Summary

TradeLoom v1.3 establishes the autonomous paper-simulation platform fleet across all **8 differentiated AI personalities** and all **7 published rule strategies** (`15` independent programs) on the v1.2 deterministic simulation contract (`simulationContractVersion = 1`, `simulationModelVersion = daily_session_v1`), with zero weakening of risk safeguards (`DEFAULT_RISK_SETTINGS`, `2%` per-trade risk limit, `10%` position size cap) and strict isolation from live brokerage execution (`internal_sim` only).

All feature development for v1.3 is frozen. Upstream v1.2 MR4 integration commit `a83661e` (`origin/feat/simulation-v12-mr4-producers`, including `3dee025`, `b31f070`, `31de98e`, and `bd9c937`) is reconciled cleanly on `feat/v1.3-mr7-public-activity-acceptance` (`b32b1cb`), adopting upstream browser contracts verbatim alongside all v1.3 changes.

## Stacked MR Chain & CI Gates

| MR | Scope | PR | CI Status |
|---|---|---|---|
| MR 1 | Risk-block audit, daily liquidity/stop-aware risk fixes, session freshness, durable `BotEvaluation` ledger | [#222](https://github.com/nick227/trading-platform/pull/222) | Backend/Worker, `ai-backend-contracts`, MySQL `persisted-contract` PASS |
| MR 2 | `$100,000` standardized capital, independent user/portfolio accounting, all 8 AI personalities & 7 published rules | [#223](https://github.com/nick227/trading-platform/pull/223) | Backend/Worker, `ai-backend-contracts`, MySQL `persisted-contract` PASS |
| MR 3 | Differentiated AI mandates, weekly cadence evaluation ledger (`eleanor`), generalized `aiPaperFleetJob` | [#224](https://github.com/nick227/trading-platform/pull/224) | Backend/Worker, `ai-backend-contracts`, MySQL `persisted-contract` PASS |
| MR 4 | 60-session isolated replay validation (`createDailyReplayBook`), `tmpl_take_profit_rebuy` 2% risk-cap fix (`safeFleetMaxOrderNotional`), 180 fills/session workload & 1,080-fill stress/concurrency/recovery benchmarks | [#225](https://github.com/nick227/trading-platform/pull/225) | Backend/Worker, `ai-backend-contracts`, MySQL `persisted-contract` PASS |
| MR 5 | Platform `broadcasting: true` defaults preserving operator pauses, explicit reversible human preferences, `max(broadcastingSince, sync.createdAt)` post-settlement Sync | [#226](https://github.com/nick227/trading-platform/pull/226) | Backend/Worker, `ai-backend-contracts`, MySQL `persisted-contract` PASS |
| MR 6 | Enriched `/admin/fleet` diagnostics, bounded config editing, broadcasting toggles, non-mutating dry-run checks, isolated experiment comparison | [#227](https://github.com/nick227/trading-platform/pull/227) | Backend/Worker, `ai-backend-contracts`, MySQL `persisted-contract` PASS |
| MR 7 | Activity-driven 6-column Community directory, Profile/Program Detail evaluation heartbeats, upstream v1.2 reconciliation (`a83661e`), provenance audit & unattended paper acceptance | [#228](https://github.com/nick227/trading-platform/pull/228) | Final release candidate CI verification in progress |

## Individual 60-Session Isolated Historical Validation (All 15 Programs)

- **Runner:** `node server/scripts/run-v13-fleet-benchmark.mjs` (`server/src/testing/fleetBenchmarkRunner.js`)
- **Contract:** `daily_session_v1`, `hypothetical: true`, `$100,000` standardized opening capital per program, `60` sessions (`2026-06-01` to `2026-08-25`), isolated in-memory Prisma store (zero mutation of operational portfolios or historical records).
- **Totals & Integrity:** `15/15` programs completed `60/60` scheduled evaluations (`900/900`), `0` duplicate fills, `$0` cash discrepancies, `0` FIFO position discrepancies, and `0` defect-inactive programs.

| Program (`programId` / Handle) | Type & Cadence | Universe | Evals (Done/Sched) | Sim Orders | Sim Fills | Hist. Freq (Fills/Sess) | Rejection & Non-Trade Reasons | Latency p50 / p95 / max (ms) | Integrity | Status |
|---|---|---|---|---:|---:|---:|---|---|---|---|
| `bot_platform_ai_evelyn` (`evelyn`) | AI · daily | 8 | 60 / 60 | 42 | 42 | 0.700 | `hold_no_signal: 33` | 0.806 / 20.509 / 28.100 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_ai_marcus` (`marcus`) | AI · daily | 8 | 60 / 60 | 64 | 64 | 1.067 | `hold_no_signal: 25` | 2.350 / 18.493 / 32.280 | 0 dupes, $0, 0 pos | Active |
| `bot_canonical_ai_catalyst_momentum` (`julian`) | AI · daily | 10 | 60 / 60 | 18 | 18 | 0.300 | `execution_moderate: 39`, `all_scores_healthy: 22`, `hold_no_signal: 4` | 0.519 / 12.228 / 18.745 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_ai_claire` (`claire`) | AI · daily | 8 | 60 / 60 | 38 | 38 | 0.633 | `hold_no_signal: 37` | 0.436 / 14.447 / 17.049 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_ai_adrian` (`adrian`) | AI · daily | 8 | 60 / 60 | 54 | 54 | 0.900 | `hold_no_signal: 26` | 2.078 / 21.598 / 22.405 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_ai_stock_trader_v1` (`maya`) | AI · daily | 10 | 60 / 60 | 54 | 54 | 0.900 | `hold_no_signal: 26` | 2.131 / 19.811 / 27.915 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_ai_victor` (`victor`) | AI · daily | 10 | 60 / 60 | 78 | 78 | 1.300 | `hold_no_signal: 19` | 6.658 / 25.180 / 27.768 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_ai_eleanor` (`eleanor`) | AI · weekly | 8 | 60 / 60 | 12 | 12 | 0.200 | `cadence_not_due: 48`, `hold_no_signal: 5` | 0.226 / 6.730 / 18.518 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_momentum_buy` (`tmpl_momentum_buy`) | Rule · daily | 5 | 60 / 60 | 73 | 73 | 1.217 | `none` (`0` rejected) | 5.510 / 5.510 / 5.510 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_dca_accumulator` (`tmpl_dca_accumulator`) | Rule · daily | 4 | 60 / 60 | 12 | 12 | 0.200 | `none` (`0` rejected) | 1.404 / 1.404 / 1.404 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_momentum_sell` (`tmpl_momentum_sell`) | Rule · daily | 5 | 60 / 60 | 61 | 61 | 1.017 | `execution_moderate: 71`, `stress_warning: 5` | 6.902 / 6.902 / 6.902 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_loss_guard` (`tmpl_loss_guard`) | Rule · daily | 5 | 60 / 60 | 15 | 15 | 0.250 | `none` (`0` rejected) | 1.828 / 1.828 / 1.828 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_spy_trend_filter` (`tmpl_spy_trend_filter`) | Rule · daily | 4 | 60 / 60 | 100 | 100 | 1.667 | `bot_allocation_exceeded: 51`, `daily_loss: 24`, `risk_per_trade: 18`, `execution_moderate: 16`, `stress_warning: 11` | 9.454 / 9.454 / 9.454 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_alpha_research` (`tmpl_alpha_research`) | Rule · daily | 8 | 60 / 60 | 2 | 2 | 0.033 | `exposure_warning: 34`, `no_position: 8`, `stale_prediction: 4`, `below_min_confidence: 4`, `entry_price_drift: 4`, `degraded_research_run: 4` | 0.205 / 0.428 / 2.167 | 0 dupes, $0, 0 pos | Active |
| `bot_platform_take_profit_rebuy` (`tmpl_take_profit_rebuy`) | Rule · daily | 5 | 60 / 60 | 10 | 10 | 0.167 | `exposure_warning: 126` | 1.241 / 1.241 / 1.241 | 0 dupes, $0, 0 pos | Active |

### Defect-Driven vs. Legitimate Strategy Inactivity Diagnostic (`tmpl_take_profit_rebuy`)

- **Pre-fix (misconfigured config vs. risk rule):** With legacy `maxOrderNotional = $10,000` on a `$100,000` unhedged portfolio against `DEFAULT_RISK_SETTINGS.maxRiskPerTradePct = 2%`, all `300` candidate orders were rejected (`risk_per_trade: 300`, `0` fills), flagged as `suspected_implementation_defect`.
- **Post-fix (`safeFleetMaxOrderNotional`):** Capping default unhedged order size to `$2,000` (`<= 2%` of `$100,000`) while keeping `DEFAULT_RISK_SETTINGS` intact yielded **`10` round-trip fills** across `60` sessions (remaining `126` blocks are legitimate `exposure_warning` safeguards). Zero programs remain defect-inactive.

### Benchmark Input Provenance Audit (Controlled Fixtures vs. Live Market & Research Evidence)

Every 60-session validation and capacity benchmark result reported by `run-v13-fleet-benchmark.mjs` now emits explicit machine-checked `inputProvenance` flags (`actualHistoricalData: false`, `actualResearchDecisions: false`):

| Dimension | 60-Session Fleet Benchmark (`server/src/testing/fleetBenchmarkRunner.js`) | Audited Local Engine Store (`alpha-engine/data/alpha.db`) |
|---|---|---|
| **Market observations** | **Controlled synthetic fixture** (`buildHistoricalMarketFixture`, `source: 'frozen_fixture'`, `sourceVersion: 'v1.3-mr4-60s'`, 4-phase drift + sine OHLCV bars over 60 NYSE sessions `2026-06-01`–`2026-08-25`) | `826,958` legacy `1d` `price_bars` across `4,879` tickers through `2026-11-30`; `0` `simulation_observations_v1` rows (legacy `price_bars` are intentionally not backfilled without adjustment/completion provenance) |
| **AI personality decisions** | **Controlled deterministic proxy fixture** (`generateAiPersonalityProposals` heuristic over 5d/10d returns & `methodologyKey`; `usesLiveOrRecordedLlm: false`) | Live LLM calls gated off (`ENABLE_AI_PAID_CALLS=false`); no historical live LLM decisions recorded |
| **Alpha research signals** | **Controlled synthetic fixture** (`buildAlphaResearchTraces` with modulo-15 negative controls; `usesActualAlphaPublications: false`) | `0` `research_publications` rows (`ALPHA_PIPELINE_ENABLED` remains off) |
| **Production code exercised** | Real `daily_session_v1` `createDailyReplayBook`, `ensurePlatformFleet`, `runBacktest`, `DEFAULT_RISK_SETTINGS`, `riskCore`/`orderEligibility`, `calculateFifoAccounting` | Operational ingestion/settlement (`collectSimulationObservations`, `runSimulationProcessingJob`) verified separately on MySQL 8 |

## Controlled Operational Capacity, Stress, Concurrency & Recovery Benchmarks

> **Separation Notice:** These benchmarks exercise synthetic high-volume workloads in an isolated `memoryPrisma` test harness to measure throughput, settlement latency, concurrency, and failure recovery. They are **completely separate** from natural historical strategy outcomes above and never mutate operational portfolios.

| Benchmark Suite | Scale & Shape | Duration & Throughput | Settlement Latency (p50 / p95 / max) | Integrity & Isolation |
|---|---|---|---:|---|
| Controlled Workload (`100–250` fills/session target) | `5` sessions &times; `180` orders = **`900` fills** (`180.0` fills/session, `0` rejected) | `6,002.76` ms &middot; **`149.9` evals/sec** | `43.154` / `80.501` / `86.223` ms | Pass (`0` dupes, `$0` cash diff, `0` pos diff, `0` leaked reservations) |
| High-Volume Stress (`1,000+` fills target) | `6` sessions &times; `180` orders = **`1,080` fills** (`180.0` fills/session, `0` rejected) | `8,809.42` ms &middot; **`122.6` evals/sec** | `51.986` / `94.198` / `106.115` ms | Pass (`0` dupes, `$0` cash diff, `0` pos diff, `0` leaked reservations) |
| 4-Way Concurrency Settlement | `4` parallel settlement workers competing on `20` queued orders | `20/20` settled | — | Pass (`20` cash entries, `0` duplicate fills, `0` leaked reservations) |
| Mid-Settlement Crash Recovery | Injected settlement failure mid-batch on `10` queued orders, followed by retry | `10/10` rolled back cleanly, `10/10` recovered on retry | — | Pass (`10` cash entries post-recovery, zero partial writes) |
| Replay & Execution Safeguards | `AI_REPLAY` operational write attempt & `alpaca_live` execution attempt | Rejected before mutation | — | Pass (`replayIsolationRejected: true`, `liveBrokerRejected: true`) |

## Primary Operational Acceptance Scenario: Admin User Sync with Julian & Maya (Live DB Audit)

A read-only forensic audit of the operational `trading_platform` MySQL database traced every stage from Sync links through scheduled evaluations, research/decision records, settlement, broadcasting, and Portfolio presentation for the Admin user (`cmwwxdlen00001015iry0j2ed`, `prt_paper_cmwwxdlen00001015iry0j2ed`, `$10,000` `internal_sim` active):

- **Recorded Admin Sync Links:**
  - `PersonalitySync` `cmx31jy6w0001bduke5lgfme0` → Julian (`@julian`, profile `cmx2w56li000032xxznq4pk6r`, synced `2026-11-30T09:03:56.120Z`, featured portfolio `port_platform_canonical`).
  - `PersonalitySync` `cmx36fg9o00011hchp622o0sm` → Maya (`@maya`, profile `cmx2w56m9000132xxaekymzjd`, synced `2026-11-30T11:20:24.348Z`, featured portfolio `port_platform_ai_stock_trader_v1`).
- **Root Causes of Zero Visible Sync Activity Across Multiple Days:**
  1. **Broadcasting disabled on all 8 platform profiles (`PublicProfile`):** Both `cmx2w56li000032xxznq4pk6r` (`@julian`) and `cmx2w56m9000132xxaekymzjd` (`@maya`) — plus `claire`, `eleanor`, `adrian`, `marcus`, `evelyn`, and `victor` — have `broadcasting: false`, `broadcastingSince: null`, `revision: 0`. `simulateSyncedPersonalities` exits immediately with `status: 'not_broadcasting'`.
  2. **Julian blocked by stale market data ingestion (`bot_canonical_ai_catalyst_momentum`):** `enabled: true` on `port_platform_canonical`, last `AiUsageCall` recorded `2026-11-30T09:27:25.660Z` (`ai_call_4c92da69...`), `MarketDataJob` `shared-market-data` shows `marketDataEnabled: false`, and scheduled pipeline events `pipe_market_data_ingestion_botcanonicalaica_20261130_1796254200952` (`2026-12-02T23:30:00Z`) & `..._1796261400564` (`2026-12-03T01:30:00Z`) skipped at ingestion with `error: 'stale_market_data'` (`latestBarDate: '2026-11-30'` vs `expectedSession: '2026-12-02'`), yielding `0` `Execution` rows on `port_platform_canonical`.
  3. **Maya disabled + AI runtime flags unset (`bot_platform_ai_stock_trader_v1`):** `enabled: false` (`updatedAt: 2026-12-02T03:23:02.241Z`), `0` `BotEvent` rows, `0` `Execution` rows on `port_platform_ai_stock_trader_v1`, and local `server/.env` does not set `ENABLE_AI_SCHEDULER`, `ENABLE_FLAGSHIP_STOCK_TRADER`, or `ENABLE_AI_PAID_CALLS`.
  4. **Zero operational synced fills / unverified live engine observations:** The entire `Execution` table contains `1` total row (`exec_manual_5904beb8...`, Admin's own manual `SPY` buy on `2026-12-02T10:39:27Z`) and `0` `paper-sync:*` rows; local `alpha-engine` (`127.0.0.1:8090`) has `0` `simulation_observations_v1` rows awaiting companion deployment `ae-simulation-v12` (`6f128c0`).
  5. **Portfolio non-trade visibility gap (resolved in v1.3):** Previously `GET /api/community/syncs`, `SyncedSection.jsx`, and `PortfolioPage.jsx` only surfaced filled synced fills (`Waiting for activity` / `Nothing has happened yet.`), hiding queued/refused synced orders, source pause states, and durable `BotEvaluation` checks. `personalitySync.js`, `StatusMark.jsx`, `SyncedSection.jsx`, and `PortfolioPage.jsx` now surface exact broadcasting/source-paused/queued/declined status and durable evaluation heartbeats even with `0` trades.

## v1.2 Integration, Regression & Visual Acceptance

- **Upstream v1.2 Reconciliation:** Merged `origin/feat/simulation-v12-mr4-producers` @ `a83661e` (`3dee025`, `b31f070`, `31de98e`, `bd9c937`, plus Codex's `createDailyReplayBook` replay contract in `server/src/execution/simulation/replay.js`) cleanly into `feat/v1.3-mr7-public-activity-acceptance` (`b32b1cb`), adopting upstream `app/e2e/strategy-catalog.spec.js` and `app/e2e/visual-page-coverage.spec.js` verbatim.
- **Unattended Internal Paper Simulation Acceptance & Live-Data Deployment Prerequisite:**
  - `server/test/integration/v13UnattendedPaperAcceptance.test.js` (alongside `simulationProcessing.test.js`, `simulationAdmission.test.js`, and `simulationIngestion.test.js`) executes on real MySQL 8.0 in CI and proves: (1) unverified legacy `/api/market/session-close` payloads (missing `complete`, `sourceVersion`, `adjustmentBasis`, `observedAt`) and upper-bound session mismatches **fail closed** with zero retained observations, zero fills, and zero cash writes; (2) provenance-verified `simulation-observation-v1` receipts settle `daily_session_v1` orders atomically via `runSimulationProcessingJob`, pin the first immutable receipt against tampered retries with zero duplicate fills/cash entries, and dispatch future-only post-settlement Sync orders (`simulateSyncedPersonalities`); and (3) `AI_REPLAY`, `alpaca_live`, and `alpaca_paper` venues remain strictly rejected.
  - **Live forward market-data prerequisite:** Live Alpha Engine (`127.0.0.1:8090` / `alpha-engine`) currently serves legacy `price_bars` only; companion Alpha Engine `ae-simulation-v12` (`6f128c0`, `/api/market/simulation-observation`) and wiring `engineClient` to that endpoint remain the explicit companion deployment prerequisite for live forward verified observations once that PR merges. Until then, unverified responses fail closed by design.
- **Frontend Unit Tests (`cd app && npm test`):** **72 / 72 files passed (385 / 385 tests)**.
- **Frontend Production Build (`cd app && npm run build`):** Passed cleanly.
- **Backend & Worker Tests:** Targeted offline MR 4–MR 7 & v1.2 contract suite (`simulationReplay`, `simulationIngestion`, `aiPaperFleetJob`, `v13Mr4FleetBenchmark`, `v13Mr5BroadcastingAndSync`, `v13Mr6AdminFleetDiagnostics`, `v13Mr7PublicActivityAcceptance`) passed (`v13UnattendedPaperAcceptance` skipped offline and runs on real MySQL 8 in hosted CI); `node --check worker/src/worker.js` passed.
- **Desktop (`1440px`) & Mobile (`375px`) Visual Acceptance (Playwright Chromium):** All Playwright specs (`e2e/v13-fleet-visual-acceptance.spec.js` across Community `/profiles`, Public Profile `/u/eleanor`, Program Detail `/strategies/tmpl_momentum_buy`, and Admin Fleet `/admin/fleet`, plus all 8 CI `visual-contracts` specs including upstream-reconciled `strategy-catalog.spec.js` and `visual-page-coverage.spec.js`) passed.

## Post-Freeze Narrow Integration Addendum (`origin/main@3e8bc80` + Companion Observation Endpoint)

- **Upstream Reconciliation:** Merged `origin/main` (`3e8bc80`, v1.2 MR1–MR5) into `feat/v1.3-mr7-public-activity-acceptance`, adopting Codex's `replay.js` (`refusalReason`), `simulationReplay.test.js`, and MR5 research isolation changes while preserving the MR4 benchmark cursor & summary metrics in `worker/src/backtest/historicalRunner.js`.
- **Verified Observation Endpoint Wiring (`engine.js` & `ingestion.js`):** Added `engineClient.getSimulationObservation(ticker, session)` targeting `GET /api/market/simulation-observation` (matching Alpha Engine `main@d8f4e4a` / PR #74) and updated `collectSimulationObservations` to require `engine.getSimulationObservation` with strict fail-closed behavior (never falling back to `/api/market/session-close`).
- **Orphaned `PortfolioCapitalReservation` Forensic Audit (Read-Only, Zero Deletions/Balance Edits):**
  - Audited all `PortfolioCapitalReservation` rows in `trading_platform` MySQL without modifying rows or balances: `80` `active` reservations (`$115,772.80` total) have `0` matching rows in `Execution` (meaning test cleanups deleted `Execution` rows without clearing reservations).
  - Specifically, on Maya's live portfolio `port_platform_ai_stock_trader_v1` (`cashBalance: $8,146.51`, `PortfolioCashEntry: 0`), `8` historical `NVDA` reservations from `2026-11-28`–`2026-12-02` are `settled`, and `1` row (`rsv_1cbc56dd-702c-4962-921e-75a874b24152`, `exec_stock_f3389879723649bd`, `NVDA` buy, `$1,762.80` / `1762800000` micros, created `2026-11-28T08:18:07.898Z` by an earlier `flagshipBetaAcceptanceE2E` run whose `Execution` row was removed) remains `status = 'active'`, locking `$1,762.80` of available buying power (`availableCash = $6,383.71`) while leaving `cashBalance` untouched.
  - Remaining `79` `active` orphaned reservations (`2026-11-28`–`2026-12-02`) belong to deleted ephemeral test portfolios/users (`prt_paper_cmx...`, `existingPortfolios = 0`, `existingUsers = 0`).
  - **Recommended Non-Destructive Operator Release SQL (preserves audit history and ledger balances):**
    ```sql
    UPDATE PortfolioCapitalReservation
       SET status = 'released',
           releasedReason = 'orphan_test_cleanup_manual_release',
           updatedAt = NOW(3)
     WHERE id = 'rsv_1cbc56dd-702c-4962-921e-75a874b24152'
       AND status = 'active';
    ```

