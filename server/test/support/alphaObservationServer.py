"""Loopback acceptance fixture: real companion capture and HTTP route, synthetic bars.
No jobs, external feeds, or operational source database are opened.
"""
import sqlite3
import sys
from datetime import datetime
from types import SimpleNamespace
from fastapi import FastAPI
import uvicorn
from app.internal_read_v1.api_routes import router
from app.market_data.simulation_observations import capture, read

conn = sqlite3.connect(':memory:', check_same_thread=False)
args = dict(fetch_started=datetime.fromisoformat('2026-11-27T18:01:00+00:00'),
            observed_at=datetime.fromisoformat('2026-11-27T18:02:00+00:00'))
bars = {'SPY': [('2026-11-27T00:00:00+00:00', 105, 110, 100, 108, 1000)]}
assert capture(conn, bars, **args) == 1
original = read(conn, 'SPY', '2026-11-27')
assert capture(conn, {'SPY': [('2026-11-27', 1, 2, 1, 2, 1000)]}, **args) == 0
assert read(conn, 'SPY', '2026-11-27') == original
conn.commit()
app = FastAPI()
app.state.service = SimpleNamespace(store=SimpleNamespace(conn=conn))
app.include_router(router)
uvicorn.run(app, host='127.0.0.1', port=int(sys.argv[1]), log_level='error')
