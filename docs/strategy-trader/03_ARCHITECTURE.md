# 03. Session Desk Architecture

**Owners:** Engineering  
**Status:** Locked baseline, 2026-12-07. Bound by doc 01.  
**Purpose:** Place the desk in the existing platform, name the module boundary, and keep replay deterministic.

---

## 1. Where it lives

The desk is a module in `trading-platform`. It does not add an application, a database, or a worker loop.

| Layer | Use |
|---|---|
| API | Fastify, under the existing server. Desk routes are the only writers of desk tables. |
| Domain | `server/src/sessionDesk/`. Pure functions over canonical snapshots. |
| Persistence | Prisma on the platform MySQL database (`provider = mysql`). |
| UI | Vite + React, feature folder `app/src/features/sessionDesk/`. Route `/session-desk`, linked from the account menu. Not a primary-bar destination. Adding the route updates `docs/architecture/PRODUCT_UNIFICATION.md` in the same change. |
| Identity | `SessionBudgetProfile.userId` → `User.id`. |

Redis stays the worker risk cache. The desk does not read or write it. Alpha Engine's SQLite warehouse is not mounted, queried, or migrated.

Weeks 1–4 issue no HTTP call to Alpha Engine and no LLM call. A test around the acceptance walkthrough fails if either client is invoked.

## 2. Domain modules

| Module | Responsibility |
|---|---|
| `MorningBriefEngine` | From a `ReplayPack`, compute structure, levels, playbook routing, and the plan fields the user locks. |
| `HourlyCadenceEvaluator` | On each hourly bar in the pack, record drift versus the locked plan. It does not rewrite locked fields or the active playbook. |
| `FiveMinuteGateEngine` | On each 5-minute close, evaluate the four gates for the active playbook. |
| `StandDownMachine` | Apply consecutive-loss, session-minute, drawdown, and rule-violation rules. Emit `STAND_DOWN`. |
| `SessionAudit` | Read journal trades and skipped setups for the post-session view. Hypothetical R stays labelled. |

Playbook thresholds are `playbookPresets` in this module. They are not `BotTemplate` rows.

## 3. Adapter seam

Domain code accepts canonical types only. The PoC binds one implementation, `ReplayPackAdapter`, which reads `ReplayPack` and returns those types with `isReplay: true`. Vendor payloads have no type in the domain.

A later commercial feed replaces the adapter. That replacement is outside Weeks 1–4. It still may not write Alpha Engine tables, portfolio rows, or executions.

```typescript
export interface DataMetadata {
  provider: string;
  isDelayed: boolean;
  isProxy: boolean;
  isReplay: boolean;
  fetchedAt: string;
}

export interface CanonicalBar {
  symbol: string;
  timeframe: "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  meta: DataMetadata;
}

export interface FootprintWindow {
  symbol: string;
  barTimestamp: string;
  totalVolume: number;
  netDelta: number;
  pocPrice: number;
  maxAskImbalancePct: number;
  maxBidImbalancePct: number;
  wickAbsorptionScore: number;
  meta: DataMetadata;
}

export interface GexSnapshot {
  underlying: string;
  asOf: string;
  volatilityState: "positive_gamma" | "negative_gamma" | "neutral";
  gammaFlipPrice: number;
  callWallPrice: number;
  putWallPrice: number;
  calculationType: "naive";
  meta: DataMetadata;
}
```

`calculationType` is `"naive"` for every PoC snapshot. The UI prints it next to the feed badge.

## 4. Replay pipeline

1. `npm run db:seed:demo` upserts the four packs and their canonical bars, footprint windows, and GEX snapshots (doc 06).
2. The engines read those rows through `ReplayPackAdapter`. They do not call a network market-data client.
3. A second run on the same pack writes the same gate statuses, the same playbook routing, and the same stand-down reason.
4. `feedStatus` on the session snapshot is `replay` for every PoC session.

## 5. Write boundary

Desk routes insert and update only:

- `SessionBudgetProfile`
- `SessionDeskSession`
- `GateEvaluation`
- `JournalTrade`
- `SkippedSetup`
- `ReplayPack`

No desk code path creates or updates `Portfolio`, `Bot`, `BotRule`, `Execution`, or Alpha Engine storage. Logging a journal trade is an insert into `JournalTrade`.

## 6. After the PoC

Documented in doc 08. Not built in Weeks 1–4.

- **Phase 2.** One read-only line on the Morning Brief: `getRegime` for SPY or QQQ, including `asOf`. It does not change routing, gates, or stand-down.
- **Phase 3.** A narrator may paraphrase stored lock, gate, and tag fields after the lock exists. If the paraphrase changes a number, the paraphrase is dropped. The desk candlestick is a Week 3 view of those stored levels (doc 05), not a later decision. Recommendations, publications, and fundamentals stay off the desk.
