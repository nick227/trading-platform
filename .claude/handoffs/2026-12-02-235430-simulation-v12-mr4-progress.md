# Handoff: TradeLoom v1.2 — MR3 complete, MR4 in progress

## Session Metadata
- Project: /home/administrator/web/alpha-trading-platform/tp-simulation-v12
- Branch: feat/simulation-v12-mr4-producers
- Work is ongoing; this document is continuity state, not a request to stop.

## Current State Summary
User authorized all six Simulation Integrity MRs and repeatedly said proceed. MR1–MR3 are open, stacked, fully backend-validated, not merged/deployed. MR4 has substantial UNCOMMITTED producer/admission/read-side changes and failing tests that must be corrected before committing. Latest user said proceed during MR3 final CI, so continue MR4 autonomously. Do not spawn agents. Do not touch original trading-platform checkout: it has unrelated user UI edits.

## Important Context
- MR1 PR218: branch feat/simulation-v12-mr1-contract, head 4be3b6b. Nullable instructions; no backfill.
- MR2 PR219: branch feat/simulation-v12-mr2-eligibility, head 61b4a46. Pure daily opening model/calendar, clock and deterministic evaluator.
- MR3 PR220: branch feat/simulation-v12-mr3-processing, head 8933c6244c6ae4648dbd09b7771dce4d390cb078. Commits 6e14398 + 8933c62. Hosted 1116 tests pass, 4 skips (3 opt-in migrations tested separately + 1 old skip). MySQL8 gate and AI checks pass.
- All three PRs still fail same FOUR baseline Alpha Engine frontend tests (three AlphaEngine.test.jsx, one JobsTab.test.jsx). Never bypass gates, merge or deploy claiming green. PR220 description has final accurate CI evidence.
- MR4 branch was created from MR3. No MR4 PR/commit yet. Existing repo instructions found no AGENTS.md. No agents authorized.
- User constraints: shared lifecycle, no intraday from daily bars, no retrospective fills, preserve historical results, no research operational writes, preserve external automation/live containment. MR5 isolates explicit research/replay; MR6 integrates/releases.

## Architecture Overview
Daily model executes first opening STRICTLY after acceptance, then confirms after complete daily data. Only opening prices evaluate market/limit/stop; no daily high/low inferred crossing. Data cutoff next actual session opening. DAY waits through cutoff then expires; GTC continues. Cancellation beats receipts at or after request; earlier receipts can win delayed processing. Model bounded NYSE 2020–2028 with DST/holidays.
MR3 adds SimulationSymbol locking barrier and SimulationObservation first-receipt immutable snapshots. Locks portfolio then symbols then executions, READ COMMITTED; no network inside. Claims processing within transaction, commits execution/cash/reservation/audit, rollback leaves queued. Actual cash+fees/other reservations and exact microshare ownership validated. filledAt is confirmation time, simulationEventAt modeled open. Legacy broker/AI claim paths exclude versioned rows. Scheduler runs every minute independent of AI scheduler.

## Critical Files
- server/src/execution/simulation/{contract,calendar,clock,observations,eligibility}.js: MR1/MR2 pure contract/rules.
- server/src/execution/simulation/operational.js: MR3 receipts, cancellation, atomic portfolio settlement.
- server/src/jobs/simulationProcessingJob.js: MR3 durable queue poll; MR4 now also invokes retirement/ingestion in timer.
- server/src/execution/simulation/admission.js: NEW uncommitted MR4 shared reservation/admission.
- server/src/execution/simulation/ingestion.js: NEW uncommitted MR4 strict source adapter, exact session and full metadata required.
- server/src/execution/simulation/legacyPending.js: NEW uncommitted MR4 explicitly cancels unfilled/unsubmitted legacy internal queued orders with simulation_model_retired audit; no reinterpretation. Review policy carefully, document visibly.
- server/test/integration/simulationProcessing.test.js: MR3 20 real-DB tests.
- docs/simulation-v1.2/MR3-processing.md: durable transaction design/limits.

## Work Completed
MR3 completed and pushed; PR220 final body reports final head checks:
- backend job 144031114281, run47041602008: 1116 pass.
- simulation MySQL8 job144031040177, run47041601971: pass.
- AI job144031040477, run47041602076: pass.
- frontend job144031113920: four inherited failures,377 pass.

