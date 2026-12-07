# 02. Playbook Rules and Quantitative Specification

**Owners:** Product and Engineering  
**Status:** Locked baseline, 2026-12-07. Bound by doc 01.  
**Purpose:** Remove discretion from the four playbooks: inputs, routing, four gates, invalidation, and exit framing.

Routing inputs are desk-local fields on the replay pack. They are `structureState`, `volatilityState`, the naive GEX snapshot, and the bars and footprint windows in that pack. The engine does not call Alpha Engine and does not read `risk_on` / `risk_off`.

---

## 1. Desk-local market state

**Higher-timeframe structure (`structureState`).** Computed by the desk engine from the pack's 1H / 4H swings and prior session or weekly value area (`VAH`, `POC`, `VAL`):

- `value_up` — higher swing highs and lows, and current session value migrating above the prior POC or VAH.
- `value_down` — lower swing highs and lows, and current session value migrating below the prior POC or VAL.
- `balanced` — overlapping value, price rotating inside the prior `VAL`–`VAH` without accepted expansion.

**Desk-local volatility (`volatilityState`).** Taken from the pack's naive GEX snapshot (`calculationType: "naive"`). It is a fixture classification for routing, not a measured dealer-hedging regime and not an ADX reading.

- `positive_gamma` — spot above the fixture gamma-flip price. Routing favors mean reversion and failed breaks.
- `negative_gamma` — spot below the fixture gamma-flip price. Routing favors continuation and squeeze playbooks.
- `neutral` — spot near the fixture flip, or the snapshot has no usable skew. Routing uses structure and participation.

**Participation floor.** Configurable on `SessionBudgetProfile`. Seeded default: at least 20,000 contracts on a 5-minute bar, or the pack's stated normalized equivalent. A bar under the floor sets `participationPassed = false` and confirms no playbook.

Provenance on every pack input: `isReplay: true`. Proxy packs also set `isProxy: true`. The Live Desk shows that badge.

## 2. Order-flow primitives

Defined on the pack's `FootprintWindow` so two runs agree.

1. **Extreme absorption (`absorption_detected`).** Opposing aggressive delta or volume clusters in the upper or lower 30% wick of the 5-minute bar, and the close rejects the extreme back inside the body or the opposite half.
2. **Dominance shift (`dominance_shift`).** The next bar, or the intrabar ladder in the fixture, shows an opposing diagonal imbalance at or above the playbook threshold and flips cumulative bar delta in the trade direction.
3. **Failed retest (`retest_confirmed`).** Price pulls back toward the absorption extreme without breaching it, opposing aggression fails to extend, and price resumes in the dominant direction.

## 3. Playbook routing

| Playbook ID | Name | Structure fit | Volatility fit | Otherwise |
|---|---|---|---|---|
| `failed_auction_reversal` | Failed-Auction / Absorption Reversal | `value_up` or `value_down` | `negative_gamma` or `neutral` | `SUPPRESSED` when `balanced` |
| `value_reclaim_mean_reversion` | Value-Area / VWAP Reclaim | `balanced` | `positive_gamma` | `SUPPRESSED` in strong expansion |
| `range_breakout_squeeze` | Range / Value-Breakout & Squeeze | Transition out of `balanced` | `negative_gamma` | `SUPPRESSED` in `positive_gamma` |
| `liquidity_sweep_fade` | Liquidity Sweep & Failed Break | `balanced` or an extended trend | `positive_gamma` or `neutral` | `CONDITIONAL` until the sweep rejects |

Thresholds live in code as `playbookPresets` (doc 06), not in a platform strategy table. Routing is fixed at the plan lock. An hourly drift is recorded against that lock. It does not switch the active playbook. A different playbook requires a new lock.

## 4. Playbook specifications

### `failed_auction_reversal`

- **Context.** `value_up` for longs, or `value_down` for shorts, with participation passing.
- **Location.** Price pulls back into the pre-locked zone outside value, bounded by Fibonacci 0.705 and 0.788 from swing extreme to swing extreme, after an inefficient move or a low-volume node.
- **Confirmation.** Extreme absorption at the zone wick, opposing imbalance at or above 400%, and a failed retest that holds the absorption extreme.
- **Invalidation.** Price trades or closes beyond the 0.886 Fibonacci level, or beyond the failed-seller or failed-buyer extreme.
- **Framing.** Initial stop 2–4 ticks beyond invalidation. Primary target at the prior swing, POC, or the fixture call or put wall, framed at 1.5R–2.0R. The checklist shows the engine's stop, target, and R. The user logs the journal trade.

### `value_reclaim_mean_reversion`

- **Context.** `balanced` structure and `positive_gamma`.
- **Location.** Price extends beyond `VAH`, `VAL`, or the session VWAP band, fails to build value outside, and crosses back inside the boundary.
- **Confirmation.** Absorption of the breakout side outside value, delta flipping back toward value, and a failed retest of the reclaimed boundary.
- **Invalidation.** Re-acceptance outside `VAH` or `VAL` beyond the failed-break extreme.
- **Framing.** Target session `POC` or the opposite value edge. The checklist flags an early-exit condition when price stalls at VWAP or mid-range with opposing delta divergence.

### `range_breakout_squeeze`

- **Context.** `negative_gamma`, or a high-participation expansion out of the opening range or a multi-hour balance.
- **Location.** Price leaves the balance or `VAH` / `VAL` with bar volume at least 1.25 times the rolling average in the pack, and holds a shallow pullback at the breakout ledge.
- **Confirmation.** Opposing delta absorbed at the ledge, then directional imbalance at or above 400%.
- **Invalidation.** Price re-enters the prior balance and closes back inside value.
- **Framing.** Target a measured range expansion, the next fixture gamma wall, or the higher-timeframe swing in the pack.

### `liquidity_sweep_fade`

- **Context.** A prior session high or low, an overnight extreme, or a clustered level stored on the pack.
- **Location.** Price sweeps 2–15 ticks past that level and rejects back inside the prior range within 1–2 five-minute bars.
- **Confirmation.** Exhaustion or absorption beyond the swept level, a sharp delta reversal, and a failed second push at the sweep extreme.
- **Invalidation.** Acceptance beyond the swept swing.
- **Framing.** Target the internal swing midpoint, `POC`, or the opposite range boundary.

## 5. What a confirmed setup is

`overallStatus = PASS` only when all four are true on that bar: `regimeAligned`, `inTargetLocation`, `participationPassed`, `flowConfirmed`, and lifecycle state is not `STAND_DOWN`. Any false gate writes a `SkippedSetup` with `blockedByGate` set to the first failing gate, in that order, or `STAND_DOWN` when the session is already stood down.
