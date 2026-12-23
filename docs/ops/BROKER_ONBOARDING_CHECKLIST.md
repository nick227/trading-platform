# Broker onboarding and post-PR #0 ops checklist

Docs-only runbook. Inspected against trading-platform `main` @ `df8b61b6`. Re-query production counts before acting: the figures below are the 2026-12-22 pre-flight snapshot, not a live read.

This checklist is the **ops sequence after PR #0 / Slice 1 lands**. It does not change code, schema, worker, or UI.

Related: Slice 1 pre-flight (legacy jobs, Alpaca single-stream constraint), `BYO_BROKER_OAUTH_AND_DATA_LICENSING_MEMO_2026-12-21.md`, `PARTNER_APPLICATIONS_AND_RIA_BOUNDARY.md`.

---

## 0. Preconditions

Do not start the shutdown until all of these are true:

| Check | Pass condition |
|---|---|
| PR #0 is merged and deployed to `tradeloom-api` and `tradeloom-worker` | Deploy SHA includes the PR #0 commit |
| v2 feed-health cron is un-gated from `ENABLE_AI_SCHEDULER` | After API restart, logs contain `[scheduler] v2 feed health check scheduled (independent of ENABLE_AI_SCHEDULER)` |
| `ENABLE_AI_SCHEDULER` stays `false` on the API | Legacy AI fleet remains off |
| `ENABLE_BROKER_RECONCILIATION_CRON` stays unset / not `true` | Legacy Portfolio reconciliation must not run with Slice 1 |
| `ALLOW_LIVE_TRADING` stays `false` | Live order routing remains disabled |
| Slice 1 broker sync does not import `worker/src/broker`, `clientCache`, or `simulationConfig` | Read adapter lives under `server/src/v2/brokers/` |

On `main` @ `df8b61b6`, `startSchedulers()` returns before arming crons when `ENABLE_AI_SCHEDULER=false`, so `ScheduledJobRun` has no `v2_feed_health` rows. PR #0 is expected to move that cron out from behind the AI flag. If the log line above is missing after deploy, stop and fix that before the rest of this list.

Prod services (Railway): API `tradeloom-api`, worker `tradeloom-worker`. Record flag **names and on/off values only**.

---

## 1. Post-PR #0 legacy shutdown (exact order)

Run every step. Do not skip ahead to turning processors off.

### 1.1 Snapshot flags (read-only)

On `tradeloom-api`:

- `ENABLE_AI_SCHEDULER`
- `ENABLE_MARKET_DATA_SCHEDULER` (unset on Railway currently means **on**)
- `ENABLE_SIMULATION_PROCESSOR` (unset means **on**)
- `BROKER_MODE`
- `ALLOW_LIVE_TRADING`
- `V2_DAYPLAN_INGEST_ENABLED`

On `tradeloom-worker`:

- `WORKER_ORDER_PROCESSING` (must be `simulated` today)
- `BROKER_MODE` (must be `simulated` today)
- `SIM_REPLAY_SESSION`
- `V2_LIVE_FEED_ENABLED`
- `ALERT_DISPATCH_ENABLED`
- `ALLOW_LIVE_TRADING`

Pass: worker is still `WORKER_ORDER_PROCESSING=simulated` and `BROKER_MODE=simulated`. If either is unset, empty, or `normal`, stop. The legacy Alpaca stream would take the single market-data socket and the v2 IEX feed would report `blocked_by_legacy_stream`.

### 1.2 Inspect the 9 queued legacy orders

The 2026-12-22 pre-flight recorded **9 queued legacy orders** (historical; re-count). These are `Execution` rows, not v2 `TradeFill` rows.

Read-only SQL (Railway SSH into the API or a one-off Prisma query):

```sql
SELECT id, userId, portfolioId, botId, ticker, direction, quantity, status,
       origin, simSession, simulationContractVersion, scheduledFor, createdAt
FROM Execution
WHERE status = 'queued'
ORDER BY createdAt ASC;
```

Also count in-flight leftovers that would still be claimed:

```sql
SELECT status, COUNT(*) AS n
FROM Execution
WHERE status IN ('queued', 'processing', 'submitted', 'partially_filled', 'needs_reconciliation')
GROUP BY status;
```

Record:

