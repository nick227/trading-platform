# MR5 — Isolated research and deterministic replay

The daily replay book uses the same versioned exchange calendar, persisted
instruction shape, opening eligibility, observation cutoff, correction pinning,
cancellation tie and expiry rules as operational processing. Its clock advances
explicitly. It has no database, broker, operational account IDs or callback write
adapter. Cash, reservations and holdings exist only in detached research values.

The historical backtest runner accepts `daily_session_v1` and uses this book for
execution. It requires frozen, provenance-bearing observations, never derives
executable evidence from OHLC arrays. The dataset loader retains source snapshots
and fingerprints them with the run. Research models availability at source receipt
(zero transport delay); this is an explicit research assumption, not a backdated
operational receipt. Missing source snapshots cannot masquerade as eligible data.

Legacy `next_open` and `same_close` research comparisons retain their original
prices, clocks and accounting and now identify their legacy result model. Existing
persisted results are not updated. Other pre-existing research/evaluation runners
remain isolated legacy research models; their output is not a daily-v1 conformance
claim. No strategy or fleet provisioning changes are included.

The global historical-replay worker path cannot start operational order processing
or evaluate operational bots. A replay-configured legacy execution provider cannot
submit any persisted order. Historical account reads continue to use original fill
records. Direction and cooldown regression tests use the existing scripted broker
fixture rather than relying on the retired operational replay bypass.

Validation includes real-database replay/operational outcome comparisons for fills,
opening gaps beyond cash, tied cancellation, missing observations, expiry and unmet
limits. Pure tests cover forward-only clocks, no late injection of earlier
receipts, immutable first observations, detached snapshots, and existing historical
runner regression preservation. Research results remain hypothetical and do not
constitute broker execution or intraday simulation.
