# Local development startup

Run `npm run dev` from the parent `alpha-trading-platform` directory. Its local
runner starts Alpha Engine, the TradeLoom API, the separate worker and Vite.
`dev:all` additionally starts the optional Streamlit dashboard. The parent
runner is installed outside this Git repository from the versioned
`scripts/workspace/package.json` here. Run `npm run workspace:install` from
TradeLoom to install/update it; `npm run workspace:check` verifies it matches.
The installer preserves unrelated parent scripts and rejects unrelated workspaces.

The API listens immediately. Cache warm-up probes engine health with a five-second
timeout, retries failed initialization with bounded backoff (ten attempts, at most
30 seconds between attempts), and does not refetch entries already warmed.
Exhaustion logs a warning; ordinary request-time cache loading remains available.

The API owns scheduled market-data synchronization and paper-fleet passes.
The separate worker is still needed for its execution queue, rule-bot/replay feed,
backtest queue and strategy-evidence loop. A fleet pass is not a replacement for it.

Retain the existing local paper settings in both server and worker environments:
`BROKER_MODE=simulated`, `WORKER_ORDER_PROCESSING=simulated`, and
`SIM_REPLAY_SESSION=latest`. Check the worker heartbeat for `orderWorker=simulated`
and disabled Alpaca REST/WS. Do not enable broker execution to resolve startup issues.

For local daily prices, the existing Alpha Engine `ALPHA_LIVE_BARS_ENABLED=true`
switch starts its daily-bars scheduler. The full pipeline can remain disabled.
An overdue local database can be refreshed using the existing command, from
Alpha Engine's directory:

```sh
.venv/bin/python -m app.jobs.live_bars --once --db data/alpha.db
```

Check `GET http://127.0.0.1:8090/health`, the job's
`data/live-bars-status.json`, and the API's shared-market-data job/worker heartbeat.
A successful provider request does not imply a current market observation: inspect
`market_date` / `latest_bar_date` and retain existing stale-price restrictions.
The API's background job retries independently of page traffic; its normal
five-minute interval/backoff also applies after an engine startup failure.