| Field | Value |
|---|---|
| Queued count (expect 9 until re-queried) | |
| Other non-terminal statuses | |
| Tickers / portfolios / bot ids | |
| Whether any row has `submitAttemptedAt` set | |

Disposition (pick one, write it down, then do it):

1. **Let the simulator settle them** while `ENABLE_SIMULATION_PROCESSOR` is still on, then re-run the queued query until it returns 0. Use this only if the rows are internal_sim / paper simulator orders that cannot reach a broker (`BROKER_MODE=simulated`).
2. **Cancel / refuse them** through the existing simulation retirement path (`retireLegacySimulationOrders`) or an explicit operator cancel, then re-query.
3. **Hold** if any row looks live-broker-bound (`brokerOrderId` set, `submitAttemptedAt` set, or portfolio environment `alpaca_live`). Do not disable the processor until those rows are explained.

Pass: queued count is 0, **or** every remaining queued row is documented as intentionally retained with a named owner. Do not turn the simulation processor off while unexplained queued rows remain: that job is what settles them.

### 1.3 Disable the 9 enabled AI bots

The 2026-12-22 pre-flight recorded **7 platform rule bots already disabled** (2026-12-21) and **9 AI strategy bots still `enabled=true`** (historical; re-count). AI bots are `Bot.botType = 'strategy_based'`.

```sql
SELECT id, userId, portfolioId, name, botType, enabled, deletedAt, updatedAt
FROM Bot
WHERE deletedAt IS NULL
ORDER BY enabled DESC, botType, name;
```

```sql
SELECT botType, enabled, COUNT(*) AS n
FROM Bot
WHERE deletedAt IS NULL
GROUP BY botType, enabled;
```

Disable every remaining enabled bot. Prefer the authenticated pause surface if it is still mounted after PR #0:

```http
PUT /api/bots/:id
{ "enabled": false }
```

If PR #0 unmounted `/api/bots`, pause in the database instead (operator only):

```sql
UPDATE Bot
SET enabled = 0, updatedAt = NOW(3)
WHERE deletedAt IS NULL AND enabled = 1;
```

Re-run the count. Pass: **0** bots with `enabled=1` and `deletedAt IS NULL`. The worker bot engine may still tick in simulator mode; disabling the rows stops new simulated decisions. Do not delete bots.

### 1.4 Set `ENABLE_MARKET_DATA_SCHEDULER=false`

This job is **on by default on Railway** unless the variable is the string `false` (`server/src/jobs/marketDataJob.js`). No v2 code reads `LiveQuote`. Leaving it on costs Alpha Engine reads and DB writes every 5 minutes.

1. Set on `tradeloom-api`: `ENABLE_MARKET_DATA_SCHEDULER=false`
2. Restart / redeploy the API so `startMarketDataJob()` returns immediately
3. Confirm API logs no longer show `[marketDataJob]` ticks
4. Confirm v2 Live / chart / alerts still update (they read `IntradayBar` / `MarketFeedState`, not `LiveQuote`)

Pass: scheduler flag is `false`, API is up, v2 feed still LIVE during regular hours.

### 1.5 Then set `ENABLE_SIMULATION_PROCESSOR=false`

Only after §1.2 queued orders are resolved.

This job is **on unless** `ENABLE_SIMULATION_PROCESSOR=false` (`server/src/jobs/simulationProcessingJob.js`). It settles the legacy $10k/$100k paper simulator every 60 seconds.

1. Confirm queued `Execution` count is acceptable per §1.2
2. Set on `tradeloom-api`: `ENABLE_SIMULATION_PROCESSOR=false`
3. Restart / redeploy the API
4. Confirm API logs no longer show `[simulationProcessingJob]` / `[simulationObservations]` cycles
5. Re-query queued `Execution` rows; they must not grow

Pass: processor flag is `false`, queued count is stable, desk rituals and v2 fills still work.

Leave these **unchanged**:

| Variable | Keep |
|---|---|
| `ENABLE_AI_SCHEDULER` | `false` |
| `ENABLE_BROKER_RECONCILIATION_CRON` | unset / not `true` |
| `V2_DAYPLAN_INGEST_ENABLED` | `true` |
| `WORKER_ORDER_PROCESSING` | `simulated` (or a future explicit v2-only mode; see §1.7) |
| `BROKER_MODE` | `simulated` |
| `V2_LIVE_FEED_ENABLED` | `true` |
| `ALERT_DISPATCH_ENABLED` | `true` |
| `ALLOW_LIVE_TRADING` | `false` |

