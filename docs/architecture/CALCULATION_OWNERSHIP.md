# Calculation ownership (P7)

Status: accepted 2026-12-08. P7 is an audit: it records who owns each quantitative calculation and how
same-named statistics differ. Nothing here consolidates code. The source is the P7 audit of `main` and
production data on 2026-12-08.

Rule: **Alpha Engine measures; Trading Platform interprets and applies policy.** Two simulators may compute
different statistics. The fault is presenting incompatible measurements as if they were the same, so every
statistic shown or stored names its return frequency, annualisation and basis.

## 1. Owners

| Calculation | Owner | Trading Platform's role | Consistency guard |
|---|---|---|---|
| Market regime classification | Alpha Engine (`regime_read.py`) | Copies the SPY snapshot (`MarketRegime`); only the `trend_filter` rule reads it | Label correction in `ALPHA_ENGINE_INTEGRATION.md`; regime timing comparison (P4) |
| Price ranges | Alpha Engine | Reads, never recomputes | Output inventory (`engineOutputs.js`) |
| Historical base rates | Alpha Engine | Reads and cites, with the table's build date | Output inventory |
| Research grading | Alpha Engine (`check_grading.py`) | Writes checks, reads grades | Output inventory |
| Session close and daily bars | Alpha Engine (`price_bars`) | Reads for pricing and fills; the replay feed caches by ticker and session for 10 min | `replayCloseCache.test.js` |
| Exchange calendar `xnys_2020_2028_v1` | Both: Trading Platform derives it by rule, Alpha Engine ships a contract file | Uses its own | Both repositories pin the same digest (`exchangeCalendarParity.test.js`, `test_exchange_calendar_contract.py`) |
| Risk gate scoring | Trading Platform (`worker/src/risk`) | Policy | Unchanged by P7. In simulation the gate gets no regime, so regime fit is the "unknown" default (owner decision 2026-12-08: deferred) |
| Portfolio valuation, P&L and drawdown | Trading Platform (`portfolioValuationService`) | Policy and display | Section 2 |
| Stock screens | Trading Platform's screener for the AI trader; Alpha Engine's discovery for research | Same theme names, different definitions; neither has shown an edge | Section 4 |

## 2. Statistic definitions

| Statistic | Where | Return series | Definition |
|---|---|---|---|
| Sharpe ratio | `aiBotEvaluationLab` | Daily equity returns | mean / sample standard deviation × √252, risk-free rate 0 (`annualizedSharpeZeroRf`); reported only with ≥ 20 returns |
| Sharpe ratio | `metricsService` (template metrics) | — | **Not computed** (removed in P7: per-trade returns can't give a Sharpe ratio). The template route returns `null` |
| `annualReturn` | `metricsService` (template metrics) | Per-trade `returnPct` | mean per-trade return × 252. Mixes frequencies like the old Sharpe; gated to "sufficient" data and has no rows or readers (2026-12-08). Don't display it as an annual return |
| Annualised volatility | `aiBotEvaluationLab` | Daily equity returns | sample standard deviation × √252 |
| Max drawdown | `portfolioValuationService.maxDrawdown` (portfolio, bots, `historicalRunner`) | Equity at each daily close | largest peak-to-trough fall; `pct` relative to the peak; with dates |
| Max drawdown | `aiBotEvaluationLab`, `paperStrategyBacktest`, `paperStrategyForward` | Equity at each simulated session | same basis (peak-relative %, daily), computed inline |
| Win rate | FIFO closed trades (`closedTradeWinRate`, `historicalRunner`); `metricsService` counts fills with `pnl > 0` | — | Different units: closed round trips against individual fills |

Drawdown has one basis everywhere (peak-relative, daily equity), so drawdowns are comparable across simulators.
Sharpe ratios are comparable only within `aiBotEvaluationLab`.

## 3. Simulator methodology

| Simulator | Used for | Decision → fill | Costs | Sizing | Status |
|---|---|---|---|---|---|
| Paper simulator (`InternalSimulatorProvider`, `daily_session_v1`, `paper_daily`) | Live paper bots | Decides at session S's close; fills at the next eligible session's open | None | Bot policy and risk gate | Production; records simulation observations |
| `worker/src/backtest/historicalRunner` | Strategy evidence (`strategyEvidenceService`) | `next_open` (default, realistic) or `same_close` (simulator parity, optimistic) | None | Bot policy; risk gate re-evaluated with point-in-time regime | Research evidence |
| `aiBotEvaluationLab` | Comparing AI arms on a fixed dataset | Per session, slippage-adjusted price | `feePerOrder`, `slippageBps` (0–200) | Arm decisions | Research evaluation |
| `paperStrategyBacktest` / `paperStrategyForward` (Research Partner) | Paper strategy studies | `next_open_paper_replay_v1`: fill at the next open | None; whole shares; no spreads or liquidity limits (stated in `limitations`) | Strategy specification | Research; 5–130 sessions |

These answer different questions, and P7 doesn't merge them (owner decision 2026-12-08: deferred). Their results
aren't interchangeable unless the execution model and costs match. For example, a `same_close` backtest is
optimistic compared with the paper simulator, and a lab run with fees isn't comparable to a no-fee Research
Partner replay.

## 4. Stock screens: same names, different definitions

| Theme | Trading Platform `stockScreener` | Alpha Engine discovery |
|---|---|---|
| Momentum | 20-session return; distance from the 20- and 50-session averages | 50- and 200-session averages; ATR-scaled |
| Volume breakout | Volume against its 20-session average | Volume z-score |

Neither has demonstrated predictive skill. Cite them by system, never as one "momentum score".

## 5. Retired in P7

- **Unreachable worker risk analytics:** `riskDashboard`, `botLeaderboard`, `botDegradationDetector`,
  `riskOutcomeAnalyzer`, `capitalAllocator` and `regimeAwareRisk`. `regimeAwareRisk` read Alpha Engine's regime
  score as bullishness; it is the strength of the current label.
- **Template metrics:** the per-trade Sharpe ratio.

## 6. Deferred (owner decisions, 2026-12-08)

- Regime input to the risk gate in simulation.
- Consolidating the simulators.
- Consolidating Alpha Engine's legacy regime modules (`regime`, `regime_manager`, `regime_v3`,
  `regime_v3_redesigned`; only legacy trading and ML code imports them).
