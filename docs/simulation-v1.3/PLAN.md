# TradeLoom v1.3 — Activity-First Autonomous Platform Fleet Plan

## Objective

Establish a continuously operating, transparent platform paper-simulation ecosystem comprising all eight independent AI personalities and platform simulations for every published rule, running on the v1.2 deterministic simulation contract (`simulationContractVersion = 1`, `simulationModelVersion = daily_session_v1`).

## Defect-to-MR Traceability Matrix

| Defect | Root Cause | Resolved In | Required Outcome |
|---|---|---|---|
| 18,000+ repetitive evaluations | `replayFeed` ticks every 30s; `botEngine` only deduplicates when an `Execution` exists | MR 1 | Durable `BotEvaluation` ledger deduplicated per `(botId, evaluationKind, session, symbolScope)` |
| Incorrect risk diagnostics | `scoreLiquidity` penalizes `< 1.0x` daily mean volume as `60 < 75` (`execution_moderate`); `legacyRiskChecks` treats full notional as `risk_per_trade <= 2%`; `RiskGateService` renders `check.limit * 100` (`100000%`); UI maps `execution_moderate` to `"Trading volume too low"` | MR 1, MR 6, MR 7 | Accurate stop-aware risk & dollar-volume-guarded liquidity (`RISK_POLICY_VERSION` bumped), accurate units, exact `failedChecks` |
| Shared portfolio state | `julian` & `maya` share `usr_platform_canonical`; 6 personalities alias rule bots; `tmpl_take_profit_rebuy` lacks a platform bot | MR 2, MR 3 | Dedicated `usr_platform_*` and `port_platform_*` (`internal_sim`, `$100,000` opening capital for new portfolios) per bot |
| Disabled AI personalities | `maya` hardcoded `enabled: false`; 6 personalities have no AI bot; all 8 profiles have `broadcasting: false` | MR 3, MR 5 | All 8 AI personalities enabled & broadcasting by default with explicit operational availability states |
| Stale market data | `replayFeed` accepts multi-day-old bars while `aiStrategyDailyJob` rejects `< expectedSession` | MR 1 | Unified session-aware freshness contract emitting `skipped_stale_data` |
| Missing research | `tmpl_alpha_research` watches `SPY` only; missing predictions look like generic inactivity | MR 1, MR 2 | Multi-symbol curated universe + explicit `research_unavailable` vs `no_qualified_signal` outcomes |
| Inconsistent execution paths | Divergent producer paths; `aiPaperFleetJob` runs Sync before settlement | MR 1, MR 5 | Shared v1.2 admission boundary, atomic background settlement, Sync strictly post-settlement |

## Seven Independently Testable MRs

1. **MR 1 — Simulation Correctness, Risk-Block Audit, Freshness & Durable Evaluations**
   - Formal risk-block audit (`docs/simulation-v1.3/risk-block-audit.md`) without weakening safeguards.
   - Fix daily institutional liquidity scoring (`ratio >= 0.80` with `$500k` dollar-volume floor), stop-bounded `risk_per_trade`, and `%`/`$` formatting bugs.
   - Add expand-only `BotEvaluation` table and deduplication across all evaluation outcomes.
   - Unify session freshness (`sessionFreshnessService`) and distinguish `research_unavailable` from `no_qualified_signal`.
2. **MR 2 — Fleet Configuration, $100k Standardization & Complete Rule Provisioning**
   - Declarative fleet registry (`platformFleetRegistry`), standardized `$100,000` opening capital for new portfolios (strictly preserving historical records and funded balances), independent user/portfolio accounting, explicit schedules, and dynamic provisioning for every published `rule_based` template (including `tmpl_take_profit_rebuy`).
3. **MR 3 — All Eight Independent AI Personalities & Governed Scheduling**
   - Differentiate all 8 AI personalities (`julian`, `maya`, `evelyn`, `marcus`, `claire`, `adrian`, `victor`, `eleanor`) with distinct mandates, curated verified universes, risk stances, and isolated accounts/portfolios; generalize `aiPaperFleetJob` with explicit availability tracking.
4. **MR 4 — Comprehensive Fleet Simulation Benchmarking & Capacity Testing**
   - Isolated replay validation across **30–90 historical sessions** for the complete fleet.
   - Controlled workload benchmarks of **100–250 simulated fills per session** and **stress tests exceeding 1,000 fills**.
   - Measure evaluation throughput, settlement latency, accounting integrity, concurrency, and recovery.
   - Prove every program completes its intended lifecycle under appropriate conditions; separate defect-driven inactivity from legitimate strategy conditions.
   - Strict isolation from operational portfolios; no transaction quotas imposed on forward-running strategies.
5. **MR 5 — Broadcasting Defaults, Explicit Human Controls & One-Click Future-Only Sync**
   - Default `broadcasting: true` (with valid `broadcastingSince`) on platform-owned profiles while preserving admin pause overrides.
   - Explicit, visible, reversible human publication controls on Profile Studio and Public Profile.
   - Future-only Sync (`max(broadcastingSince, sync.createdAt)`) running post-settlement under v1.2 admission.
6. **MR 6 — Centralized Fleet Administration, Comprehensive Diagnostics & Experiment Comparisons**
   - Enrich `/admin/fleet` and `/api/admin/platform-fleet/*` with config/universe/schedule editing, broadcasting controls, dependency health, non-mutating diagnostic test runs, accurate block reasons, and historical experiment comparisons.
7. **MR 7 — Activity-Driven Public Experience & v1.3 Release Acceptance**
   - Make Community, Profiles, and Program Detail feel genuinely active (even when no transactions occur) by exposing durable evaluation heartbeats, curated universes, schedules, and accurate no-trade reasons while **preserving the approved 6-column Community layout and existing design foundations**.
   - Complete MySQL + API + Worker + Playwright release acceptance and publish the v1.3 acceptance record.