### 1.6 Confirm `v2_feed_health` starts firing in `ScheduledJobRun`

The job id is `v2_feed_health`. Candidate crons (`America/New_York`, Mon–Fri): `40 9 * * 1-5` and `50 12,15 * * 1-5`. The handler runs only when `now` is within ±3 minutes of **10 minutes after the open** or **10 minutes before the close** (half-days included). Outside regular hours the check is skipped, not failed.

Wait for the next in-session window after the API restart. Then:

```sql
SELECT id, jobId, session, status, reason, startedAt, finishedAt, durationMs
FROM ScheduledJobRun
WHERE jobId = 'v2_feed_health'
ORDER BY startedAt DESC
LIMIT 10;
```

Pass:

- At least one new row exists after the PR #0 deploy
- `status` is `completed` or `failed` (a `failed` row still proves the cron is armed; then use `reason` / `details` to fix the feed)
- No new reliance on `ENABLE_AI_SCHEDULER=true`

If the table is still empty after a full regular session, the cron is not armed. Check API boot logs and that PR #0 actually un-gated `startV2Crons`.

Optional live read: Admin / status feed-health view (`feedHealthView`) plus the latest `WorkerStatus.health.v2LiveFeed`.

### 1.7 Verify the worker stays in simulated / v2-only mode

Alpaca’s free plan allows **one** market-data stream connection per account. `startV2LiveFeed` refuses to start while the legacy stream owns that socket:

```text
legacyStream = !(simProcessing || sim.requested) && WORKER_ORDER_PROCESSING !== 'disabled'
if (legacyStream) → health.v2LiveFeed = 'blocked_by_legacy_stream'
```

Today the v2 feed stays up **because** the worker is in simulator mode. That is accidental and must stay intentional.

On `tradeloom-worker`, confirm:

| Check | Pass |
|---|---|
| `WORKER_ORDER_PROCESSING` | `simulated` |
| `BROKER_MODE` | `simulated` |
| `SIM_REPLAY_SESSION` | `latest` or `YYYY-MM-DD` |
| Boot log | `simulator_mode: … no broker orders are submitted` |
| Heartbeat `health.v2LiveFeed` | `started` (not `blocked_by_legacy_stream`, not `disabled`) |
| Heartbeat `health.alpacaWs` | `disabled` (legacy stream off) |
| `V2_LIVE_FEED_ENABLED` | not `false` |
| Latest `v2_feed_health` | pass during the next check window |

Fail closed: if anyone sets `WORKER_ORDER_PROCESSING` to unset or a non-simulated value, the legacy `dataStream` takes the socket and the desk goes dark. A later **v2-only** worker mode is acceptable only if it also keeps `legacyStream` false and never calls `initDataStream`. Until that mode exists, do not leave simulator flags.

Slice 1 fill sync must use REST (`/v2/account`, `/v2/positions`, `/v2/account/activities`, nested orders). It must not open a second Alpaca **market-data** websocket on the service credentials. Per-user Alpaca OAuth data streams are a separate later slice and still obey the one-connection limit **per user account**.

### 1.8 Shutdown sign-off

| Step | Done | Operator | Time (ET) |
|---|---|---|---|
| PR #0 deployed; v2 cron un-gated | | | |
| Queued legacy orders inspected and resolved | | | |
| 9 AI bots disabled; enabled count = 0 | | | |
| `ENABLE_MARKET_DATA_SCHEDULER=false` | | | |
| `ENABLE_SIMULATION_PROCESSOR=false` | | | |
| `v2_feed_health` row in `ScheduledJobRun` | | | |
| Worker still simulated / v2-only; v2 feed `started` | | | |

---

## 2. Schwab commercial OAuth application checklist

Personal / individual Schwab Trader API apps are single-user. External members require **Trader API – Commercial**. Contact `TraderAPI@Schwab.com`. Review lead time is long; file before promising Schwab in the product.

