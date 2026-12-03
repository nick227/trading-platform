# TradeLoom v1.2 — MR3: durable operational processing

Review: [MR3 / PR #220](https://github.com/nick227/trading-platform/pull/220).

Stacked on MR2 (#219), which depends on MR1 (#218). This change provides the
operational persistence and settlement boundary. MR4 still owns producer
admission/consolidation, source adapters, and removal of page-triggered legacy
execution. No existing historical execution is assigned a new model.

## Persistence and transaction boundaries

`SimulationObservation` stores the first completed daily opening observation per
symbol/session/model. Subsequent ingestion returns the original snapshot; neither
its price nor its availability changes on retry or correction. The migration adds
two tables only; it does not update Execution history.

`SimulationSymbol` provides a database locking barrier between ingestion,
cancellation and evaluation. Receipt time comes from the database clock after the
lock, not the provider or an HTTP caller. Replay evidence and caller-supplied
availability are rejected. The injected clock dependency exists for deterministic
integration tests; no public route exposes it.

The processor locks Portfolio before symbol barriers, then locks queued executions
and evaluates every order against retained evidence. READ COMMITTED ensures a
receipt/cancellation committed while acquiring locks is visible. No network request
runs inside the transaction. The existing portfolio lock is shared with policy
admission/reservation accounting.

A claim moves queued to processing within the transaction. Pending outcomes return
to queued. A crash, timeout, failed audit or failed cash query rolls the whole
transaction back, leaving durable queued work for the next pass. There is no
externally visible lease that can strand a half-settled order. Old broker and AI
claims explicitly exclude versioned rows; direct broker worker processing also
ignores them.

Confirmed outcomes are ordered by receipt availability, cancellation request, or
expiry finalization, then acceptance and execution ID. This releases an earlier
cancelled reservation before a later confirmation and gives competing workers the
same order under the portfolio lock. A newly received snapshot cannot rewrite an
already terminal outcome.

## Atomic accounting

A fill requires an active matching reservation and internal portfolio ownership.
Research/replay and externally connected portfolios are refused at the boundary.
Actual fill cost includes fees and commission; resource validation excludes only
this execution's own reservation, preserves every other reservation, and includes
external cash adjustments. Cash-read failures abort rather than assume zero flows.
Sells remain bounded to attributable ownership. Inactive portfolios and emergency
stops prevent new fills. Unsupported/corrupt instructions or missing reservations
fail closed and remain available for investigation/retry.

The transaction commits Execution, one idempotent `exec_fill:<id>` cash entry,
reservation finalization and audit together. Existing fixed-point arithmetic,
resource accounting, owner resolution and FIFO PnL are reused. Execution remains
the authoritative fill/position input; this processor does not invoke the legacy
ledger backfill or rewrite historical lots.

`simulationEventAt` records the modeled opening. `filledAt` and
`simulationProcessedAt` record confirmation/settlement time, keeping delayed
confirmation from inserting accounting activity into an earlier session. Observed
and available times, immutable evidence and observation identity are retained
separately. Rejected gap-price attempts retain their evidence without any fill or
cash write. Cancellation and expiry release reservations without cash activity.

## Background operation and data boundary

The existing API scheduler starts a once-per-minute simulation processor independent
of the AI scheduler. `ENABLE_SIMULATION_PROCESSOR=false` disables it. Execution is
the durable queue; a process-local overlap guard is only an efficiency measure.
Multiple API replicas serialize through database locks. Cursor paging prevents a
pending portfolio from starving later portfolios. One portfolio failure is logged
and does not stop the rest of the pass; the queued work retries on the next pass.

The trusted ingestion API is `retainSimulationObservation`. It requires a complete
1d bar, an explicit open, source/version, adjustment basis, and a completion
observation timestamp. **No source adapter is enabled in this MR.** The existing
`getSessionClose` client alone does not establish that full evidence contract.
MR4 must connect an audited source adapter; it must leave data pending if these
fields cannot be established. Neither a cached daily close nor the time of a page
read can substitute for that evidence. No intraday feed is added or implied.

The new processor only consumes contract-v1 operational orders. Existing producers
still create legacy orders until MR4. This MR therefore does not change the current
manual-order user experience or remove the old read-triggered settlement paths.

## Verification

Real-database tests cover first receipt/revisions, concurrent ingestion/processing,
atomic rollback/retry, actual-price cash gaps and fees, withdrawals, owned sells and
FIFO PnL, missing reservations, legacy/replay/external containment, cancellation
precedence/ties, missing/late data, DAY expiry, GTC persistence and background errors.
The migration-preservation suite executes both additive migrations and checks the
preexisting execution columns remain identical. The hosted MySQL 8 workflow runs
that suite before initializing the full disposable operational schema.

Merge in dependency order. The existing Alpha Engine frontend failures remain a
release gate; this change does not bypass checks or include unrelated UI fixes.

Local validation on December 2, 2026: 20 new real-database operational cases pass;
3 actual-migration preservation cases pass. The full backend/worker run passed
1,115 tests with 4 skips (three opt-in migration cases run separately and one
existing skip), followed by the added microshare test and shared reservation suite
(22 cases passing). Hosted checks run on the final branch head.
