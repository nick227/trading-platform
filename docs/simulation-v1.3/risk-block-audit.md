# TradeLoom v1.3 — Risk-Block Audit (Simulation Assumptions vs. Genuine Policy Failures)

## Purpose

Observed local fleet telemetry showed **0 fills across all 8 platform bots** despite **18,000+ evaluation events** (`BotEvent` rows). This audit classifies every observed block or inactivity reason into:
1. **Incorrect Simulation Assumptions / Diagnostic Defects** (fixed in MR 1 without weakening any safeguard), vs.
2. **Genuine Policy Failures / Intended Strategy Guards** (preserved fail-closed).

---

## 1. Observed Defect Findings (Local `trading_platform` Snapshot, Dec 2026)

- `bot_platform_dca_accumulator`: ~6,018 events, 0 executions — repeated `execution_blocked_by_risk` on `SPY` (`reason: "execution_moderate"`, `failedChecks: ["risk_per_trade"]`, `current: 0.0733 > limit: 0.02`, `adjustedQuantity: 0`).
- `bot_platform_loss_guard`: ~6,018 events, 0 executions — repeated `execution_blocked_by_risk` on `SPY` (`reason: "execution_moderate"`, `failedChecks: ["position_size", "risk_per_trade"]`, `current: 1465.84 > limit: 1000`, `0.1466 > 0.02`).
- `bot_platform_momentum_buy`: ~6,000+ events, 0 executions — repeated `execution_blocked_by_risk` on `SPY` (`reason: "execution_moderate"`, `failedChecks: ["position_size", "risk_per_trade"]`, `current: 732.92 > limit: 500`, `0.1466 > 0.02`, `adjustedQuantity: 0`).
- `bot_platform_spy_trend_filter`: `execution_skipped` (`trend_filter_not_confirmed`, `confirmedBars=1 (need >= 2)`).
- `bot_platform_momentum_sell`: `execution_skipped` (`price_change_rise_not_met`, `-3.02% over 20 sessions`).
- `bot_platform_alpha_research`: `execution_skipped` (`no_research_prediction` — `Prediction` table empty for `SPY`).
- `bot_canonical_ai_catalyst_momentum`: `rule_triggered` (`stale_market_data`: `latestBarDate: "2026-11-30"`, `expectedSession: "2026-12-02"`).
- `bot_platform_ai_stock_trader_v1`: `enabled: false`, 0 events, 0 executions.

---

## 2. Classification Matrix

| Code / Check | Observed Behavior | Classification | Resolution |
|---|---|---|---|
| `execution_moderate` on daily liquid ETFs (`SPY` 59.9M vs 65.1M avg, `$43.9B` dollar volume) | `scoreLiquidity` returns `60` whenever `volume / avgVolume < 1.0`. Under `paper_daily` (`unknownAsNotApplicable: true`), liquidity is the sole input for rule bots, scoring `60 < 75` and reducing `1` share (`Math.floor(1 * 0.7) = 0`) on ~50% of normal days. | **Incorrect simulation assumption** | Score `ratio >= 0.80` as `75` when paired with a `$500,000` daily dollar-volume floor; keep `ratio < 0.80` (`60`, `40`, `20`), thin dollar volume (`<= 40`), and `RISK_THRESHOLDS` (`75`) intact. |
| `risk_per_trade` blocking stop-protected rule bots (`tmpl_loss_guard` 10% stop) | `legacyRiskChecks` uses full `positionValue / totalValue` against `2%` even when an explicit stop-loss bounds trade risk, and $5k/$10k accounts cannot buy 1 whole share of SPY (`$733`) under `2%`. | **Incorrect simulation assumption** (when stop-bounded) + **unstandardized capital** (MR 2) | Compute `riskPerTrade = (positionValue * effectiveStop) / totalValue` when an explicit `stop_loss` rule (`0 < pct <= 1`) is active; unprotected orders keep `effectiveStop = 1`. Keep `maxPositionSize` (`10%`) strictly enforced. |
| `RiskGateService` recommendation formatting | `Reduce to ${check.limit * 100}% of portfolio` rendered `Reduce to 100000% of portfolio` because `check.limit` is dollars. | **Diagnostic bug** | Report `settings.maxPositionSize * 100`% and dollar cap `$check.limit`, plus accurate `risk_per_trade` % guidance. |
| UI `execution_moderate` copy | `platformBotsApi.js` mapped `execution_moderate` unconditionally to `"Trading volume too low"`. | **Diagnostic bug** | Format exact `failedChecks` / actual confidence factor via `formatRiskFailureSummary` (server) and updated UI presenter (MR 6/7). |
| 18,000+ duplicate `BotEvent` rows | `replayFeed` runs every 30s and `botEngine` only deduplicates `paper_daily` when an `Execution` exists. | **Simulation lifecycle defect** | Persist 1 canonical `BotEvaluation` per `(botId, evaluationKind, session, symbolScope)` across all outcomes. |
| Stale-data divergence | `replayFeed` processed `2026-11-30` bars on `2026-12-03` while AI jobs skipped with `stale_market_data`. | **Simulation lifecycle defect** | Unify under `sessionFreshnessService` and record `skipped_stale_data` explicitly. |
| `daily_loss`, `drawdown`, `leverage_ratio`, `account_balance`, `concurrent_trades`, `position_size > maxPositionSize`, `risk_per_trade > maxRiskPerTrade` | Blocks orders exceeding account risk limits. | **Genuine policy failure** | **Preserved unchanged (fail-closed).** |
| Low AI/research confidence (`< 0.70` / `execution < 75`), thin dollar volume (`< $500k`), volume collapse (`< 0.80x` / `< 0.25x`), emergency stop | Blocks weak or illiquid entries. | **Genuine policy failure** | **Preserved unchanged (fail-closed).** |
| `trend_filter_not_confirmed`, `price_change_rise_not_met`, `no_qualified_signal` | Skips when market conditions don't match strategy rules. | **Intended strategy condition** | Recorded transparently in `BotEvaluation`; never forced to trade. |