### MR4 Files Modified
Inspect git diff; all these are UNCOMMITTED:
- admission.js: admitSimulationOrderTx locks portfolio, checks internal/owner/active/bot, database clock, future eligibility. preReserved mode checks matching reservation; otherwise central policy. Always queued, whitelist attribution, clears fill data via omission, atomic audit. admitSimulationOrder transaction wrapper. admitPaperMandateOrder wrapper for saved simulated AI/community mandates. Exact limit/stop retry comparisons use toMicros. Needs stronger testing and review.
- paperOrder.js: replaced manual direct fills and historical condition checks with shared admission. Immediate->market DAY; target->limit GTC; conditional->stop GTC. Latest close is reservation estimate only; missing quote can use submitted estimate. No fill on submission. Old unused paperConditionMet/waiting helpers removed. settleDuePaperOrders only processes versioned portfolios now; account/history no longer invoke it.
- executionsService.js: manual facade calls createPaperOrder; generic create routes internal portfolios through admission; versioned cancellation routes requestSimulationCancellation. Some unused imports remain to clean.
- account.js/executions.js GET handlers: removed settlement side effects.
- copilotProposalService.js: reserved insertion routes shared admission; listUserCopilotProposals now read-only (no deadline reconciliation); route comment corrected.
- stockTraderExecutionService.js: preserves existing reservation transaction then shared preReserved insertion; maps persisted session back to execution object.
- aiBotService.js: three direct producers (BUY, SELL, protective exit) call admitPaperMandateOrder. Explicit replay denied; removed implicit replay inference merely because research session is old. Returned targetSession now persisted future eligibility, not old research date. Must audit remaining stale metadata and risk catches.
- botEngine.js: uses shared preReserved admission for internal portfolios EXCEPT explicit global historical_replay (MR5 still must isolate that runner). Existing broker path retained.
- community personality sync/buy-list init: direct fills replaced by shared paper mandate admission. Sync returns queued, no copied fill fields. Buy-list no synchronous gateway settlement. Need tests/robust per-order policy rejection handling.
- executionGateway.js: compatibility facade returns deferred (no fills) for old/new orders; background processor owns settlement.
- InternalSimulatorProvider.js: submitOrder rejects portfolio-bound operational submissions. Unbound explicit legacy replay harness remains until MR5 (do not mistake it for completed research isolation).
- ingestion.js: latest completed session via MR2 calendar; fetch exact session via engine getSessionClose; requires explicit complete/open/timeframe/source/sourceVersion/adjustmentBasis/observedAt; retains through MR3. Missing metadata logs error and processing still expires/cancels correctly.
- UI text only: TradeTicket Now->Market order, daily opening/confirmation wording; OrderTicket immediate label; PaperOrderTicket reference estimate wording; manualPaperContext observation.model reservation_estimate.

## Data Source Finding / Blocker
Read local alpha-engine (no changes): app/internal_read_v1/api_routes.py session-close endpoint around856 returns ticker,session,open,close,volume,timeframe1d,source only. It can return previous session <= requested bound. NO completion timestamp, revision or adjustment basis.
price_bars has multiple writers: jobs/live_bars.py uses yfinance auto_adjust=True (split+dividend adjusted), other ingest adapters use auto_adjust=False; cannot safely assume adjustment basis from table alone. No source adapter can fabricate this evidence. MR4 adapter must fail closed on existing endpoint. A companion data-contract change/verified source is a RELEASE dependency; do not claim current production will fill v1 orders. Never infer completion from midnight labels/page fetch time.

