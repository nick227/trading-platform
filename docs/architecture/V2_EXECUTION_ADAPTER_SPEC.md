# V2 Execution Adapter and Safety Contract

**Status:** Implementation-ready spec. Docs only. No code, schema, or UI change in this document.  
**Baseline:** trading-platform `main` @ `5555447f` (PR #0 / #410).  
**Depends on:** Slice 1 read-only Alpaca Paper sync live and verified. Do not start this slice until Paper fills import, disconnect, and feed-health checks pass.  
**Audience:** Claude (or any implementer) after Slice 1.  
**Product rule until a later live release:** Paper only. `ALLOW_LIVE_TRADING` stays `false`. Live order routing stays disabled.

This is the Slice 2 blueprint for **One-Click** and **Auto** execution on CadenceDesk. Slice 1 remains read-only. Nothing in Slice 2 may reuse the legacy bot queue (`worker/src/queues/orderWorker.js`), `clientCache`, `simulationConfig`, or `POST /api/orders` (unmounted in PR #0).

Related: `docs/contracts/ORDER_COMPONENT_CONTRACT.md` (legacy paper ticket), `docs/architecture/CALCULATION_OWNERSHIP.md`, Slice 1 `BrokerReadAdapter` under `server/src/v2/brokers/`.

---

## 1. Scope and hard boundaries

### 1.1 In scope

- A v2 `ExecutionAdapter` with five methods and three capability flags.
- A durable `broker_orders` state machine and a deterministic `client_order_id`.
- Pre-trade hard gates that fail closed.
- `SHADOW` mode that records would-have-sent orders with live bid/ask and never calls `submitBracket`.
- Two-step kill switch: **Pause Auto**, then **Flatten All**.
- Alpaca Paper as the first adapter. Schwab / SnapTrade execution is out of scope.

### 1.2 Out of scope

- Live-money order routing.
- Short sales, options, fractional shares (v2 `TradeFill.qty` is `Int`; `position.js` is long-only).
- Changing Idea Lab, day-plan ingest, or Alpha Engine scoring.
- Turning the worker out of `WORKER_ORDER_PROCESSING=simulated` / `BROKER_MODE=simulated`. The v2 IEX stream must keep Alpaca’s single market-data socket.
- Reusing legacy `Execution` / `Portfolio` rows as the v2 order ledger.

### 1.3 Placement

| Piece | Path | Rule |
|---|---|---|
| Adapter interface + Alpaca Paper adapter | `server/src/v2/execution/` | No imports from `worker/src/broker`, `clientCache`, or `simulationService` |
| Gate engine | `server/src/v2/execution/gates.js` | Pure where possible; reads feed, risk, connection |
| Order loop | `worker/src/v2/executionLoop.js` | Own loop; does not share `priceCache` with legacy bots |
| HTTP | `/api/v2/execution/*` | Behind `authenticate` + `requireVerified` |
| Ledger | new Prisma models in §4 | Additive only |

Slice 1 `BrokerReadAdapter` stays read-only. Execution is a separate adapter on the same `BrokerConnection`. A connection used for sync does not imply trading permission until the user opts into execution **and** the OAuth grant includes Alpaca `trading` (Paper). Default read-only OAuth must not submit.

### 1.4 Modes

| Mode | `submitBracket` | Broker call | UI |
|---|---|---|---|
| `OFF` | unreachable | none | Default after Slice 1. Copy-ticket only. |
| `SHADOW` | not called | none | Logs would-have-sent payload + live bid/ask. Required soak before Paper submit. |
| `PAPER` | Alpaca Paper adapter | Paper REST + trade-updates | One-Click and Auto allowed after SHADOW sign-off. |
| `LIVE` | must throw `LIVE_EXECUTION_DISABLED` | none | Not in this slice. `AlpacaLiveProvider` already throws by construction. |

Environment flags (API + worker, same values):

| Flag | Default | Meaning |
|---|---|---|
| `V2_EXECUTION_MODE` | `off` | `off` \| `shadow` \| `paper` |
| `V2_EXECUTION_ENABLED` | unset / not `true` | Master arm. If not `true`, treat as `off` even if mode is set. |
| `ALLOW_LIVE_TRADING` | `false` | Unchanged. Paper adapter refuses `environment !== alpaca_paper`. |

Fail closed: unknown mode, missing flag, or live environment → no submit.

### 1.5 User intents

Reuse `CalendarEventVersion.mode`: `watching` \| `auto_buy` (column already exists; no v2 writer uses `auto_buy` on this baseline).

| Intent | Trigger | Submit |
|---|---|---|
| One-Click | User confirms the copy-ticket on a `watching` or triggered block | After gates pass |
| Auto | Block `mode=auto_buy` and alert loop emits `trigger` on a LIVE observation | After gates pass |
| Protective replace | User or trail rule changes stop on an open Paper position | `replaceStop` |
| Pause Auto | Kill switch step 1 | Disarm `auto_buy`; no new Auto submits |
| Flatten All | Kill switch step 2 | Cancel working entries, then flatten Paper positions |

Watch alerts stay alert-only unless the block is `auto_buy` **and** execution mode is `shadow` or `paper`. Practice-only Long Shots never submit (`sizingInputs.practiceOnly`).

Long-only. Entry is buy. Stop and target are sells. Flatten is sell-to-close.

---

## 2. `ExecutionAdapter` interface

File: `server/src/v2/execution/ExecutionAdapter.js`. Every broker implements this surface. Callers never import a vendor SDK.

```ts
type ExecutionEnvironment = 'alpaca_paper' // Slice 2. 'alpaca_live' exists only as a refused value.

type CapabilityFlags = {
  supportsNativeBracket: boolean
  supportsStreamingFills: boolean
  tokenTtlHours: number | null  // null = non-expiring key/token; Schwab later is 0.5 access / 168 refresh
}

type BracketLeg = 'entry' | 'stop' | 'target' | 'flatten'

type QuoteSnapshot = {
  symbol: string
  bid: number
  ask: number
  last: number | null
  feed: 'iex'
  observedAt: string // ISO
  ageMs: number
}

type SubmitBracketRequest = {
  userId: string
  brokerConnectionId: string
  planId: string          // CalendarEvent.id
  planVersion: number     // CalendarEventVersion.version
  symbol: string
  qty: number             // integer shares ≥ 1
  limitPrice: number      // buffered buy limit, §5.3
  stopPrice: number
  targetPrice: number
  timeInForce: 'day'
  clientOrderIds: { entry: string; stop: string; target: string }
  quote: QuoteSnapshot
  mode: 'shadow' | 'paper'
}

type AdapterOrder = {
  clientOrderId: string
  brokerOrderId: string | null
  leg: BracketLeg
  status: BrokerOrderStatus
  filledQty: number
  filledAvgPrice: number | null
  submittedAt: string | null
  filledAt: string | null
  rawStatus: string | null
}

interface ExecutionAdapter {
  readonly provider: 'alpaca'
  readonly environment: ExecutionEnvironment
  capabilities(): CapabilityFlags

  submitBracket(req: SubmitBracketRequest): Promise<{
    parent: AdapterOrder
    legs: AdapterOrder[]
  }>

  replaceStop(req: {
    userId: string
    brokerConnectionId: string
    planId: string
    planVersion: number
    symbol: string
    stopPrice: number
    clientOrderId: string  // new stop-leg id for this planVersion
    brokerStopOrderId: string | null
  }): Promise<AdapterOrder>

  cancelOrder(req: {
    userId: string
    brokerConnectionId: string
    clientOrderId: string
    brokerOrderId: string | null
  }): Promise<AdapterOrder>

  flattenAll(req: {
    userId: string
    brokerConnectionId: string
    reason: 'kill_switch' | 'close_out' | 'daily_lock'
  }): Promise<{ cancelled: AdapterOrder[]; closed: AdapterOrder[] }>

  subscribeOrderUpdates(req: {
    userId: string
    brokerConnectionId: string
    onUpdate: (update: AdapterOrder & { event: string; at: string }) => void
  }): Promise<{ unsubscribe: () => Promise<void> }>
}
```

### 2.1 Capability flags

| Flag | Alpaca Paper (required first adapter) | Rule |
|---|---|---|
| `supportsNativeBracket` | `true` if Paper accepts `order_class=bracket` with take-profit + stop-loss | If `false`, the loop must refuse Auto/One-Click. Do not emulate a naked entry. |
| `supportsStreamingFills` | `true` when the per-user trade-updates socket is connected | If `false`, poll `GET` order by `client_order_id` every 2 s while any row is non-terminal. Still never open a second **market-data** socket on the service IEX credentials. |
| `tokenTtlHours` | `null` for Alpaca Paper OAuth/API tokens that do not expire on a short clock | If a number is set, refuse submit when remaining TTL &lt; 5 minutes and mark the connection for reconnect. |

The first adapter **must** report `supportsNativeBracket: true` or Slice 2 does not ship. Legacy `AlpacaClient.submitOrder` is market/limit only and is not this adapter.

### 2.2 Method contracts

**`submitBracket`**

- Paper only. Qty integer. `timeInForce` `day`.
- Entry: buy limit at `limitPrice`. Stop: sell stop at `stopPrice`. Target: sell limit at `targetPrice`.
- Persist `SUBMITTING` + `submitAttemptedAt` **before** the HTTP call (same unknown-outcome rule as `orderWorker.js`).
- On timeout / 5xx / 408 / 425 / 429: parent → `UNKNOWN`. Do not invent `REJECTED`. Reconcile by `client_order_id`.
- On 4xx rejection: parent → `REJECTED`. Release the budget reservation (§5.4).
- Idempotent: a second call with the same entry `client_order_id` returns the existing broker order. Never mint a new id for a retry of the same intent.

**`replaceStop`**

- Only when the position is open (`PARTIALLY_FILLED` entry or `FILLED` entry with shares still held).
- New stop must be **at or above** the current stop (mid-session ratchet: stops only tighten). A lower stop is a hard reject `STOP_WIDEN_FORBIDDEN`.
- If the broker cannot replace in place, cancel the working stop and submit a new stop with the new `client_order_id`. If the new stop is not accepted, immediately flatten that symbol. Never leave a long with no stop.

**`cancelOrder`**

- Cancel by broker id when known, else look up by `client_order_id`.
- Alpaca 422 “already filled/cancelled” is success after a fresh status read.
- Unknown cancel outcome → `UNKNOWN`, then reconcile. Do not assume cancelled.

**`flattenAll`**

- Step A: cancel every non-terminal **entry** for this user+connection.
- Step B: for each long Paper position in symbols CadenceDesk opened or imported for this user, submit a market or marketable sell with leg `flatten` and a deterministic flatten `client_order_id` that includes session + symbol + flatten generation.
- Do not flatten unrelated symbols the user holds outside CadenceDesk unless the user confirmed Flatten All for the whole Paper account. Default Slice 2: flatten **desk-managed** symbols only; the confirm dialog must say so.
- Close-out clock (`closeOutMinutesBeforeClose`, default 5) may call the same method with `reason: 'close_out'` for `auto_buy` / One-Click positions that are not `holdThroughClose`. Alert-only blocks stay alerts.

**`subscribeOrderUpdates`**

- One trade-updates subscription per `(userId, brokerConnectionId)`.
- This is the **trading** websocket, not the IEX market-data socket. It must not use `ALPACA_MARKET_DATA_KEY`.
- On drop: mark fills stale, fall back to poll, raise a desk banner. Do not resubmit.

### 2.3 Errors

Reuse Slice 1 / legacy semantics:

- `BrokerNetworkError` (`retryable: true`) → `UNKNOWN`
- `BrokerRejectionError` (`retryable: false`) → `REJECTED`
- `LiveExecutionDisabledError` if environment is live or `ALLOW_LIVE_TRADING` is checked on a live client

Never log tokens, secrets, or full account numbers.

---

## 3. `client_order_id` hash

Deterministic. Same inputs always produce the same id. Alpaca `client_order_id` max length is 48.

**Inputs:** `userId`, `planId`, `planVersion`, `leg`

`leg` ∈ `entry` \| `stop` \| `target` \| `flatten` \| `replace_stop`

```text
material = userId + "|" + planId + "|" + planVersion + "|" + leg
digest   = lowercase_hex( SHA-256( UTF-8(material) ) )
client_order_id = "v2" + digest[0..45]     // 2 + 46 = 48 chars
```

Rules:

- `planId` is `CalendarEvent.id`. `planVersion` is `CalendarEventVersion.version` at intent time.
- A user edit that creates version `n+1` is a **new** intent. Old working orders for version `n` must be cancelled before a new submit.
- Flatten uses `leg=flatten` and still includes `planId`/`planVersion` of the open block. A kill-switch flatten with no single plan uses `planId="flatten-all"` and `planVersion=` session generation integer stored on the kill-switch row.
- Store the four inputs next to the hash so a collision can be detected. On insert, if the hash exists with different inputs, abort (`CLIENT_ORDER_ID_COLLISION`) and do not submit.
- Retries reuse the same id. The broker de-duplicates.

Do not use `tp_${execution.id}`. That namespace belongs to the legacy queue.

---

## 4. `broker_orders` state machine

Additive table `BrokerOrder` (spec name `broker_orders`). One row per leg. Parent/child via `parentClientOrderId`.

### 4.1 Statuses

```text
INTENT_CREATED
    → SUBMITTING
        → ACCEPTED
            → WORKING
                → PARTIALLY_FILLED
                    → FILLED
                    → CANCELLED
                    → EXPIRED
                → FILLED
                → CANCELLED
                → EXPIRED
                → UNKNOWN
            → REJECTED
            → UNKNOWN
        → REJECTED
        → UNKNOWN
UNKNOWN → ACCEPTED | WORKING | PARTIALLY_FILLED | FILLED | REJECTED | CANCELLED | EXPIRED
         (reconcile only; never SUBMITTING again until broker lookup proves the id is absent)
```

Terminal: `FILLED`, `REJECTED`, `CANCELLED`, `EXPIRED`.  
`UNKNOWN` is not terminal.

| Status | Meaning |
|---|---|
| `INTENT_CREATED` | Gates passed (or SHADOW recorded). Reservation held. Broker not called. |
| `SUBMITTING` | `submitAttemptedAt` written. HTTP in flight or about to start. |
| `ACCEPTED` | Broker returned an order id. Not yet confirmed working. |
| `WORKING` | Broker status `new` / `accepted` / `pending_new` / `held`. |
| `PARTIALLY_FILLED` | `filledQty > 0` and `< qty`. |
| `FILLED` | `filledQty == qty`. |
| `REJECTED` | Broker refused. No shares. |
| `CANCELLED` | User, kill switch, disarm, or replace path cancelled. |
| `EXPIRED` | Day TIF ended unfilled. |
| `UNKNOWN` | Submit/cancel/replace outcome unknown. Reconcile by `client_order_id`. |

Illegal transitions throw and write an audit row. Example: `FILLED` → `WORKING` is illegal. `UNKNOWN` → `SUBMITTING` is illegal.

### 4.2 Row fields (minimum)

| Field | Notes |
|---|---|
| `id` | cuid |
| `userId`, `brokerConnectionId` | owner |
| `planId`, `planVersion` | calendar identity |
| `session`, `symbol` | |
| `leg` | entry / stop / target / flatten / replace_stop |
| `parentClientOrderId` | null on entry |
| `clientOrderId` | unique |
| `brokerOrderId` | unique when known |
| `status` | §4.1 |
| `mode` | `shadow` \| `paper` |
| `qty`, `filledQty` | int |
| `limitPrice`, `stopPrice`, `targetPrice` | as submitted |
| `quoteBid`, `quoteAsk`, `quoteLast`, `quoteAgeMs`, `quoteObservedAt` | snapshot at gate time |
| `reservedRiskCents` | §5.4 |
| `submitAttemptedAt` | set before broker call |
| `lastBrokerSyncAt` | |
| `rejectReason` | |
| `createdAt`, `updatedAt` | |

Unique: `clientOrderId`. Index: `(userId, session, status)`, `(planId, planVersion)`.

SHADOW rows use the same table with `mode=shadow` and never leave `INTENT_CREATED` except to a shadow terminal `SHADOW_LOGGED` (allowed extra status for shadow only). SHADOW must not set `submitAttemptedAt`.

### 4.3 Fills into the desk

On `PARTIALLY_FILLED` / `FILLED`, write `TradeFill` rows from broker fill activities (Slice 1 already imports Paper fills). `source` becomes `paper` for auto/one-click (schema comment already allows `paper`). Dedupe on Slice 1 `(brokerConnectionId, externalFillId)`.

`position.js` remains the position authority. Broker-synced fills win over later manual reports for the same block once matching is defined in Slice 1.

### 4.4 Restart

On worker boot: load every non-terminal `broker_orders` row, look up each `client_order_id` at the broker, apply the mapped status, rebuild reservations from open rows + `RiskDayState`. Never submit a new entry for a plan that already has a non-terminal or `FILLED` entry leg.

---

## 5. Pre-trade hard gates

All gates run on the **server** immediately before `INTENT_CREATED`. The browser preview is not authoritative. Any fail → no row submit, typed reason, reservation not taken (except a reservation attempt that itself fails).

Evaluate in this order. First failure wins.

### 5.1 Session and connection

1. `V2_EXECUTION_ENABLED=true` and mode is `shadow` or `paper`.
2. User verified, connection `status=active`, `environment=alpaca_paper`, not revoked.
3. Execution opt-in recorded for this user (new preference; default off).
4. Kill switch not in Pause Auto / Flatten (Auto blocked by Pause; Flatten blocks everything except the flatten path).
5. Regular session open. No new entries at or after the user’s close-out time.
6. Block is a `trade`, long, levels known, not `practiceOnly`, not a moving VWAP level.
7. `canEnter` from `risk.js`: not locked, not in cooldown, trades left, concurrent cap.
8. Qty from `sizeLong` using **buffered limit** as entry (§5.3), still inside per-trade risk. If buffered risk exceeds `riskPerTradeCents`, shrink qty or refuse `BUFFERED_RISK_EXCEEDS_CAP`.

### 5.2 LIVE feed age &lt; 3 s

Display `LIVE` today means last observation ≤ 5 s and `feed !== 'poll'` (`feedState.js` `LIVE_MS = 5_000`). **Execution is stricter.**

Pass only if all are true:

- `MarketFeedState.feed === 'iex'`
- `streamConnected === true`
- `lastObservedAt` age **strictly less than 3000 ms**
- classified display state is `LIVE`
- symbol is on the IEX stream, not the 15 s poller

Polled overflow symbols never execute.

If bid or ask is missing, fail `QUOTE_INCOMPLETE`. Baseline IEX stream writes last trade only (`iexStream.js` does not persist `bid`/`ask`). Slice 2 **must** subscribe IEX quotes and write `MarketFeedState.bid` / `ask` before Paper submit is armed. SHADOW also requires bid/ask so the log is meaningful.

### 5.3 Bid-ask spread cap and buffered limit entry

**Spread**

```text
spread = ask - bid
maxSpread = max(0.05, round_to_cent(mid * 0.0010))   // 5¢ or 10 bps of mid, whichever is larger
```

Fail `SPREAD_TOO_WIDE` if `bid <= 0` or `ask <= 0` or `ask < bid` or `spread > maxSpread`.

**Buffered limit** (same formula as the copy-ticket in `explain.js` `orderTicket`):

```text
buffer     = max(0.05, round_to_cent(entry * 0.0005))  // 5¢ or 5 bps
limitPrice = round_to_cent(entry + buffer)
```

Also require `limitPrice >= ask` **or** `limitPrice >= entry`. If `ask > limitPrice`, fail `ASK_ABOVE_LIMIT` (do not chase). If `bid` is already through the stop, fail `STOP_ALREADY_HIT`.

Stop and target stay the plan’s recorded prices. Do not widen the stop to make the bracket fit.

### 5.4 Serialized per-user loss-lock budget reservation

Two Auto triggers for the same user can race. Reservations are **serialized per `userId`**.

Implementation: one DB transaction (or `SELECT … FOR UPDATE` on a per-user execution lock row) that:

1. Rebuilds or reads `RiskDayState`.
2. If `lockedAt` is set → refuse `DAY_LOCKED`.
3. Computes remaining loss budget the same way as `computeRiskBudget`:  
   `remaining = dailyLossLimitCents - realizedLossCents` (wins do not raise the limit).
4. Sums `reservedRiskCents` of this user’s non-terminal entry rows + open-trade risk + this intent’s risk at the **buffered limit**.
5. If the sum exceeds remaining budget → refuse `BUDGET_RESERVATION_EXCEEDED`.
6. Else insert `INTENT_CREATED` with `reservedRiskCents` and commit.

Release the reservation when the entry is `REJECTED`, `CANCELLED`, or `EXPIRED` with `filledQty=0`. Convert it to open-trade risk when fills arrive. Partial fills keep a reservation for unfilled shares plus open risk on filled shares.

Never reserve from the client. Never skip the lock because SHADOW “is not real”: SHADOW still takes and releases a shadow reservation so the soak matches Paper.

### 5.5 STALE-feed auto-disarm

If any of these become true for a symbol with `auto_buy` or a One-Click ticket open:

- feed age ≥ 3000 ms
- display state `DELAYED`, `STALE`, or `NO_FEED`
- stream disconnect
- bid/ask missing

Then:

1. Disarm execution on that block (`auto_buy` → `watching` via a system calendar version, or a dedicated `executionArmed=false` flag if a later schema prefers not to rewrite mode).
2. Refuse new submits (`FEED_DISARMED`).
3. Cancel unfilled **entry** legs for that symbol (`cancelOrder`). Leave protective stops on shares already filled.
4. Emit the existing `stale_feed` alert path. Copy stays “Feed is stale — not watching” for alerts; execution copy is “Auto paused — feed not live.”

Re-arm only after the user starts watching / auto again **and** the feed is back inside the 3 s gate. No silent re-arm.

### 5.6 Gate reason codes

`EXECUTION_OFF`, `LIVE_DISABLED`, `NOT_PAPER`, `NOT_OPTED_IN`, `PAUSED`, `MARKET_CLOSED`, `PAST_CLOSE_OUT`, `PRACTICE_ONLY`, `DAY_LOCKED`, `COOLDOWN`, `MAX_TRADES`, `MAX_CONCURRENT`, `FEED_NOT_LIVE`, `FEED_AGE`, `QUOTE_INCOMPLETE`, `SPREAD_TOO_WIDE`, `ASK_ABOVE_LIMIT`, `STOP_ALREADY_HIT`, `BUFFERED_RISK_EXCEEDS_CAP`, `BUDGET_RESERVATION_EXCEEDED`, `FEED_DISARMED`, `NO_NATIVE_BRACKET`, `TOKEN_TTL`, `CLIENT_ORDER_ID_COLLISION`.

---

## 6. SHADOW execution mode

Purpose: prove gates, hashes, reservations, and disarm on the live tape before any Paper submit.

When `V2_EXECUTION_MODE=shadow`:

1. Run the full gate list, including 3 s feed age, spread, buffered limit, and serialized reservation.
2. Write `broker_orders` with `mode=shadow`, status `INTENT_CREATED` then `SHADOW_LOGGED`.
3. Persist the exact `SubmitBracketRequest`, including live `bid`, `ask`, `last`, `ageMs`, and the three `client_order_id`s.
4. **Do not call** `submitBracket`, `replaceStop`, `cancelOrder`, or `flattenAll` on a broker adapter.
5. Release the shadow reservation at window end, disarm, or session close so the next intent sees a clean budget.
6. Desk UI labels every shadow ticket `Shadow · not sent`.

SHADOW soak acceptance (Paper account may be connected read-only from Slice 1):

- At least one full regular session with Auto or One-Click intents on core names.
- Zero broker order POSTs (verify Alpaca Paper order list unchanged by CadenceDesk).
- Every shadow row has bid, ask, and ageMs &lt; 3000.
- A forced stale feed disarms within one alert-loop tick.
- Kill switch Pause Auto stops new shadow intents.

Paper submit stays off until this soak is signed.

---

## 7. Kill switch: Pause Auto, then Flatten All

Two steps. Flatten All is unreachable until Pause Auto has succeeded. Both are server-side; the UI only requests them.

### 7.1 Step 1 — Pause Auto

- Sets `executionPausedAt` for the user (session-scoped; survives reload).
- New Auto submits refuse `PAUSED`. One-Click also refuses while paused (the desk is not a back door).
- Does **not** cancel working orders and does **not** flatten.
- Disarms every `auto_buy` block to watching.
- Banner: `Auto paused`.

### 7.2 Step 2 — Flatten All

Available only while paused. Confirm copy must state: cancels working entries, closes desk-managed Paper positions, cannot be undone.

Order of operations:

1. Confirm pause is already on. If not, refuse.
2. `cancelOrder` every non-terminal entry.
3. Wait until those entries are terminal or `UNKNOWN` (reconcile `UNKNOWN` before selling).
4. `flattenAll({ reason: 'kill_switch' })`.
5. Leave protective stops in place until the flatten sell is accepted; then cancel leftover exit legs.
6. Write audit rows. Banner: `Flatten requested` then `Flat` or `Flatten incomplete` with symbols still open.

If flatten submit is `UNKNOWN`, do not send a second flatten with a new id. Reconcile first.

### 7.3 Resume

Resume requires feed LIVE &lt; 3 s, day not locked, and an explicit user action. Resume does not re-fire missed triggers.

---

## 8. Runtime sequence

```text
alert trigger or One-Click confirm
  → load plan version + connection + feed row
  → hard gates (§5)
  → serial reservation + INTENT_CREATED
  → if SHADOW: log quote + payload, SHADOW_LOGGED, stop
  → SUBMITTING (submitAttemptedAt)
  → adapter.submitBracket
  → ACCEPTED / WORKING / REJECTED / UNKNOWN
  → subscribeOrderUpdates or poll
  → PARTIALLY_FILLED / FILLED → TradeFill + RiskDayState
  → stop/target working at broker (native bracket)
```

Worker placement: extend the v2 worker process that already owns the IEX stream. Do not start legacy `initDataStream`. Keep `WORKER_ORDER_PROCESSING=simulated` so the legacy stream stays off.

API never talks to Alpaca for submit. API writes the intent; the worker is the only submitter. That keeps one writer per `client_order_id`.

---

## 9. HTTP (implementation sketch, not this PR)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v2/execution/status` | mode, paused, capabilities, connection |
| `POST` | `/api/v2/execution/one-click` | `{ planId, planVersion }` |
| `POST` | `/api/v2/execution/arm-auto` | `{ planId }` sets `auto_buy` after gates preview |
| `POST` | `/api/v2/execution/pause` | kill step 1 |
| `POST` | `/api/v2/execution/flatten` | kill step 2, `{ confirm: true }` |
| `POST` | `/api/v2/execution/resume` | clear pause |

All mutating routes re-run gates. `confirm: true` is required for flatten.

---

## 10. Tests the implementer must land

- Hash stability and 48-char length; collision abort.
- Illegal state transitions.
- Submit timeout → `UNKNOWN` → reconcile by `client_order_id` → no second submit.
- Gate table: age 2999 ms pass, 3000 ms fail; poll feed fail; missing bid fail; wide spread fail; ask above limit fail.
- Two concurrent intents, one budget: one reservation wins.
- STALE auto-disarm cancels unfilled entry, leaves stop.
- SHADOW writes bid/ask and never calls the adapter submit spy.
- Pause then Flatten; Flatten without Pause refused.
- Live environment adapter throws; `ALLOW_LIVE_TRADING=false` unchanged.
- Worker still reports `v2LiveFeed=started` and legacy stream disabled.
- Practice-only and moving-level blocks never submit.
- Stop replace cannot widen.

---

## 11. Rollout

1. Slice 1 Paper read-only verified.  
2. Land adapter + schema + gates behind `V2_EXECUTION_ENABLED` unset.  
3. Quote subscription writing bid/ask.  
4. SHADOW soak, one full session.  
5. `V2_EXECUTION_MODE=paper` for staff Paper accounts only.  
6. One-Click before Auto.  
7. Kill switch drill on Paper: Pause, Flatten, reconcile.  
8. Live stays off. Legal pages stay on the Slice 1 “execution disabled” disclosure until a later counsel-reviewed release.

---

## 12. Non-goals for the implementing PR

- No UI redesign beyond the ticket buttons, Shadow label, pause banner, and two-step kill.
- No change to AE `sip_official` scoring.
- No Schwab order routing.
- No resurrection of `/api/orders` or `/api/broker`.
