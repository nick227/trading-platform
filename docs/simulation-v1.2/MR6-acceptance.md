# v1.2 — Deterministic Simulation Integrity acceptance

## Integration contract for producers

All operational internal-paper orders use shared admission and the durable
exchange-clock lifecycle. Producers submit instructions and estimates, never fills.
Use `admitSimulationOrder` (or the existing mandate adapter); preserve idempotency,
policy authorization and reservation ownership. External automation restrictions,
live containment and legacy historical fill records remain unchanged.

Alpha Engine companion PR74 provides:

`GET /api/market/simulation-observation?ticker=SPY&session=YYYY-MM-DD`

The authenticated endpoint returns exactly the requested completed session or 404.
Required fields are `symbol`, `session`, `timeframe: "1d"`, `open`, `complete: true`,
`source`, `sourceVersion`, `adjustmentBasis`, `observedAt`,
`modelVersion: "daily_session_v1"`, and `calendarVersion: "xnys_2020_2028_v1"`.
The current writer identifies `alpha-engine/live_bars/yfinance`, a SHA-256 revision,
and `split_dividend_adjusted` (the actual existing fetch basis).

The writer captures only after session completion and before the following opening.
Its first snapshot is immutable, including source observation time. Existing bars
are not retrospectively certified. TradeLoom separately records its first durable
DB receipt (`availableAt`); the source cannot provide or backdate that receipt.
The consumer refuses incompatible versions and never falls back to session-close
quotes. Corrections and retries cannot replace retained evidence.

The model simulates eligible session openings, confirmed only after completed daily
data arrives. It does not infer intraday touches from OHLC highs/lows. Missing or
incomplete evidence leaves an order pending. Observations received at/after the next
opening cannot fill an earlier session. DAY orders expire at the model's next-opening
finalization cutoff; GTC orders can await later eligible sessions. Cancellation wins
receipt ties; an earlier durable receipt may settle during a delayed worker run.
Atomic accounting checks actual execution cost and existing reservations.

## Acceptance and release gates

The cross-repository test starts the actual companion capture module and FastAPI
observation route on loopback with disposable SQLite and synthetic daily bars. It
submits an internal-paper order into disposable MySQL, runs the same cycle invoked
by the scheduler, checks pending before completion, then verifies an eligible fill,
settled reservation, one cash debit and one fill audit. A second cycle proves retry
idempotency and unchanged first receipt. It performs no browser/account/history
reads and opens no external broker or operational source database. This demonstrates
software conformance with controlled observations, not live-feed availability.

Hosted `Simulation integrity` pins companion commit
`6f128c081d822ddbf9dc493458f1141d8c7a1945` and runs this HTTP acceptance after the real
migration-preservation test and fresh schema initialization, followed by atomic
settlement and replay/operational conformance tests. The normal backend, frontend,
AI containment and visual suites remain required. Research clocks and portfolios
remain isolated; historical model outputs are not rewritten.

Deployment uses the existing migrations and scheduler. The Alpha Engine deployment
must include PR74 and its existing live-bars job must run before fresh evidence is
available. A 404 before the first eligible ingestion is expected. No provenance
backfill or retrospective settlement should be used to accelerate rollout.
