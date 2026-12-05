import sqlite3
import os
import json
import math

db_path = os.path.expanduser('~/web/alpha-trading-platform/alpha-engine/data/alpha.db')
con = sqlite3.connect(db_path)
cur = con.cursor()

rows = cur.execute("""
    SELECT timestamp, open, high, low, close, volume 
    FROM price_bars 
    WHERE ticker='SPY' AND timeframe='1d' 
    ORDER BY timestamp ASC
""").fetchall()

bars = []
calendar = []
closes = []
for r in rows:
    ts = str(r[0])[:10]
    bars.append([ts, float(r[1]), float(r[2]), float(r[3]), float(r[4]), float(r[5])])
    calendar.append(ts)
    closes.append(float(r[4]))

window = 200
run = 0.0
sma200s = []
for i, c in enumerate(closes):
    run += c
    if i >= window:
        run -= closes[i - window]
    if i >= window - 1:
        sma200s.append(run / window)
    else:
        sma200s.append(float('nan'))

regime_points = []
for i in range(window - 1, len(closes)):
    c = closes[i]
    sma = sma200s[i]
    regime = "risk_on" if c >= sma else "risk_off"
    cnt = 0
    for j in range(i, window - 2, -1):
        if math.isnan(sma200s[j]):
            break
        r_prev = "risk_on" if closes[j] >= sma200s[j] else "risk_off"
        if r_prev != regime:
            break
        cnt += 1
        if cnt >= 5:
            break
    regime_points.append({
        "asOf": calendar[i],
        "regime": regime,
        "confirmedBars": cnt,
        "close": round(c, 4),
        "sma200": round(sma, 4)
    })

out_dir = '/home/administrator/web/alpha-trading-platform/tp-beta/tmp'
os.makedirs(out_dir, exist_ok=True)
out_path = os.path.join(out_dir, 'spy_eval.json')
with open(out_path, 'w') as f:
    json.dump({
        "bars": {"SPY": bars},
        "calendar": calendar,
        "regimes": {"SPY": regime_points},
        "unusable": []
    }, f)

print(f"Exported {out_path} ({len(bars)} bars, {len(regime_points)} regimes)")
