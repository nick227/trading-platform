# 06. Seeding and Replay Packs

**Owners:** Engineering and QA  
**Status:** Locked baseline, 2026-12-07. Bound by doc 01.  
**Purpose:** Idempotent fixtures so the four-week demo and the determinism test run without a market-data provider, Alpha Engine, or an LLM.

Scripts live in the `trading-platform` server package.

| Command | Effect |
|---|---|
| `npm run db:seed:base` | Upserts the two `SessionBudgetProfile` rows. Safe to re-run. |
| `npm run db:seed:demo` | Upserts `pack_01`–`pack_04` and the demo sessions those packs need. |
| `npm run db:reset:demo` | Removes demo sessions, journal trades, gate rows, and skipped setups, then runs `seed:base` and `seed:demo`. |
| `npm run db:verify` | Checks foreign keys inside the desk, enum values, bar order, pack provenance flags, and that every `activePlaybookId` exists in `playbookPresets`. |

Primary keys and slugs are stable. Upsert only. Demo rows are keyed by slug so a re-seed replaces content in place.

Playbook thresholds are code, in `server/src/sessionDesk/playbookPresets`, not database rows:

| Playbook ID | Preset |
|---|---|
| `failed_auction_reversal` | Fib band 0.705–0.788, invalidation 0.886, imbalance 400%, target frame 1.75R |
| `value_reclaim_mean_reversion` | Reclaim buffer 4 ticks, target POC, imbalance 350% |
| `range_breakout_squeeze` | Volume expansion 1.25×, imbalance 400% |
| `liquidity_sweep_fade` | Sweep limit 15 ticks, rejection window 2 bars |

## 1. Budget profiles (`seed:base`)

Attached to a demo user id in local and test databases. They are not portfolios.

| id | Kind | Drawdown | Daily loss | Consecutive losses | Minutes | 5-minute floor | Micro-habit |
|---|---|---|---|---|---|---|---|
| `budget_prop_50k` | `PROP_EVAL` | 2000 | 1000 | 2 | 90 | 20000 | false |
| `budget_micro_habit` | `PERSONAL` | 500 | 150 | 2 | 90 | 20000 | true |

Starting balance on the prop profile is 50000. Starting balance on the micro profile is 5000. Both are budget labels for the strip. They do not post to `Portfolio.cashBalance`.

## 2. Packs (`seed:demo`)

Each pack sets `isReplay: true`, `calculationType: "naive"`, and the `isProxy` flag below. Bars, footprint windows, and the GEX snapshot are stored on the `ReplayPack` row. Demo sessions point at the pack. The engine computes gates from the pack. Seeded gate rows exist so the audit timeline can be shown before the stepper runs, and `db:verify` checks they match a fresh engine run.

| Slug | Desk-local context | `isProxy` | What the demo shows |
|---|---|---|---|
| `pack_01_absorption_win` | `value_up`, `negative_gamma` | false | Lock, pullback into the 0.705–0.788 zone outside value, wick absorption with a 420% imbalance, journal trade framed near 1.8R and logged as `PROCESS_WIN`. |
| `pack_02_low_participation_skip` | `value_up`, `positive_gamma` | false | Price enters the zone. 5-minute volume is 13200, under 20000. Gate 3 blocks. A `SkippedSetup` records hypothetical R. The audit label is Hypothetical. |
| `pack_03_two_loss_stand_down` | `balanced` | false | One `PROCESS_LOSS` at −1.0R, then one `RULE_VIOLATION` (`EARLY_ANTICIPATION`) at −1.0R. `StandDownMachine` sets `STAND_DOWN` with `MAX_CONSECUTIVE_LOSSES` and blocks a third candidate as `blockedByGate: STAND_DOWN`. |
| `pack_04_hourly_drift` | Morning lock `value_up` / `negative_gamma`. Later hourly bars in the pack read `balanced`. | false | The lock stays on the trend playbook. The hourly check-in records the stall. The regime gate then blocks that playbook. A mean-reversion candidate is a skipped setup until the user locks a new plan. |

`pack_02`'s hypothetical R is a scripted diagnostic of the skip. It is not evidence that the playbook has an edge.

`pack_01` levels, for the fixture the other docs cite:

```json
{
  "slug": "pack_01_absorption_win",
  "symbol": "MNQ",
  "structureState": "value_up",
  "volatilityState": "negative_gamma",
  "calculationType": "naive",
  "isProxy": false,
  "isReplay": true,
  "activePlaybookId": "failed_auction_reversal",
  "suppressedPlaybooks": ["value_reclaim_mean_reversion", "range_breakout_squeeze"],
  "levels": {
    "vah": 21480.0,
    "poc": 21420.0,
    "val": 21365.0,
    "zoneHigh": 21348.0,
    "zoneLow": 21322.0,
    "hardInvalidation": 21295.0,
    "gammaFlip": 21310.0,
    "callWall": 21550.0,
    "putWall": 21250.0
  }
}
```

The symbol `MNQ` marks the fixture's price scale. It does not add MNQ to the hosted equity universe.
