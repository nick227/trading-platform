# TradeLoom v1.2 — Deterministic Simulation Integrity: MR1

Review: [MR1 / PR #218](https://github.com/nick227/trading-platform/pull/218).

Status: persisted contract foundation. No operational producer is switched to v1 in
this MR. Existing order submission, brokerage routing and live-execution containment
are unchanged. The release remains incomplete until all six MRs pass acceptance.

## Dependency order

1. Persist instructions, lifecycle vocabulary, versions and timestamps (this MR).
2. Deterministic exchange/replay clocks, session events and observation eligibility.
3. Durable simulation processing, cancellation/expiration ordering and atomic settlement.
4. Route manual, rule-based, AI, Buy List and community-sync intents through admission;
   remove direct operational fills and account/history read mutations.
5. Isolated research/replay adapters use the same rules and conformance fixtures.
6. Integrated regressions, operational acceptance and a versioned release.

Each MR is tested before its dependent MR integrates. MR1 is an expand-only schema
change; it does not claim to fix after-hours or retrospective fills on its own.

## Version boundary and historical preservation

`simulationContractVersion = 1` pins the persisted instruction schema.
`simulationModelVersion = daily_session_v1` pins execution semantics, independently
of the application release. `simulationClockMode` is `exchange` or `replay`.
The contract is shared with isolated research as pure data/functions; it grants no
permission to write operational portfolios.

All new fields are nullable with no default. NULL contract version means
legacy/unversioned, including external broker executions. There is **no backfill**
from `simSession`, `sourceId`, audit metadata or timestamps. Existing historical
prices, statuses, fees, timestamps and audits remain unchanged. Unknown versions
and incomplete versioned rows fail validation; they must never fall through to an
old fill writer. New admission must explicitly use the current builder.

Historical legacy orders/results remain interpreted by their original model.
MR4 must define a separate cutoff for still-pending legacy orders (cancel/release
with audit or finish under their original model); it must not silently upgrade them.
Changing model rules later requires a new model identifier, not redefining v1.

## Persisted instructions

`Execution` remains the durable order and `Execution.status` is its single lifecycle
state. There is no parallel simulation status column.

| Column | Contract |
| --- | --- |
| simulationOrderType | `market`, `limit`, `stop`; no implied intraday order types |
| simulationTimeInForce | `day` or `gtc` |
| simulationLimitPrice | Exact DECIMAL(20,6), required only for limit orders |
| simulationStopPrice | Exact DECIMAL(20,6), required only for stop orders |
| simulationDecisionAt | Strategy/user decision time in the selected clock |
| simulationAcceptedAt | Intent acceptance time in the selected clock |
| simulationEligibleAt | First permissible future execution event time |
| simulationEligibleSession | Exchange session for that first event |
| simulationExpiresAt | DAY: eligible-session expiry; GTC: NULL |

The builder rejects invalid timestamps, timezone-less strings, unsupported versions,
unknown fields, incompatible prices and precision loss. Decision <= acceptance <
eligibility < DAY expiry. MR2 resolves the actual calendar boundaries; MR1 validates
structure and chronology, not exchange membership. The builder never reads the
host clock. Instruction fields are immutable after admission; replacement is a new
order, not mutation of an existing model or accepted instruction.

`price` remains the existing reference/accounting field, not an order-type or trigger
encoding. `scheduledFor`, `createdAt` and `simSession` are retained for compatibility;
none substitutes for the new explicit timing fields. Execution origin/source fields
continue to describe attribution, not fill semantics.

## Lifecycle

| Persisted status | Public meaning | Allowed next states |
| --- | --- | --- |
| queued | Pending | processing, refused, cancelled, expired |
| processing | Claimed | queued, filled, refused, cancelled, expired, needs_reconciliation, failed |
| needs_reconciliation | Uncertain attempt | filled, refused, cancelled, expired, failed |
| filled | Filled | None |
| refused | Rejected | None |
| cancelled | Cancelled | None |
| expired | Expired | None |
| failed | Technical failure | None |

`expired` is a simulation terminal outcome; external broker status mapping is unchanged.
MR3/MR4 must make all relevant readers/workers recognize it before producing such rows.
An insufficient-funds rejection uses the existing `refused` status and reason/audit
fields. It is not a cancellation. Missing data and unmet conditions remain `queued`,
with `simulationPendingReason`. No synthetic fills or arbitrary retry-limit rejection.
Recoverable processing can return to queued only before a committed/uncertain fill.

The pure transition assertion is not a lock: MR3 must use the existing version,
claim token and database transaction to enforce it atomically. No direct queued ->
filled transition is permitted. Terminal rows cannot reopen. Reconciliation cannot
silently return an uncertain order to queued. This daily model does not claim
partial-fill or intraday liquidity support.

## Observation and lifecycle timestamps

The following nullable fields are written only when the corresponding fact exists:

| Column | Meaning |
| --- | --- |
| simulationTriggeredAt | Eligible event at which a stop activated |
| simulationEventAt | Modeled exchange event time represented by the fill |
| simulationObservedAt | Time of the provider observation used |
| simulationAvailableAt | First time that observation was available to this simulation |
| simulationProcessedAt | Actual time the outcome was recorded |
| simulationObservationId | Stable identity/version of the consumed observation |
| simulationObservation | Immutable evidence snapshot: source, session, event, prices, adjustment basis/version and timing |
| simulationLastEvaluatedAt | Most recent processor evaluation, not a market observation |
| simulationPendingReason | awaiting_session, market_closed, awaiting_observation, condition_not_met, awaiting_data_watermark |

MR2 defines and validates the observation snapshot before use; MR3 persists it with
the fill. Existing `filledAt` remains untouched for historical rows. For v1 it will
represent the modeled event time; `simulationProcessedAt` records delayed processing.
Raw midnight daily-bar storage timestamps must never be promoted to opening/closing
event times. Later corrections to adjusted bars cannot alter a saved fill snapshot.

Daily-data delay is explicit. An intent accepted after an opening event cannot
receive that opening price, even if the daily bar arrives later. A decision made
from a close cannot fill at that same close. Cancellation and expiration must be
ordered against market events, not job execution order. MR2/MR3 must specify an
observation watermark/finalization policy before admitting v1 orders; late data must
not resurrect cancelled or expired orders. DAY expiration is not a data-loss timeout.

## Database rollout and verification

Migration `20261202040000_simulation_execution_contract` adds nullable fields and a
due-order index. It changes no existing data or defaults. Deploy schema before code
that selects the expanded Prisma model. Older application versions can continue
inserting legacy rows with NULL fields. An application rollback can leave the
additive schema in place; never remove columns containing versioned execution evidence.

MR1 does not enable new producers, processors, timers or external calls. Do not
release this foundation as the completed v1.2 milestone. Use a dedicated disposable
database for the migration preservation test; never run it against staging/user data.

## Regression evidence

Local verification on 2026-12-02 (Node 22, disposable MariaDB 10.11):

- Prisma schema validation and client generation passed. The migration matches
  Prisma's schema diff from the pre-MR1 schema.
- 39 pure contract cases passed: legacy preservation, precision, unsupported and
  incomplete versions, chronology, order-type validation and lifecycle transitions.
- 3 real-database migration cases passed: every original column preserved, old
  application inserts remain unversioned, new fields round-trip through Prisma.
- Full backend/worker suite: 172 files passed, 2 skipped; 1,021 tests passed,
  4 skipped. Three skips are the separately executed opt-in migration cases; one
  existing test is skipped. No failing suites remain.
- Worker syntax and `git diff --check` passed.

The new `Simulation integrity` workflow repeats contract and migration checks on
MySQL 8.0. Local MariaDB evidence is not a substitute for that CI gate. No deployed
database was migrated and no operational orders were submitted for these checks.

Run pure checks from `server`:

```sh
npx vitest run test/unit/simulationContract.test.js
```

Run the migration case against a new, empty local database ending in
`_simulation_migration_test` (separate from the full regression database):

```sh
SIMULATION_MIGRATION_DATABASE_URL=mysql://ci:ci_password@127.0.0.1:3306/tradeloom_simulation_migration_test \
  npx vitest run test/integration/simulationContractMigration.test.js
```

The fixture contains the actual pre-MR1 Execution column/index definitions from
`2b6659b`, omitting only relations to unrelated tables. The test applies the checked-in
migration, compares original column values, and removes only its own fixture table.
It refuses nonlocal, incorrectly named or nonempty databases.
