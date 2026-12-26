"""Record the Alpha Engine contracts Trading Platform depends on, as versioned fixtures in this repo.

Run from the trading-platform root with Alpha Engine's own interpreter, so the payloads are produced by Alpha Engine's
real code (synthetic bars, no network, no production data):

    ALPHA_ENGINE_CHECKOUT=../alpha-engine ../alpha-engine/.venv/bin/python scripts/contracts/record_alpha_engine.py

Writes server/test/fixtures/alpha-engine/:
  outputs.v1.json            the output inventory (app/contracts/outputs.py) + the day-trading universe and menu
  dayplan.v1.json            alpha-engine-dayplan/v1 as served by GET /api/daytrade/dayplan
  setup-outcomes.v1.json     alpha-engine-setup-outcomes/v1 as served by GET /api/daytrade/outcomes
  earnings.v1.json           alpha-engine-earnings/v1 as served by GET /api/daytrade/earnings

CI reads only these files. Re-record whenever Alpha Engine changes one of these contracts; the TP tests then show
exactly what moved.
"""
from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
AE = Path(os.environ.get("ALPHA_ENGINE_CHECKOUT", ROOT.parent / "alpha-engine")).resolve()
OUT = ROOT / "server/test/fixtures/alpha-engine"
sys.path.insert(0, str(AE))
os.chdir(AE)  # Alpha Engine resolves its calendars and config relative to its root

from app.contracts import outputs as O  # noqa: E402
from app.daytrade import dayplan as D  # noqa: E402
from app.daytrade import earnings as EA  # noqa: E402
from app.daytrade import evaluate as E  # noqa: E402
from app.market_data import intraday_bars as bars_store  # noqa: E402

FIXED_NOW = datetime(2026, 12, 18, 23, 30, tzinfo=timezone.utc)
PLAN_SESSION, SCORED_SESSION = "2026-12-21", "2026-12-18"


def seed(conn, ticker, sessions, base):
    """Deterministic synthetic regular sessions (the same shape Alpha Engine's own tests use)."""
    bars_store.ensure_schema(conn)
    for k, s in enumerate(sessions):
        clock = E.clock_for(s)
        n = int((clock.close - clock.open).total_seconds() // 60)
        bars = []
        for i in range(n):
            p = base + 0.03 * k + (i % 7) * 0.05 + (0.4 if i > n // 2 and k % 3 == 0 else 0)
            bars.append(bars_store.Bar(ts=clock.open + timedelta(minutes=i), open=p, high=p + 0.2, low=p - 0.2, close=p + 0.05, volume=1000))
        bars_store.upsert(conn, ticker, "sip", bars, fetched_at=FIXED_NOW)


def stable(obj):
    """Fixtures must not change on every run: pin machine-specific fields."""
    if isinstance(obj, dict):
        return {k: ("fixture" if k == "code_sha" else stable(v)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [stable(v) for v in obj]
    return obj


def write(name, payload):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_text(json.dumps(stable(payload), indent=2, sort_keys=True) + "\n")
    print("wrote", OUT / name)


def main():
    sha = subprocess.run(["git", "-C", str(AE), "rev-parse", "--short=12", "HEAD"], capture_output=True, text=True).stdout.strip()
    write("outputs.v1.json", {
        "recorded_from": {"repo": "alpha-engine", "commit": sha},
        "outputs": {o.output_id: {"family": o.family, "class": o.cls, "status": o.status} for o in O.OUTPUTS},
        "views": sorted(v.view_id for v in O.DERIVED_VIEWS),
        "daytrade_universe": list(bars_store.UNIVERSE),
        "daytrade_menu": list(D.MENU),
        "earnings_window_days": {"back": EA.BACK_DAYS, "ahead": EA.AHEAD_DAYS},
    })

    conn = sqlite3.connect(":memory:", isolation_level=None)
    cal = [s for s in sorted(bars_store.sessions()) if "2026-11-01" <= s <= SCORED_SESSION]
    for t, base in zip(D.MENU, (680.0, 600.0, 140.0)):
        seed(conn, t, cal, base)
    D.refresh_replays(conn, tickers=D.MENU)
    D.publish(conn, SCORED_SESSION, now=FIXED_NOW - timedelta(days=1))
    D.score_session(conn, SCORED_SESSION, at=FIXED_NOW.isoformat())
    D.publish(conn, PLAN_SESSION, now=FIXED_NOW)
    write("dayplan.v1.json", D.dayplan_response(conn, PLAN_SESSION, today=PLAN_SESSION))
    out = D.outcomes_response(conn, SCORED_SESSION)
    out["generated_at"] = FIXED_NOW.isoformat()
    write("setup-outcomes.v1.json", out)

    EA.refresh(conn, PLAN_SESSION, now=FIXED_NOW, fetch=lambda a, b: [
        {"symbol": "NVDA", "date": "2027-02-24", "epsEstimated": 1.2, "revenueEstimated": 1e9},
        {"symbol": "AAPL", "date": "2027-01-28", "epsEstimated": 2.1, "revenueEstimated": 1e9},
        {"symbol": "ZZZZ", "date": "2027-01-10"},  # outside the universe: Alpha Engine drops it
    ])
    write("earnings.v1.json", EA.earnings_response(conn, list(bars_store.UNIVERSE), PLAN_SESSION))


if __name__ == "__main__":
    main()
