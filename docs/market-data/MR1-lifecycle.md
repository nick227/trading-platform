# MR 1c: Shared background lifecycle and Admin health

Depends on TradeLoom MR 1a (#210) and the Alpha Engine MR 1b coverage endpoints. This branch is stacked on `codex/market-data-reliability`.

The existing server scheduler resolves coverage from Alpha Engine's curated core, open PositionLots in paper portfolios, enabled paper bots, active research-paper strategy versions and durable account watchlists. It normalizes/deduplicates symbols across users. Core requires quotes/history/research; holdings and programs require history; watchlists require periodic quotes. Search and transient UI subscriptions never enroll securities.

A persisted database lease permits one background pass across server replicas. Core policy refresh and batched Alpha Engine reads run at five-minute cadence; watchlist-only reads run every fifteen minutes. Per-symbol failures back off to one hour while retaining last-known quotes and prior success times. Missing/failed core responses retain the last core policy. The worker subscribes to the persisted universe independently of bots, using ownership-aware subscription deltas and reconnects without duplicate listeners. Simulation workers never publish replay observations as live quotes.

Quote APIs and their engine aliases read LiveQuote without provider fallbacks. Admin → AI/Data includes shared coverage, missing/stale/unverified quotes, observation times, source, history coverage, profile coverage, provider errors, worker state and background scheduler status. A successful read is explicitly distinct from a fresh market observation. Daily closes remain labeled as closes with their original bar timestamp.

## Cursor integration contract

Stocks and Portfolio files are untouched. Use `/api/market/quote/:ticker` or `/api/market/quotes?tickers=...` for polling; bootstrap still includes historical/research reads and is not a quote-polling endpoint. Render null change/volume as unavailable, preserve stale/unknown labels, and display source/observedAt. Do not infer freshness from response time. Existing paper exact-session pricing APIs remain authoritative for fills.

`GET /api/market/watchlist` and `PUT /api/market/watchlist` are authenticated and scoped to `request.user.id`; PUT accepts `{ "symbols": ["AAPL"] }`, at most 200 entries, and replaces that account's list. Cursor must connect the existing browser-only `watchlist_v1` UI to this contract: import local entries into the authenticated account with the user's intended ownership, fetch on account change, and persist subsequent changes. Browser-local lists cannot be observed by a background server before this integration. `/subscribe` is a compatibility acknowledgement only. Canonical storage uses BRK-B; Alpaca stream subscriptions use BRK.B.

## Validation and rollout

- 40 targeted JavaScript tests: cached HTTP reads, aliases, unauthorized watchlist access, deduplication, lease exclusion, retry/recovery, provider timestamps, replay exclusion, stream ownership/reconnect and paper-boundary regressions.
- Frontend production build passes (existing dynamic/static PaperOrderTicket import warning).
- Isolated MariaDB 10.11: both SQL migrations applied from the remote-main schema; Prisma diff reports no differences. Concurrent quote writers, newest-observation protection, scheduler lease contention and reconnect persistence passed against the real database.
- Reproducible database check: generate the Prisma client from the updated schema against an isolated database named `market_test` or `market_data_test`, then run `MARKET_DATA_TEST_DATABASE_URL=... node server/scripts/verifyMarketDataPersistence.mjs`. It clears quote, coverage and job tables in that test database. Optional `MARKET_DATA_TEST_CLIENT` selects an isolated generated client.
- Local two-symbol database batch, 100 warmed reads: median 0.40 ms, p95 0.49 ms. This is not a production HTTP benchmark. HTTP tests separately assert no provider calls.

Apply migrations and deploy the updated server/worker together; old workers must be stopped because they delete old prices and write misleading timestamps. Deploy Alpha Engine MR 1b before enabling this server scheduler. `ENABLE_MARKET_DATA_SCHEDULER=false` is the opt-out; its lifecycle is independent of `ENABLE_AI_SCHEDULER`. Service-level Alpaca credentials are needed for intraday streaming. Alpha Engine needs its existing market-data/research-lifecycle and live-bars schedules enabled; Admin displays their reported state.

Production enablement and runtime verification are outstanding: no production flags, data or deployments were changed. After release, inspect Admin for a completed background pass, new provider observations, active workers, required history/research coverage and reported provider errors. Check persistence through a worker restart and an off-hours interval without page traffic. Full research coverage remains dependent on the existing Alpha Engine research jobs; profile presence is not a guarantee of a complete research report.

## v1.0 release reconciliation

Main already integrated the original MR 1c implementation through d3a0a35, and Cursor fixed the full-suite failures in 85af1ab / 54ffca8. #210 merged; Alpha Engine #64 merged. #211 is retargeted to main for the remaining integration fixes and evidence, rather than re-merging the original stack.

The frontend now hydrates and persists authenticated watchlists using per-account local storage and the shared API. Guest/browser-only entries are kept separate; they are not silently imported into a signed-in account. Failed saves retain account-scoped pending changes for reload retry and show a notice. Requests include an account identity precondition to reject account-switch races. Stock directory/detail consumers expose observation freshness and source; legacy timestamps remain unknown. The administrator CoreSecurity table is now the authoritative application core (Alpha Engine continues maintaining its independent research universe). Existing holdings/program/watchlist coverage is unioned with that core.

Read-only deployed evidence can be reproduced with `node server/scripts/marketDataReleaseEvidence.mjs` inside the API service. It refuses non-paper_daily mode, checks the actual current session, quotes, migrations, job success and worker health, and places no orders.