## Validation / Current Failing Tests
Initial full MR4 run /tmp/tradeloom-mr4-initial.log: 84fail,1032pass. Many obsolete immediate fills, mocks missing SQL clock/reservation, and old replay assumptions.
Changes since that run:
- memoryPrisma test helper now has $queryRaw supporting UTC_TIMESTAMP -> new Date and locks -> [].
- manualPaper.test fixture SQL mock handles clock; expectations future session and reservation-only prices. It now passes.
- paperOrderLifecycle.test rewritten to actual shared admission with memoryPrisma, stale/missing reference pending, limit/stop/idempotency/live containment. Last two null-vs-undefined assertions fixed; rerun.
- researchToTradeHistory.test portfolios now explicitly alpaca_paper (it tests fake broker confirmations), all 20 pass.
- botDirectionCooldown.test was briefly changed to alpaca_paper but REVERTED to internal_sim because it is explicit global historical_replay harness. Removing premature replay guard in botEngine restored all cases. Test enforces original historical model pending MR5.
- riskSchemaDrift.test static create-call locator changed to createOrder; passes.
- simulatedReplay.test passes after retaining unbound historical provider path.
Latest focused /tmp/tradeloom-mr4-round2.log: 7fail,61pass across 6files. Failures:
  * aiAutonomousPaperTrading.test first large BUY/SELL scenario expects retrospective Oct8 target/fill. New target current future. Needs meaningful rewrite to admission+retained observation+background processing (not weakening checks). It uses real DB and deletes executions globally before/after without deleting newly introduced reservations/cash entries; MUST fix cleanup to avoid ghost active reservations across tests.
  * same suite pending eligible fills test expects processPendingAiExecutions immediate old fill; must assert deferred or explicitly invoke processor with valid evidence.
  * same suite protective exit test no exit likely stale ghost reservations or new checks; inspect logs and fixture.
  * aiStrategy.test expects old Nov23 target; should assert future eligibility after acceptance, no retrospective fill.
  * aiPaperExecutionClaims.test 3 old processPendingAiExecutions expectations immediate fill/quarantine; update to deferred/no mutation. Real parallel/rollback coverage now MR3 tests. Preserve legacy low-level claim ownership tests.
Other files from initial run still need recheck/adapt: paperDaily.test (old same-close live simulation now must next opening), executionProvidersP2.test, aiUnattendedPipeline, registrationToSimulatedPortfolioJourney, aiExecutionVenue, aiFlagshipBetaLifecycle, aiMomentumIntelligence, aiStockTraderDailyJob, aiStockTraderExecution, aiDynamicUniverseExpansion, paperFleetBackground. Most unit mocks need real reservation/clock or use createMemoryPrisma; don't loosen production checks to satisfy deficient mocks.

## Immediate Next Steps
1. Inspect latest git diff and failing logs; add real-DB producer conformance tests (manual/AI/community/preReserved, idempotency/concurrent admission/missing data, no GET writes) before broad test updates.
2. Fix integration fixture cleanup for new reservations; implement shared clock injection only as internal dependency if needed for deterministic operational scenarios (never use historical request session as acceptance).
3. Update obsolete fill assertions to shared background processing with explicit completed observations. Keep replay-only harness compatibility scoped until MR5. Re-run focused then full backend and focused frontend.
4. Audit all direct operational writers, pending retirement, metadata target sessions, cancellation behavior, and ingestion errors. Document release data-contract gap and legacy pending policy.
5. Commit/open stacked MR4 only when regression evidence credible; then MR5 isolated research/replay and MR6 integrated acceptance/release. Do not merge while inherited frontend gate fails.

## Environment State
- Disposable local MariaDB running at localhost port13312. Datadir /tmp/tradeloom-simulation-mr1-db, socket /tmp/tradeloom-simulation-mr1-db.sock, log similarly named. Started session27800 earlier, still running. Database clock smoke passed.
- Disposable DBs tradeloom_simulation_regression_test (full schema), tradeloom_simulation_migration_test (must be empty; migration tests clean it).
- Use DATABASE_URL with local root user/port13312 for regression (no password); set ENGINE_URL to localhost port9 for offline tests. These are disposable local resources, not deployment.
- Migration opt-in env SIMULATION_MIGRATION_DATABASE_URL. Run migration suite separately before db push schema in hosted workflow.
- Typical: cwd tp-simulation-v12/server; npx vitest run --no-file-parallelism with above env, redirect huge logs /tmp.
- Do not accidentally use root-relative server/... paths when workdir is already server (happened twice, writes failed harmlessly).
- Use set -e for mutation shell scripts; git diff --check then commit.
- No agents permitted. User approvals persist. No deploy or messages to people authorized.

## Related Resources
- https://github.com/nick227/trading-platform/pull/218
- https://github.com/nick227/trading-platform/pull/219
- https://github.com/nick227/trading-platform/pull/220
- GitHub plugin tools discover via ALL_TOOLS; gh CLI fallback for accurate Actions status (plugin workflow listings sometimes empty).
- session-handoff skill read at /home/administrator/.agents/skills/session-handoff/SKILL.md. Announced use to user; validate this file after editing. Keep it uncommitted/out of release PR unless needed as repo docs.