CadenceDesk today: `connections.js` knows `SCHWAB_OAUTH_CLIENT_ID` and a 48-hour `reconnectWarning` on `refreshExpiresAt`. Connect still returns `authorizeUrl: null`. No callback route exists yet. Register redirect URIs only after the callback path is chosen; the paths below are the proposed contract.

### 2.1 Commercial registration

- [ ] Account type: **Commercial / Third-Party Application** (not Individual)
- [ ] Legal entity, website, and support email match `BRAND` / Terms (`CadenceDesk`, closed beta entity string until counsel publishes the final entity)
- [ ] Application summary: multi-user planning, alerting, and journaling workspace; **read-only** account, order, and transaction sync in this release; no order entry
- [ ] Token security statement: OAuth 2.0 authorization-code only; broker passwords never collected; access and refresh tokens encrypted at rest (AES-256-GCM); 30-minute access token; 7-day refresh token; reconnect prompt before expiry
- [ ] Market data statement: if market-data products are granted, quotes stay inside the authenticating user’s session; no pooling or redistribution
- [ ] Ask Schwab for the commercial compliance / security review timeline and any exchange subscriber agreements
- [ ] Do **not** onboard external users through a personal Schwab developer app

Portal: [https://developer.schwab.com/products/trader-api--commercial](https://developer.schwab.com/products/trader-api--commercial)

### 2.2 Redirect URIs (callback URLs)

Schwab rules (portal callback guide):

- HTTPS for a hosted commercial app
- Exact string match, including trailing slash, scheme, host, port, and path
- `redirect_uri` sent on `/authorize` **must** be identical to one registered callback
- If multiple callbacks are registered, always send `redirect_uri`; omitting it can fail
- Only `authorization_code` is supported

Register distinct URIs per environment. Proposed paths (change only with a matching code change):

| Environment | Proposed callback |
|---|---|
| Production app | `https://cadencedesk.app/api/connections/oauth/schwab/callback` |
| Staging | `https://<staging-app-host>/api/connections/oauth/schwab/callback` |
| Local commercial test | A public HTTPS tunnel URL, registered exactly; do not use `http://localhost` |

Individual-app examples such as `https://127.0.0.1` are for desktop tools. They are the wrong default for a multi-user web app.

- [ ] Each URI is HTTPS
- [ ] No trailing-slash mismatch between portal and `SCHWAB_OAUTH_REDIRECT_URI`
- [ ] Staging and production URIs are both registered before the first external user
- [ ] Callback route verifies `state`, exchanges the code server-side, and never logs tokens

OAuth endpoints (Schwab production):

- Authorize: `https://api.schwabapi.com/v1/oauth/authorize`
- Token: `https://api.schwabapi.com/v1/oauth/token`

Token POST uses HTTP Basic (`client_id:client_secret`) and `application/x-www-form-urlencoded`.

### 2.3 Seven-day refresh-token TTL

Vendor rule used by every Schwab Trader API app:

| Token | Lifetime | What renews it |
|---|---|---|
| Access token | 30 minutes | Refresh grant |
| Refresh token | **7 days from creation** | Full browser `authorization_code` flow after expiry |

Operating rules:

- Plan on a **person** completing Schwab login at least every 7 days. Refreshing the 30-minute access token is not a substitute.
- Persist `accessExpiresAt` and `refreshExpiresAt` on `BrokerConnection`. Set `refreshExpiresAt` to grant time + 7 days unless Schwab’s commercial packet explicitly says a refresh rotates the 7-day ceiling.
- Existing UI/API: `reconnectWarning` is already true for Schwab when `refreshExpiresAt` is within **48 hours** or already past, while `status === 'active'`.
- Refresh the access token several minutes before the 30-minute expiry. If the token response includes a new refresh token, persist it before the next call.
- After refresh expiry: stop sync, keep imported fills, show Reconnect. Do not delete journal rows.
- If a refresh fails, fail closed. Do not retry a spent refresh token in a loop.

- [ ] `refreshExpiresAt` written on every successful grant
- [ ] 48-hour reconnect warning visible on `/settings/connections`
- [ ] Access-token refresh job uses encrypted tokens only
- [ ] Expired refresh → connection `error` or reconnect state, not a silent stall
- [ ] Disconnect still wipes `encryptedAccessToken` / `encryptedRefreshToken` (already implemented)

### 2.4 Required environment variables

Set on **API** (token exchange and refresh). Worker needs the same encryption key material if it ever decrypts tokens; Slice 1 should keep decryption on the API.

| Variable | Required when | Notes |
|---|---|---|
| `SCHWAB_OAUTH_CLIENT_ID` | Schwab connect enabled | Portal App Key. Name already used in `connections.js` |
| `SCHWAB_OAUTH_CLIENT_SECRET` | Schwab connect enabled | Portal Secret. Never expose to the browser |
| `SCHWAB_OAUTH_REDIRECT_URI` | Schwab connect enabled | Exact registered callback |
| `ENCRYPTION_KEY` or `ENCRYPTION_KEY_CURRENT` | Always, once tokens exist | AES-256-GCM. `ENCRYPTION_KEY_PREVIOUS` only during rotation |
| `APP_PUBLIC_URL` (or equivalent) | Callback absolute URL | Must match the registered origin |

Until partner credentials exist, `providerEnabled()` stays false even if a client id is present. Do not flip that in ops; that is an implementation change.

SnapTrade (if Schwab is reached through SnapTrade rather than direct commercial OAuth) uses `SNAPTRADE_CLIENT_ID` and `SNAPTRADE_CONSUMER_KEY`, and SnapTrade’s own connection portal. Direct Schwab commercial OAuth and SnapTrade are different apps; do not mix their redirect URIs.

- [ ] Secrets stored in Railway, not in git
- [ ] API and worker encryption keys match if both decrypt
- [ ] No Schwab secret in client bundles or logs

### 2.5 Schwab go-live verification (paper users first)

- [ ] Commercial app status is Ready For Use
- [ ] Authorize → callback → token exchange succeeds for a staff account
- [ ] `GET` accounts / orders / transactions succeed
- [ ] Order placement is not implemented and is not requested in the UI
- [ ] Access token refresh succeeds inside 30 minutes
- [ ] Day-6 reconnect warning appears
- [ ] After forced refresh expiry, reconnect restores sync without duplicating fills

---

## 3. Alpaca OAuth scope verification

Slice 1 needs **read-only** account, positions, orders, and fill activities for Paper and Live. It must not request trading permission.

Official Alpaca OAuth doc: [Using OAuth2 and Trading API](https://docs.alpaca.markets/us/docs/using-oauth2-and-trading-api) (fetched 2026-12-22).

Documented facts to confirm in a real OAuth app, not only from this page:

| Alpaca statement | Implication for CadenceDesk |
|---|---|
| `scope` is optional. **Read-only endpoint access is assumed by default.** | Slice 1 authorize URL should **omit** `scope`, or send an empty scope |
| Named scopes are only `account:write`, `trading`, and `data` | There is **no** separate `account:read`, `positions:read`, or `activities:read` scope in the published table |
| `trading` = place, cancel, or modify orders | Must **not** be requested while order execution is disabled |
| `account:write` = account configurations and watchlists | Must **not** be requested for fill sync |
| `data` = Data API | Needed only if the same token will call market data; the service IEX stream already uses service-level keys. Do not add `data` unless a later BYO-quotes slice needs it |
| `env=paper` or `env=live` | Request one environment per connect. Omitting `env` asks the user to authorize both |
| One OAuth token covers one live account, one paper account, or one of each | Multiple paper accounts need separate flows |
| Market-data stream: most users have **1** active connection; a second yields `406 connection limit exceeded` | Never start a per-user data stream that fights the user’s other tools, and never use user tokens for the shared v2 feed |

Pasted Alpaca **API keys** are a different surface. Dashboard keys can be created as Read only / Full / Custom, but key permissioning is not OAuth. Live keys are still blocked today by `ALLOW_LIVE_TRADING=false` even for reads. Slice 1 live **read** needs a separate permission from live **trading**. Prefer OAuth with default read-only over pasted live keys.

Activities used for fill sync: `GET /v2/account/activities?activity_types=FILL`. Each fill (including partials) has a stable activity `id`. That id is the natural dedupe key. This is a Trading API route, so default read-only OAuth should cover it **if** the verification below passes.

### 3.1 App registration

- [ ] OAuth client created in the Alpaca dashboard
- [ ] Redirect URIs registered exactly, HTTPS in staging/production:
  - Production proposed: `https://cadencedesk.app/api/connections/oauth/alpaca/callback`
  - Staging proposed: `https://<staging-app-host>/api/connections/oauth/alpaca/callback`
- [ ] `ALPACA_OAUTH_CLIENT_ID` and `ALPACA_OAUTH_CLIENT_SECRET` set on the API only
- [ ] Paper and live are separate `BrokerConnection.environment` values (`alpaca_paper` / `alpaca_live`)

Authorize URL shape for Slice 1 (no trading scope):

```text
https://app.alpaca.markets/oauth/authorize
  ?response_type=code
  &client_id=…
  &redirect_uri=…
  &state=…
  &env=paper
```

Repeat with `env=live` only after live **read** is explicitly allowed. Do not append `scope=trading`.

### 3.2 Scope verification matrix

Use a staff paper account first, then a staff live account with **read-only** intent. Record HTTP status codes. Do not place a real live order.

| # | Action | Expected if default read-only is real |
|---|---|---|
| 1 | Complete OAuth with **no** `scope` parameter | Token response `scope` is empty or otherwise non-trading |
| 2 | `GET /v2/account` | 200; account id matches the connected environment |
| 3 | `GET /v2/positions` | 200 |
| 4 | `GET /v2/orders?status=open&nested=true` | 200; stop / bracket legs visible when present |
| 5 | `GET /v2/orders?status=all&limit=50` | 200 |
| 6 | `GET /v2/account/activities?activity_types=FILL` | 200; each fill has a stable `id` |
| 7 | `POST /v2/orders` with a tiny paper limit far from market | **Rejected** (401/403). If 200, the token can trade — stop and do not ship |
| 8 | `DELETE /v2/orders/{id}` | **Rejected** |
| 9 | `PATCH /v2/account/configurations` | **Rejected** without `account:write` |
| 10 | Repeat 1–9 with `env=live` on a staff live account | Same read success / write rejection. If live reads fail while paper works, file that with Alpaca before promising live sync |
| 11 | Authorize a second token **with** `scope=trading` on paper only | `POST /v2/orders` allowed. Confirms `trading` is the write gate. Revoke that token afterwards |
| 12 | Data API `GET` bars with the no-scope token | Record whether it works without `data`. If it fails, fill sync still does not need `data` |
| 13 | Open Alpaca market-data websocket with the OAuth token while another app streams | Expect `406` if the other app already holds the socket. Document the conflict in Connections copy |

Pass for Slice 1: rows 2–6 succeed and rows 7–9 fail, on paper and on live-read, with **no** `trading` scope.

### 3.3 What to record

| Item | Paper | Live |
|---|---|---|
| Token `scope` string returned | | |
| Account / positions / orders / FILL activities | | |
| Order submit rejected | | |
| Config write rejected | | |
| Data API without `data` scope | | |
| Stream 406 observed | | |

If Alpaca’s live consent screen or token grant includes trading even when `scope` is omitted, stop. Do not store that token. Ask Alpaca for a read-only grant before enabling live connect.

### 3.4 Env vars for Alpaca OAuth (when implemented)

| Variable | Purpose |
|---|---|
| `ALPACA_OAUTH_CLIENT_ID` | Already named in `connections.js` |
| `ALPACA_OAUTH_CLIENT_SECRET` | Server-side code exchange |
| `ALPACA_OAUTH_REDIRECT_URI` | Exact registered callback |
| `ENCRYPTION_KEY` / `ENCRYPTION_KEY_CURRENT` | Token encryption |
| `ALLOW_LIVE_TRADING` | Must stay `false`; live **read** needs its own flag in a later code change |

Service market-data keys (`ALPACA_MARKET_DATA_KEY` / `ALPACA_MARKET_DATA_SECRET`) stay on the worker for the shared IEX stream. They are not user OAuth tokens and must not be used as a stand-in for member fill sync.

---

## 4. After broker connect works (ops, not this PR)

- Read-only sync on; order execution still off
- Legal pages updated from `docs/legal/READ_ONLY_SYNC_AND_PROFILES_REDLINE.md` after counsel review
- Disconnect path remains: wipe tokens, set `revokedAt` / `disconnectedAt`, audit ids only
- Public profiles stay opt-in and unpublished until the profiles spec ships
