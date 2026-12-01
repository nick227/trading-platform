# Simulator modes

TradeLoom bots trade simulated money in an internal simulator (`BROKER_MODE=simulated`, `WORKER_ORDER_PROCESSING=simulated`). Simulated fills are never broker executions, and live trading stays disabled.

| `SIM_REPLAY_SESSION` | Mode | Prices and fills | Use |
|---|---|---|---|
| `YYYY-MM-DD` | `historical_replay` | That one session's daily close, forever | Demos and tests |
| `latest` | `paper_daily` | The latest completed daily close Alpha Engine has. It advances every trading day after Alpha Engine's nightly refresh (≈22:00 UTC). | Ongoing paper trading |

## paper_daily rules
- **Session:** the newest daily close for `SIM_REFERENCE_TICKER` (default SPY), cached for 5 minutes. If that close is older than `SIM_MAX_SESSION_AGE_DAYS` (default 5), the simulator fails closed and nothing trades.
- **Once per session:** a bot acts at most once per symbol per session. Every simulated order records `Execution.simSession`. Filled, open, cancelled and refused orders all use up the session.
- **Fills:** an order fills at the close of the session it was decided on, labelled `simdaily_<session>_…`. If that close is unavailable, the order isn't filled.
- **Symbols:** only symbols with a close for the current session are traded. Today that means Alpha Engine's live universe (SPY, QQQ, AAPL, MSFT, NVDA, AMZN, GOOGL, JPM, XOM, META). Other symbols are skipped as "price unavailable".
- **Research:** the latest live publication, judged at real time, so research ages normally. New research needs Alpha Engine's research pipeline to be running.
- **Rules:** decisions are attributed to the session's close, as in replay. Market hours count as open; intraday time windows aren't meaningful on daily data.

## Known limits
- Daily data only. Alpha Engine has no intraday bars, and its `/api/quote` returns a stale bar, so it must not be used as a live price.
- **Risk policy in the simulator:** execution confidence scores only the inputs that have real data. On daily data that usually means liquidity, plus signal confidence for research bots, and regime and win rate once known. Unknown inputs (signal confidence for rule bots, spread, regime, win rate) are "not applicable" instead of a neutral 50. If no input is known, the score stays 50, so the order is restricted. Thresholds, weights and `RISK_RESTRICT_MODE=block` are unchanged, and weak research is still not approved. Outside the simulator, unknown inputs still count as 50.
- **Stop-loss semantics:** stop-loss rules evaluate on daily closing prices and fill at the next session's open. They do not trigger intraday and cannot guarantee execution at the exact stop price when the market gaps down overnight.

## Portfolio cash

`Portfolio.cashBalance` is the opening cash of an internal portfolio, including zero. Portfolio valuation, central policy, and a portfolio-bound internal simulator use that stored balance, that portfolio's fills, and its external cash entries. They do not read `SIM_STARTING_CASH`.

Registration and the admin seed set `DEFAULT_PAPER_STARTING_CASH` (10,000) only when the portfolio row is first created. An existing balance is not rewritten. Backtests pass their own `startingCash`. That figure is not a portfolio balance.

`SIM_STARTING_CASH` remains only for the legacy simulator that is not bound to a portfolio: `simulatedAccount()` and `SimulatedBroker`. That path still applies one process-wide balance to a user's simulator fills. `BROKER_MODE` and `SIM_REPLAY_SESSION` still select the replay session, the daily-close fill model, and the tradable-symbol list. They do not choose which portfolio a read displays.

## Account reads

`Portfolio.environment` chooses the account read. `internal_sim` is TradeLoom Paper: opening capital is `cashBalance`, current cash adds only external cash entries, and fills are applied once. `initial_funding` and fill cash entries are ledger copies of those figures and are not added again. `alpaca_paper` is a different portfolio. Its cash, equity, and holdings come from that portfolio's `BrokerConnection`. A missing or unreachable connection is unavailable. It is not replaced with the simulator balance or another portfolio's credentials. `alpaca_live` stays unavailable while live execution is disabled.

Reconciliation follows the same boundary. A checkpoint belongs to one portfolio and one paper connection. Internal simulated executions are not compared with an external paper account. A disconnected or replaced connection does not rewrite another connection's executions or checkpoint. If the paper account cannot be observed, the result is unavailable: no simulated balance and no in-sync result are written in its place.

## Deploys
The worker waits for the database schema to match its build before starting any loop (`worker/src/db/schemaGate.js`). This makes it safe for Railway to start the worker before the API's pre-deploy `prisma db push`.
