# MR4 — Shared operational order admission

Manual market/target/conditional orders, rule programs, AI research decisions,
Copilot approvals, protective exits, community sync and Buy List initialization
now submit through one daily-model admission boundary. The boundary locks the
portfolio, validates ownership and the active mandate, reserves resources (or
validates the producer's existing reservation), and atomically persists the
versioned queued instruction and its canonical creation audit. Supplied fill
fields cannot become executions. Idempotent retries preserve original timing.

Market orders use DAY; target orders use opening-only LIMIT/GTC; conditional
orders use opening-only STOP/GTC. Quotes and historical source fills are sizing
estimates. The first eligible exchange opening is strictly after actual acceptance.
For rule programs, legacy `simSession` remains the signal deduplication key;
`simulationEligibleSession` is the sole authoritative execution eligibility field.
AI history does not backdate acceptance. Explicit AI replay is refused pending
MR5's isolated research runner.

Account, execution-history and proposal-list reads no longer settle or reconcile
orders. The old scheduled settlement gateway defers. Broker workers and the
internal provider cannot execute operational versioned orders. The background
processor alone confirms eligible retained evidence and settles accounting.
The legacy simulated-account adapter recognizes confirmed daily-model fills.

## Cutover and preservation

The background pass explicitly cancels only legacy queued, unfilled, unsubmitted,
unlocked internal simulation instructions with `simulation_model_retired`, releases
reservations and records an audit. These intents need fresh submission under the
new model. Submitted/ambiguous rows are left for reconciliation. Historical fills
and their model fields are not changed. No historical result is reinterpreted.

The old global historical replay harness remains a known MR5 dependency; do not
release this intermediate stack as completed research isolation.

## Executable data is a release prerequisite

The local Alpha Engine session-close endpoint supplies daily OHLCV and a source
label, but not explicit completion, source revision or adjustment basis. Its
session query is an upper bound and can return an earlier bar. Ingestion rejects
that mismatch and requires all provenance fields; it never invents them. Existing
writers mix adjusted and unadjusted prices, so adjustment basis cannot be inferred.

Until a verified source supplies the contract, orders remain pending, cancel or
expire according to the daily model. Neither the deployment nor intraday data
availability has been verified. This MR does not claim intraday execution or
release readiness. A companion data-source contract and operational acceptance
are required before v1.2 release.

## Validation

Regression coverage includes concurrent admission, reservation/idempotency checks,
manual and AI deferred execution, completed-observation settlement, rejection of
incomplete/current endpoint evidence, exchange close collection boundaries,
read-only proposal listing, legacy cutover and preservation, generic worker
containment, community queueing and updated end-to-end journeys. The MySQL CI gate
includes admission, ingestion and atomic processing tests. Record final run results
in the MR description; inherited frontend failures remain release blockers.
